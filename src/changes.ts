import { QueryError } from './client.js'
import type { Stat } from './data.js'
import { metrics, type Input } from './input.js'

function change(label: string, before?: number, after?: number) {
  const deltaPoints = before == null || after == null ? undefined : Number((after - before).toFixed(2)) || 0
  return { label, before, after, deltaPoints }
}

export type Change = ReturnType<typeof change>

export function compareDates(
  q: Input,
  startDate: string,
  endDate: string,
  before: Stat[],
  after: Stat[],
  hero?: Stat
) {
  const previous = new Map(before.map((h) => [h.id, h]))
  const notes = ['比较两个统计日的榜单数值，差值为结束日减起始日。']
  const hide = q.mode === '巅峰千强' && !q.includeLow
  const low = (h: Stat) => (h.pickRate ?? 0) < 2.5
  let title: string
  let entries: Change[]
  if (hero) {
    const old = previous.get(hero.id)
    if (!old) throw new QueryError(startDate + ' 的' + q.mode + '榜单中没有' + hero.name + '，无法比较。')
    title = hero.name + ' · ' + q.mode + ' · 数据变化'
    entries = Object.entries(metrics).map(([label, field]) => change(label, old[field], hero[field]))
    if (entries.every((e) => e.deltaPoints == null)) throw new QueryError('两个统计日没有可比较的指标。')
    if (hide && (low(hero) || low(old))) notes.push('至少一期出场率较低或缺失，请谨慎参考。')
  } else {
    const field = metrics[q.metric]
    const direction = q.action === '涨幅榜' ? 1 : -1
    title = [q.mode, q.lane, q.metric + q.action].filter(Boolean).join(' · ')
    entries = after
      .flatMap((h) => {
        const old = previous.get(h.id)
        if (!old || (q.lane && !h.roles.split('/').includes(q.lane))) return []
        if (hide && (low(h) || low(old))) return []
        const entry = change(h.name, old[field], h[field])
        return entry.deltaPoints != null && direction * entry.deltaPoints > 0 ? [entry] : []
      })
      .sort((a, b) => direction * (b.deltaPoints! - a.deltaPoints!))
      .slice(0, q.limit)
    if (hide) notes.push('两期出场率均需达到 2.5%，可加“含低出场”。')
    if (q.lane) notes.push('按结束日分路标签筛选，指标为英雄综合数据。')
  }
  const pct = (n?: number) => (n == null ? '暂无' : n.toFixed(2) + '%')
  const rows: string[] = []
  for (const [i, entry] of entries.entries()) {
    const { label, before, after, deltaPoints } = entry
    const delta = deltaPoints == null ? '差值暂无' : (deltaPoints > 0 ? '+' : '') + deltaPoints.toFixed(2) + ' 个百分点'
    rows.push((hero ? '' : i + 1 + '. ') + label + '　' + pct(before) + ' → ' + pct(after) + '（' + delta + '）')
  }
  if (!entries.length) rows.push('暂无符合条件的' + (q.action === '涨幅榜' ? '上涨' : '下跌') + '英雄。')
  const statistics = { startDate, endDate, mode: q.mode, hero: hero?.name, metric: hero ? undefined : q.metric, entries }
  return { title, rows, notes, statistics }
}
