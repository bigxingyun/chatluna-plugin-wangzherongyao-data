import { Client, QueryError } from './client.js'
import { relations } from './data.js'
import { lanes, type Hero, type Input, type Lane, type Relation } from './input.js'

const roles = Object.keys(lanes) as Lane[]
const labels = { 克制: '谁克制', 优势: '优势对手', 搭配: '队友搭配' }
const rounded = (value: number) => Number(value.toFixed(2))

export async function relationBoard(
  client: Client,
  hero: Hero,
  action: Relation,
  q: Input,
  minMatches: number,
  signal?: AbortSignal
) {
  const pairing = action === '搭配'
  const rolesOfHero = roles.filter((k) => hero.roles.split('/').includes(k))
  const primary = rolesOfHero.length === 1 ? rolesOfHero[0] : undefined
  let own = q.lane ?? primary
  let partner = q.partner
  // For a single-role hero, "搭配 小乔 游走" can only refer to a roaming partner.
  if (pairing && primary && !partner && q.lane && q.lane !== primary) {
    own = primary
    partner = q.lane
  }
  if (!own)
    throw new QueryError(
      '请指定' + hero.name + '的分路，例如“王者 ' + action + ' ' + hero.name + ' ' + (rolesOfHero[0] ?? '中路') + '”。'
    )
  if (own === partner) throw new QueryError('队友需选择不同分路，例如“队友游走”或“队友打野”。')
  const position = lanes[own]
  const { data, stale } = await client.get(
    'hero/lane-matchups',
    { heroId: hero.id, position },
    (value) => relations(value, hero.id, position),
    signal
  )
  const baseline = data.baseline
  if (baseline === undefined || !data.total) throw new QueryError('该分路暂无基准胜率，无法比较。')
  const counter = action === '克制'
  const entries = (pairing ? data.partners : data.opponents)
    .filter((h) =>
      pairing ? h.position !== position && (!partner || h.position === lanes[partner]) : h.position === position
    )
    .filter((h) => h.count >= minMatches && (counter ? h.winRate < baseline : h.winRate > baseline))
    .sort((a, b) => (counter ? a.winRate - b.winRate : b.winRate - a.winRate) || b.count - a.count)
    .slice(0, q.limit)
    .map((h) => ({
      name: h.name,
      lane: roles.find((k) => lanes[k] === h.position)!,
      matches: h.count,
      winRatePercent: rounded(h.winRate),
      deltaPoints: rounded(h.winRate - baseline)
    }))
  const title = [
    counter ? labels.克制 + hero.name : hero.name + ' · ' + labels[action],
    own,
    partner && '队友' + partner
  ]
    .filter(Boolean)
    .join(' · ')
  const rows = [hero.name + '方基准胜率 ' + baseline.toFixed(2) + '%（' + data.total + ' 场）']
  for (const [i, h] of entries.entries()) {
    const delta = (h.deltaPoints > 0 ? '+' : '') + h.deltaPoints.toFixed(2)
    const label = pairing ? h.name + ' · ' + h.lane : h.name
    rows.push(`${i + 1}. ${label}　${h.winRatePercent.toFixed(2)}%（${delta} 个百分点）｜${h.matches} 场`)
  }
  if (!entries.length) rows.push('暂无符合场次和胜率条件的' + (pairing ? '队友' : '对手') + '。')
  const notes = [
    '分路榜统计' + hero.name + '方整场胜率，每组至少 ' + minMatches + ' 场。样本与对位查询可能不同，周期未注明。'
  ]
  return {
    title,
    rows,
    notes,
    stale,
    statistics: {
      hero: hero.name,
      lane: own,
      baselinePercent: rounded(baseline),
      baselineMatches: data.total,
      entries
    }
  }
}
