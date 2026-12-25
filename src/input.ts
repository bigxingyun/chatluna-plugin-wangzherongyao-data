import { pinyin } from 'pinyin-pro'
import { QueryError } from './client.js'

export const modes = { 全分段: 1, '1350+': 3, 顶端排位: 4, 顶端巅峰: 10, 巅峰千强: 5 }
export const lanes = { 对抗路: 0, 中路: 1, 发育路: 2, 打野: 3, 游走: 4 }
export const metrics = { 胜率: 'winRate', 出场率: 'pickRate', 禁用率: 'banRate' } as const
export const areas = { Q区平均: 'q', 安卓Q区: 'aq', 苹果Q区: 'iq', 安卓V区: 'av', 苹果V区: 'iv' }
const requiredHeroes = {
  英雄: 1,
  对比: 2,
  趋势: 1,
  变化: 1,
  涨幅榜: 0,
  跌幅榜: 0,
  榜单: 0,
  梯度: 0,
  战力: 1,
  出装: 1,
  对位: 2,
  克制: 1,
  优势: 1,
  搭配: 1,
  BP: 1,
  全局: 0
}
export type Relation = '克制' | '优势' | '搭配'
export function isRelation(action: string): action is Relation {
  return action === '克制' || action === '优势' || action === '搭配'
}
export type Mode = keyof typeof modes
export type Lane = keyof typeof lanes
export interface Settings {
  defaultMode: Mode
  limit: number
  aliases: Record<string, string>
  aiTool: boolean
  minMatches: number
  replyMode: 'text' | 'image'
  loadIcons: boolean
}

const synonyms = new Map(
  Object.entries({
    千强: '巅峰千强',
    巅峰赛千强: '巅峰千强',
    '1350': '1350+',
    顶巅: '顶端巅峰',
    上路: '对抗路',
    边路: '对抗路',
    中单: '中路',
    射手: '发育路',
    下路: '发育路',
    辅助: '游走',
    禁用: '禁用率',
    出场: '出场率',
    ban率: '禁用率',
    Q区: 'Q区平均',
    安卓微信: '安卓V区',
    苹果微信: '苹果V区',
    安卓QQ: '安卓Q区',
    苹果QQ: '苹果Q区'
  })
)
const charts = new Map([
  ['胜率榜', '胜率'],
  ['出场榜', '出场率'],
  ['出场率榜', '出场率'],
  ['禁用榜', '禁用率'],
  ['禁用率榜', '禁用率']
])
const names = new Map([
  ['木兰', '花木兰'],
  ['猴子', '孙悟空'],
  ['香香', '孙尚香'],
  ['卤蛋', '鲁班七号'],
  ['阿离', '公孙离'],
  ['橘子', '橘右京'],
  ['猫咪', '沈梦溪'],
  ['火舞', '不知火舞'],
  ['鲁班', '鲁班七号'],
  ['小卤蛋', '鲁班七号'],
  ['大小姐', '孙尚香'],
  ['昭君', '王昭君'],
  ['婉儿', '上官婉儿'],
  ['守约', '百里守约'],
  ['玄策', '百里玄策'],
  ['东皇', '东皇太一'],
  ['韩跳跳', '韩信']
])
export const help = [
  '王者荣耀数据查询 · 天元之弈',
  '王者 小乔  /  王者 英雄 小乔 中路',
  '王者 小乔胜率多少  /  王者 谁克制小乔  /  王者 小乔怎么出装',
  '王者 对比 小乔 沈梦溪 1350+',
  '王者 趋势 小乔  /  王者 小乔近7天胜率趋势  /  王者 趋势 小乔 出场率 1350+ 昨天',
  '趋势展示截至指定日期的 7 天榜单，可单选胜率、出场率或禁用率。',
  '王者 变化 小乔  /  王者 涨幅榜 中路 胜率 前5  /  王者 跌幅榜 出场率',
  '变化和涨跌榜默认与 7 天前比较，可指定结束日，或依次填写起止日期。',
  '王者 榜单 打野 胜率 前5  /  王者 禁用榜',
  '王者 梯度 发育路  /  王者 战力 小乔 安卓Q区',
  '战力区服：' + Object.keys(areas).join('、'),
  '王者 出装 小乔  /  王者 对位 弈星 沈梦溪 中路',
  '王者 克制 小乔（谁克制她） / 王者 优势 小乔（她好打谁）',
  '王者 搭配 马超 对抗路 队友游走 前3',
  '王者 BP 小乔  /  王者 全局',
  '英雄、对比、趋势、变化、榜单支持 ' + Object.keys(modes).join('、') + '，千强榜可加“含低出场”。',
  '对位、克制、优势、搭配使用站点默认周期，其他查询可加 YYYY-MM-DD、昨天或前天。支持拼音、首字母和别名。'
].join('\n')

export function beijing(daysAgo = 0, now = Date.now()) {
  return new Date(now + 8 * 3600_000 - daysAgo * 86400_000).toISOString().slice(0, 10)
}
export function checkDate(date: string) {
  const time = Date.parse(date + 'T00:00:00Z')
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    !Number.isFinite(time) ||
    new Date(time).toISOString().slice(0, 10) !== date ||
    date > beijing()
  ) {
    throw new QueryError('请填写有效的非未来日期，例如 2026-01-01。')
  }
  return date
}
function has<T extends object>(obj: T, key: string): key is Extract<keyof T, string> {
  return Object.hasOwn(obj, key)
}

// Translate only complete phrases. Keep filters as separate tokens so the
// regular parser still rejects contradictory lanes, dates and modes.
function phrase(text: string) {
  const query = text.replace(/^(?:请问|查一下|帮我查一下)\s*/, '')
  const pair = /^(\S+?)\s*(?:和|与|[vV][sS])\s*(\S+?)\s*(?:对比|比较)$/.exec(query)
  if (pair) return '对比 ' + pair[1] + ' ' + pair[2]
  const vs = /^(\S+?)\s+[vV][sS]\s+(\S+)$/.exec(query)
  if (vs) return '对比 ' + vs[1] + ' ' + vs[2]
  const counter = /^谁(?:能)?克制\s*(\S+)$/.exec(query)
  if (counter) return '克制 ' + counter[1]
  const trend = /^(\S+?)\s*(?:的\s*)?(?:(?:最近|近)(?:7天|七天|一周)\s*)?(胜率|出场率|禁用率)?(?:趋势|走势)$/.exec(query)
  if (trend && !has(requiredHeroes, trend[1])) return ['趋势', trend[1], trend[2]].filter(Boolean).join(' ')
  const suffix = /^(\S+?)\s*(?:的\s*)?(被谁克制|克制谁|和谁搭配|怎么出装|出装|战力|胜率|出场率|禁用率)(?:是多少|多少)?$/.exec(query)
  if (suffix && !has(requiredHeroes, suffix[1])) {
    const [, hero, ask] = suffix
    if (ask === '被谁克制') return '克制 ' + hero
    if (ask === '克制谁') return '优势 ' + hero
    if (ask === '和谁搭配') return '搭配 ' + hero
    if (ask.endsWith('出装')) return '出装 ' + hero
    if (ask === '战力') return '战力 ' + hero
    return '英雄 ' + hero
  }
  const board = /^(对抗路|中路|发育路|打野|游走|中单|射手|辅助|上路|下路|边路)?\s*(胜率榜|出场率?榜|禁用率?榜)(?:\s*前(\d+))?$/.exec(query)
  if (board) return [board[2], board[1], board[3] && '前' + board[3]].filter(Boolean).join(' ')
  return query
}

export function parseInput(text: string, settings: Settings) {
  if (text.length > 150) throw new QueryError('查询过长，请输入“王者 帮助”查看示例。')
  const normalized = text.normalize('NFKC').trim().replace(/[?。!]+$/, '').trim()
  const tokens = phrase(normalized.replace(/^王者(?:[\s,、]+|$)/, '')).split(/[\s,、]+/).filter(Boolean)
  const first = tokens[0]
  if (!first || ['帮助', 'help'].includes(first)) return
  const chart = charts.get(first)
  if (chart) tokens.splice(0, 1, '榜单', chart)
  const verb = tokens[0].toUpperCase()
  const action = has(requiredHeroes, verb) ? verb : '英雄'
  if (verb === action) tokens.shift()
  const ranking = action === '榜单' || action === '涨幅榜' || action === '跌幅榜'
  const changes = action === '变化' || action === '涨幅榜' || action === '跌幅榜'
  const now = Date.now()
  let startDate: string | undefined

  const heroes: string[] = []
  let mode: Mode | undefined, lane: Lane | undefined, partner: Lane | undefined, date: string | undefined
  let metric: keyof typeof metrics | undefined, area: keyof typeof areas | undefined
  let limit: number | undefined,
    includeLow = false
  const seen = new Set<string>()
  function only(key: string, allowed: boolean) {
    if (!allowed) throw new QueryError(action + '查询不支持指定' + key + '。')
    if (seen.has(key)) throw new QueryError('请只指定一个' + key + '。')
    seen.add(key)
  }
  for (const token of tokens) {
    const word = synonyms.get(token) ?? token
    if (has(modes, word)) {
      only('分段', ranking || ['英雄', '对比', '变化', '趋势'].includes(action))
      mode = word
    } else if (word.startsWith('队友')) {
      only('队友分路', action === '搭配')
      const role = synonyms.get(word.slice(2)) ?? word.slice(2)
      if (!has(lanes, role)) throw new QueryError('请填写队友分路，例如“队友游走”。')
      partner = role
    } else if (has(lanes, word)) {
      only('分路', ranking || isRelation(action) || ['英雄', '梯度', '对位', '出装'].includes(action))
      lane = word
    } else if (has(metrics, word)) {
      only(action === '趋势' ? '趋势指标' : '排序指标', ranking || action === '趋势')
      metric = word
    } else if (has(areas, word)) {
      only('区服', action === '战力')
      area = word
    } else if (/^前\d+$/.test(word)) {
      only('条数', ranking || isRelation(action) || action === '梯度')
      limit = Number(word.slice(1))
      if (limit < 1 || limit > 20) throw new QueryError('榜单条数范围为 1–20。')
    } else if (word === '含低出场') {
      only('低出场选项', ranking)
      includeLow = true
    } else if (/^\d{4}[-/]|^\d{8}$/.test(word) || word === '昨天' || word === '前天') {
      if (changes && date) {
        if (startDate) throw new QueryError('最多指定两个日期，请依次填写起始日和结束日。')
        startDate = date
      } else only('日期', action !== '对位' && !isRelation(action))
      date = word === '昨天' ? beijing(1, now) : word === '前天' ? beijing(2, now) : checkDate(word)
      if (startDate && startDate >= date) throw new QueryError('起始日必须早于结束日，请按时间先后填写。')
    } else heroes.push(word)
  }
  if (lane && action === '英雄' && mode) throw new QueryError('分路详情没有分段筛选，请只指定分路或分段。')
  if (heroes.length !== requiredHeroes[action]) throw new QueryError('请检查英雄数量和参数，用“王者 帮助”查看示例。')
  return {
    action,
    heroes,
    startDate,
    date,
    lane,
    partner,
    mode: mode ?? settings.defaultMode,
    metric: metric ?? '胜率',
    trendMetric: action === '趋势' ? metric : undefined,
    area: area ?? 'Q区平均',
    limit: limit ?? settings.limit,
    includeLow
  }
}
export type Input = NonNullable<ReturnType<typeof parseInput>>

const clean = (s: string) =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s·()]/g, '')
export interface Hero {
  id: number
  name: string
  roles: string
  icon?: string
}
export function resolveHero<T extends Hero>(query: string, heroes: T[], aliases: Settings['aliases']): T {
  const key = clean(query)
  if (!key) throw new QueryError('请提供英雄名称。')
  const direct = heroes.find((h) => clean(h.name) === key)
  if (direct) return direct
  const alias = Object.entries(aliases).find(([name]) => clean(name) === key)?.[1] ?? names.get(key)
  const target = clean(alias ?? key)
  const exact = heroes.find((h) => clean(h.name) === target)
  if (exact) return exact
  const matches = heroes.filter((h) => {
    const name = clean(h.name)
    if (name.startsWith(target)) return true
    if (!/^[a-z]+$/.test(target)) return false
    const parts = pinyin(name, { type: 'array', toneType: 'none' })
    return parts.join('') === target || parts.map((p) => p[0]).join('') === target
  })
  if (!matches.length) {
    // Suggest, never silently select, a homophone or a longer name with one wrong character.
    if (!alias && /^[\p{Script=Han}]{2,8}$/u.test(key)) {
      const sound = (s: string) => pinyin(s, { toneType: 'none' })
      const spoken = sound(key)
      const near = heroes.filter((h) => {
        const name = clean(h.name)
        if (name.length !== key.length) return false
        const differences = [...name].filter((c, i) => key[i] !== c).length
        return differences === 1 && (key.length >= 3 || sound(name) === spoken)
      })
      if (near.length) throw new QueryError('没有精确匹配，你想查的是不是' + near.slice(0, 4).map((h) => h.name).join('、') + '？')
    }
    throw new QueryError('当前数据中找不到该英雄，请检查名称、分段或日期。')
  }
  if (matches.length > 1)
    throw new QueryError(
      '请选择完整英雄名：' +
        matches
          .slice(0, 8)
          .map((h) => h.name)
          .join('、')
    )
  return matches[0]
}
