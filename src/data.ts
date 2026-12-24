import { invalid } from './client.js'
import type { Hero } from './input.js'

type Row = Record<string, unknown>
function row(value: unknown): Row {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalid()
  return value as Row
}
function list(value: unknown) {
  if (!Array.isArray(value)) throw invalid()
  return value.map(row)
}
function text(value: unknown) {
  if (typeof value !== 'string' || !value.trim() || /[<>\r\n]/.test(value) || value.length > 64) throw invalid()
  return value.trim()
}
function num(value: unknown) {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw invalid()
  return value
}
function optional(value: unknown) {
  return value == null ? undefined : num(value)
}
function rate(value: unknown, factor = 1) {
  if (value == null) return
  const n = num(value) * factor
  if (n < 0 || n > 100) throw invalid()
  return n
}
function hero(id: unknown, name: unknown, roles: unknown): Hero {
  return { id: num(id), name: text(name), roles: roles == null ? '' : text(roles) }
}
export const directory = (input: unknown) => list(input).map((r) => hero(r.id, r.name, r.roles))
export function stats(input: unknown) {
  return list(input).map((r) => {
    if (!('winRate' in r || 'pickRate' in r || 'banRate' in r)) throw invalid()
    const powers: Record<string, number | undefined> = {}
    for (const prefix of ['q', 'aq', 'iq', 'av', 'iv']) {
      for (const rank of [10, 100]) {
        powers[prefix + rank] = optional(r[prefix + 'AreaTop' + rank + 'Power'])
      }
    }
    return {
      ...hero(r.heroId, r.heroName, r.roles),
      powers,
      winRate: rate(r.winRate),
      pickRate: rate(r.pickRate),
      banRate: rate(r.banRate),
      kda: optional(r.kda),
      join: rate(r.avgJoinGamePercent, 100),
      damage: optional(r.avgDamagePerMinute),
      economy: optional(r.avgEconomyPerMinute)
    }
  })
}
export type Stat = ReturnType<typeof stats>[number]

export function tiers(input: unknown, date: string) {
  const data = row(input)
  if (data.queryDate && data.queryDate !== date) throw invalid()
  return list(data.tiers).map((r) => ({
    name: text(r.heroName),
    role: text(r.role),
    tier: text(r.tierInRole),
    score: num(r.finalNormalizedTierScore),
    rank: optional(r.rankInRole),
    low: r.lowPick === true,
    banned: r.highBan === true
  }))
}

export function positions(input: unknown) {
  const raw = row(input).positions
  if (raw == null) return []
  return Object.entries(row(raw)).map(([id, value]) => ({
    position: Number(id),
    winRate: rate(row(value).winRate),
    share: rate(row(value).pickRate)
  }))
}

export function builds(input: unknown) {
  const data = row(input)
  const first = list(data.topFullBuilds)[0]
  if (first) {
    const items = list(first.build).map((item) => text(item.equipName))
    if (items.length)
      return {
        items,
        complete: true,
        skill: first.summonerSkill ? text(row(first.summonerSkill).skillName) : undefined
      }
  }
  const items = list(data.topItemsBySlot ?? []).flatMap((slot) => {
    const best = list(slot.topItems)[0]
    return best ? [num(slot.slot) + '号位 ' + text(best.equipName)] : []
  })
  if (items.length) return { items, complete: false }
}

export function matchup(input: unknown) {
  const data = row(input)
  const count = num(data.totalMatchesFound)
  if (!Number.isSafeInteger(count) || count < 0) throw invalid()
  const comparisons = list(data.heroComparisons ?? [])
  const sides = [1, 2].map((team) => {
    const side = comparisons.find((r) => r.team === team)
    const delta = optional(side?.winRateDifference)
    return { winRate: rate(data['camp' + team + 'WinRate'], 100), delta: delta === undefined ? undefined : delta * 100 }
  })
  return { count, sides }
}
