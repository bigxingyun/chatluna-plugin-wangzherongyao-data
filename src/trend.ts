import { QueryError } from './client.js'
import type { Stat } from './data.js'
import { beijing, metrics, type Input } from './input.js'

type Snapshot = { data: Stat[]; stale?: number }

// Use the dated rankings, whose units and dates are also used for 变化.
// Fetch one day at a time so other queries can use the shared queue.
export async function heroTrend(
  q: Input,
  hero: Stat,
  endDate: string,
  getStats: (date: string) => Promise<Snapshot>,
  stale: (time?: number, date?: string) => void
) {
  const days: { date: string; stat?: Stat }[] = [{ date: endDate, stat: hero }]
  for (let offset = 1; offset < 7; offset++) {
    const date = beijing(offset, Date.parse(endDate))
    const snap = await getStats(date)
    stale(snap.stale, date)
    days.unshift({ date, stat: snap.data.find((h) => h.id === hero.id) })
  }
  const dates = days.map((d) => d.date)
  const labels = q.trendMetric ? [q.trendMetric] : (Object.keys(metrics) as (keyof typeof metrics)[])
  const series = labels.map((label) => {
    const values = days.map((d) => d.stat?.[metrics[label]] ?? null)
    const first = values[0], last = values.at(-1)
    const deltaPoints = first == null || last == null ? null : Number((last - first).toFixed(2)) || 0
    return { label, values, deltaPoints }
  })
  if (series.every((s) => s.values.every((v) => v == null)))
    throw new QueryError('这 7 天没有可用的' + (q.trendMetric ?? '英雄') + '数据。')

  const rows = [
    '日期｜' + labels.join('｜'),
    ...dates.map((date, i) => {
      const values = series.map((s) => s.values[i] == null ? '暂无' : s.values[i].toFixed(2) + '%')
      return [date.slice(5), ...values].join('｜')
    }),
    '首尾变化（百分点）｜' + series.map(({ label, deltaPoints: d }) =>
      label + ' ' + (d == null ? '暂无' : (d > 0 ? '+' : '') + d.toFixed(2))
    ).join('｜')
  ]
  const notes = ['各日为榜单快照，统计样本可能重叠。']
  if (series.some((s) => s.values.includes(null))) notes.push('缺失日期留空，仅比较首日和末日。')
  if (q.mode === '巅峰千强' && days.some(({ stat }) => stat && (stat.pickRate ?? 0) < 2.5))
    notes.push('部分日期出场率较低或缺失，请谨慎参考。')
  const statistics = { hero: hero.name, mode: q.mode, startDate: dates[0], endDate, dates, series }
  return { rows, notes, statistics }
}
