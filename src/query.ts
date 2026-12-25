import { Client, origin, QueryError } from './client.js'
import { bp, builds, directory, globalStats, matchup, positions, stats, tiers, type Stat } from './data.js'
import { relationBoard } from './relations.js'
import { compareDates } from './changes.js'
import { heroTrend } from './trend.js'
import type { Layout } from './cards/model.js'
import {
  areas,
  beijing,
  help,
  isRelation,
  lanes,
  metrics,
  modes,
  parseInput,
  resolveHero,
  type Hero,
  type Input,
  type Settings
} from './input.js'

const pct = (n?: number) => (n === undefined ? '暂无' : n.toFixed(2) + '%')
const diff = (n?: number) => (n === undefined ? '暂无' : (n > 0 ? '+' : '') + n.toFixed(2) + ' 个百分点')
const scopeNote = '千强胜率按版本累计，样本含较低分段。'
type Snapshot<T> = { data: T; stale?: number }
type Statistics =
  | Awaited<ReturnType<typeof heroTrend>>['statistics']
  | ReturnType<typeof compareDates>['statistics']
  | Awaited<ReturnType<typeof relationBoard>>['statistics']

async function daily<T>(q: Input, get: (date: string) => Promise<Snapshot<T>>) {
  const now = Date.now()
  for (let offset = 1; offset <= (q.date ? 1 : 3); offset++) {
    const date = q.date ?? beijing(offset, now)
    const { data, stale } = await get(date)
    if (data != null && (!Array.isArray(data) || data.length > 0)) return { data, date, stale }
  }
  throw new QueryError(q.date ? q.date + ' 暂无数据。' : '最近三个统计日暂无数据，请稍后再查。')
}

function statSummary(h: Stat) {
  return '胜率 ' + pct(h.winRate) + '｜出场 ' + pct(h.pickRate) + '｜禁用 ' + pct(h.banRate)
}
function different<T extends Hero>(heroes: T[]) {
  if (heroes.length === 2 && heroes[0].id === heroes[1].id) throw new QueryError('请指定两位不同的英雄。')
  return heroes
}
function board(q: Input, data: Stat[], notes: string[]) {
  const field = metrics[q.metric]
  const hide = q.mode === '巅峰千强' && !q.includeLow
  const ranked = data
    .filter(
      (h) =>
        (!q.lane || h.roles.split('/').includes(q.lane)) &&
        (!hide || (h.pickRate ?? 0) >= 2.5) &&
        h[field] !== undefined
    )
    .sort((a, b) => b[field]! - a[field]!)
    .slice(0, q.limit)
  const rows = ranked.map((h, i) => i + 1 + '. ' + h.name + '　' + pct(h[field]))
  if (hide) notes.push('已隐藏出场率低于 2.5% 或缺失的英雄，可加“含低出场”。')
  if (q.lane) notes.push('按分路标签筛选，指标为英雄综合数据。')
  if (!rows.length) throw new QueryError('没有符合条件的英雄。')
  return { rows, entries: ranked.map((h) => ({ name: h.name, icon: h.icon, role: h.roles, rate: h[field] })) }
}

export function createQuery(client: Client, settings: Settings) {
  async function execute(q: Input, signal?: AbortSignal) {
    const notes: string[] = []
    const select = <T extends Hero>(heroes: T[]) =>
      different(q.heroes.map((name) => resolveHero(name, heroes, settings.aliases)))
    function stale(time?: number, date?: string) {
      if (time !== undefined)
        notes.push(
          (date ? date + ' ' : '') + '站点暂不可用，使用旧缓存（北京时间 ' +
            new Date(time + 8 * 3600_000).toISOString().slice(0, 16).replace('T', ' ') +
            '）。'
        )
    }
    function result(title: string, rows: string[], date?: string, page = 'heroes', card?: Layout, statistics?: Statistics) {
      return {
        ok: true as const,
        action: q.action,
        title,
        ...(date ? { date } : {}),
        ...(statistics ? { statistics } : {}),
        ...(statistics && 'startDate' in statistics ? { startDate: statistics.startDate } : {}),
        rows,
        card,
        notes,
        source: '天元之弈数据站',
        url: origin + '/' + page
      }
    }

    if (q.action === '全局') {
      const snap = await daily(q, (date) => client.get('global/winrate', { date }, globalStats, signal))
      stale(snap.stale)
      const { blue, red, seconds } = snap.data
      const rows = ['蓝方胜率 ' + pct(blue) + '｜红方胜率 ' + pct(red)]
      if (seconds !== undefined) {
        const duration = Math.round(seconds)
        rows.push('平均时长 ' + Math.floor(duration / 60) + ' 分 ' + (duration % 60) + ' 秒')
      }
      return result('全局数据', rows, snap.date, '')
    }

    if (q.action === '梯度') {
      const snap = await daily(q, (date) => client.get('global/tier', { date }, (v) => tiers(v, date), signal))
      stale(snap.stale)
      const entries = snap.data
        .filter((h) => !q.lane || h.role.includes(q.lane))
        .sort((a, b) => b.score - a.score)
        .slice(0, q.limit)
      const rows = entries.map((h) =>
        [h.tier, h.name, h.role, h.banned && '高禁用', h.low && '低出场'].filter(Boolean).join(' · ')
      )
      if (!rows.length) throw new QueryError('该分路暂无梯度数据。')
      notes.push('按站点梯度评分排序，算法仍在测试中。')
      return result('梯度榜 · ' + (q.lane ?? '全部分路'), rows, snap.date, 'tier', { kind: 'ranking', entries })
    }

    if (
      isRelation(q.action) ||
      q.action === 'BP' ||
      q.action === '对位' ||
      q.action === '出装' ||
      (q.action === '英雄' && q.lane)
    ) {
      const index = await client.get('allheroes', {}, directory, signal)
      stale(index.stale)
      const [a, b] = select(index.data)
      if (isRelation(q.action)) {
        const board = await relationBoard(client, a, q.action, q, settings.minMatches, signal)
        stale(board.stale)
        notes.push(...board.notes)
        return result(board.title, board.rows, undefined, 'battle', undefined, board.statistics)
      }
      if (q.action === 'BP') {
        const snap = await daily(q, (date) =>
          client.get('hero/bp', { heroId: a.id, date }, (value) => bp(value, a.id, date), signal)
        )
        stale(snap.stale)
        const { sides, early, late, orders } = snap.data
        const rows = sides.map(
          (s, i) =>
            (i === 0 ? '蓝方' : '红方') + '｜胜率 ' + pct(s.win) + '　选用 ' + pct(s.pick) + '　禁用 ' + pct(s.ban)
        )
        rows.push('先选胜率 ' + pct(early) + '｜后选胜率 ' + pct(late))
        if (orders.length)
          rows.push('选人顺序 · 胜率 / 选用率', ...orders.map((o) => o.label + '　' + pct(o.win) + ' / ' + pct(o.pick)))
        notes.push('按站点 BP 口径统计，不支持分段筛选。')
        return result(a.name + ' · BP 分析', rows, snap.date)
      }
      if (q.action === '对位') {
        const common = (Object.keys(lanes) as (keyof typeof lanes)[]).filter(
          (k) => a.roles.split('/').includes(k) && b.roles.split('/').includes(k)
        )
        const position = q.lane ?? (common.length === 1 ? common[0] : undefined)
        if (!position) throw new QueryError('请在两位英雄后指定同一分路，如“王者 对位 弈星 沈梦溪 中路”。')
        const lane = lanes[position]
        const { data, stale: time } = await client.get(
          'match/find',
          {
            camp1Heroes: JSON.stringify({ [lane]: a.id }),
            camp2Heroes: JSON.stringify({ [lane]: b.id })
          },
          matchup,
          signal
        )
        stale(time)
        const rows = data.count
          ? [a, b].map(
              (h, i) => h.name + '方胜率 ' + pct(data.sides[i].winRate) + '｜较自身基准 ' + diff(data.sides[i].delta)
            )
          : ['未找到匹配对局。']
        notes.push('阵容查询统计整场胜负，样本与分路榜可能不同，站点未提供具体周期。')
        if (data.count && data.count < 30) notes.push('样本不足 30 场，请谨慎参考。')
        return result(
          a.name + ' vs ' + b.name + ' · ' + position + ' · ' + data.count + ' 场',
          rows,
          undefined,
          'battle',
          data.count ? { kind: 'match', heroes: [a, b], sides: data.sides, position, count: data.count } : undefined
        )
      }
      if (q.action === '出装') {
        const snap = await daily(q, (date) =>
          client.get(
            'hero/equip',
            {
              heroId: a.id,
              date,
              ...(q.lane ? { position: lanes[q.lane] } : {})
            },
            builds,
            signal
          )
        )
        stale(snap.stale)
        const build = snap.data
        const rows = [build.items.map((item) => item.name).join(build.complete ? ' → ' : '、')]
        if (build.skill) rows.push('召唤师技能 · ' + build.skill)
        if (!build.complete) notes.push('仅有各位置热门单件数据，不能视为一整套。')
        return result([a.name, q.lane, '热门出装'].filter(Boolean).join(' · '), rows, snap.date, 'heroes', {
          kind: 'build',
          hero: a,
          items: build.items,
          skill: build.skill,
          skillIcon: build.skillIcon,
          complete: build.complete
        })
      }
      if (!q.lane) throw new QueryError('请指定分路。')
      const laneId = lanes[q.lane]
      const snap = await daily(q, (date) => client.get('herostats/combined', { heroId: a.id, date }, positions, signal))
      const found = snap.data.find((s) => s.position === laneId)
      stale(snap.stale)
      notes.push('站点分路统计不支持分段筛选。')
      return result(
        a.name + ' · ' + q.lane,
        found ? ['分路胜率 ' + pct(found.winRate) + '｜分路占比 ' + pct(found.share)] : ['暂无该分路数据。'],
        snap.date
      )
    }

    const mode = q.action === '战力' ? '全分段' : q.mode
    const getStats = (date: string) => client.get('herostats', { date, gameMode: modes[mode] }, stats, signal)
    const snap = await daily(q, getStats)
    stale(snap.stale, snap.date)
    if (mode === '巅峰千强') notes.push(scopeNote)
    if (q.action === '趋势') {
      const [hero] = select(snap.data)
      const trend = await heroTrend(q, hero, snap.date, getStats, stale)
      notes.push(...trend.notes)
      const title = hero.name + ' · ' + mode + ' · 近7天' + (q.trendMetric ?? '') + '趋势'
      const card: Layout = { kind: 'trend', ...trend.statistics, icon: hero.icon }
      return result(title, trend.rows, snap.date, 'heroes', card, trend.statistics)
    }
    if (q.action === '变化' || q.action === '涨幅榜' || q.action === '跌幅榜') {
      const hero = q.action === '变化' ? select(snap.data)[0] : undefined
      const start = q.startDate ?? beijing(7, Date.parse(snap.date))
      const earlier = await getStats(start)
      if (!earlier.data.length) throw new QueryError(start + ' 暂无数据，无法比较。')
      stale(earlier.stale, start)
      const changes = compareDates(q, start, snap.date, earlier.data, snap.data, hero)
      notes.push(...changes.notes)
      const { title, rows, statistics } = changes
      const card: Layout | undefined = statistics.entries.length
        ? { kind: 'changes', ...statistics }
        : undefined
      return result(title, rows, snap.date, 'heroes', card, statistics)
    }
    if (q.action === '榜单') {
      const { rows, entries } = board(q, snap.data, notes)
      return result([mode, q.lane, q.metric + '榜'].filter(Boolean).join(' · '), rows, snap.date, 'heroes', {
        kind: 'ranking',
        entries
      })
    }
    const selected = select(snap.data)
    const [a, b] = selected
    if (q.action === '战力') {
      const prefix = areas[q.area]
      return result(
        a.name + ' · ' + q.area + '战力',
        ['国十 ' + (a.powers[prefix + '10'] ?? '暂无') + '｜国百 ' + (a.powers[prefix + '100'] ?? '暂无')],
        snap.date
      )
    }
    for (const h of selected) {
      if (mode === '巅峰千强' && h.pickRate !== undefined && h.pickRate < 2.5)
        notes.push(h.name + '出场率较低，统计可能波动。')
    }
    if (q.action === '对比') {
      const rows = selected.map((h) => h.name + ' · ' + statSummary(h))
      const gaps = Object.entries(metrics).map(([label, key]) => {
        const x = a[key],
          y = b[key]
        return label + ' ' + diff(x === undefined || y === undefined ? undefined : x - y)
      })
      rows.push(a.name + ' 相对 ' + b.name + '：' + gaps.join('，'))
      return result('英雄对比 · ' + mode, rows, snap.date, 'heroes', { kind: 'compare', heroes: [a, b] })
    }
    const rows = [statSummary(a)]
    const detail = [
      a.kda != null && 'KDA ' + a.kda,
      a.join != null && '参团率 ' + pct(a.join),
      a.damage != null && '分均输出 ' + a.damage,
      a.economy != null && '分均经济 ' + a.economy
    ].filter(Boolean)
    if (detail.length) rows.push(detail.join('｜'))
    return result([a.name, a.roles, mode].filter(Boolean).join(' · '), rows, snap.date, 'heroes', {
      kind: 'hero',
      hero: a,
      mode
    })
  }

  return async (text: string, signal?: AbortSignal) => {
    try {
      signal?.throwIfAborted()
      const input = parseInput(text, settings)
      if (!input) return { ok: false as const, message: help }
      return await execute(input, signal)
    } catch (err) {
      if (err instanceof QueryError) return { ok: false as const, message: err.message }
      throw err
    }
  }
}

export type Answer = Awaited<ReturnType<ReturnType<typeof createQuery>>>
export function render(answer: Answer) {
  if (!answer.ok) return answer.message
  return [
    answer.title + (answer.date ? '｜' + [answer.startDate, answer.date].filter(Boolean).join(' → ') : ''),
    ...answer.rows,
    ...answer.notes,
    '来源：' + answer.source + ' ' + answer.url
  ].join('\n')
}
