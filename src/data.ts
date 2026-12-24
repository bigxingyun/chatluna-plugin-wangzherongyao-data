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
function icon(value: unknown) {
  return typeof value === 'string' && value.length <= 512 ? value : undefined
}
function hero(id: unknown, name: unknown, roles: unknown, avatar: unknown): Hero {
  return { id: num(id), name: text(name), roles: roles == null ? '' : text(roles), icon: icon(avatar) }
}
export const directory = (input: unknown) => list(input).map((r) => hero(r.id, r.name, r.roles, r.avatarUrl))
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
      ...hero(r.heroId, r.heroName, r.roles, r.avatarUrl),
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
    icon: icon(r.avatarUrl),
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
  if (!('topFullBuilds' in data || 'topItemsBySlot' in data)) throw invalid()
  const first = list(data.topFullBuilds ?? [])[0]
  if (first) {
    const items = list(first.build).map((item) => ({ name: text(item.equipName), icon: icon(item.equipIcon) }))
    if (items.length)
      return {
        items,
        complete: true,
        skill: first.summonerSkill ? text(row(first.summonerSkill).skillName) : undefined,
        skillIcon: first.summonerSkill ? icon(row(first.summonerSkill).skillIcon) : undefined
      }
  }
  const items = list(data.topItemsBySlot ?? []).flatMap((slot) => {
    const best = list(slot.topItems)[0]
    return best ? [{ name: num(slot.slot) + '号位 ' + text(best.equipName), icon: icon(best.equipIcon) }] : []
  })
  if (items.length) return { items, complete: false }
}

function countOf(value: unknown) {
  const count = num(value)
  if (!Number.isSafeInteger(count) || count < 0) throw invalid()
  return count
}

export function matchup(input: unknown) {
  const data = row(input)
  const count = countOf(data.totalMatchesFound)
  const comparisons = list(data.heroComparisons ?? [])
  const sides = [1, 2].map((team) => {
    const side = comparisons.find((r) => r.team === team)
    const delta = optional(side?.winRateDifference)
    return { winRate: rate(data['camp' + team + 'WinRate'], 100), delta: delta === undefined ? undefined : delta * 100 }
  })
  return { count, sides }
}

export function relations(input: unknown, heroId: number, position: number) {
  const data = row(input)
  if (data.heroId !== heroId || data.position !== position) throw invalid()
  function groups(raw: unknown) {
    return list(raw).flatMap((group) => {
      const lane = countOf(group.position)
      if (lane > 4) throw invalid()
      return list(group.heroes).flatMap((hero) => {
        const winRate = rate(hero.winRate, 100)
        if (winRate === undefined) return []
        return [{ name: text(hero.heroName), position: lane, winRate, count: countOf(hero.totalMatches) }]
      })
    })
  }
  return {
    baseline: rate(data.baselineWinRate, 100),
    total: countOf(data.baselineMatches),
    opponents: groups(data.lanes),
    partners: groups(data.synergyLanes)
  }
}

export function bp(input: unknown, heroId: number, date: string) {
  const data = row(input)
  if (data.heroId !== heroId || (data.queryEndDate && data.queryEndDate !== date)) throw invalid()
  if (data.overallStats === null) return
  const overall = row(data.overallStats)
  const sides = ['blue', 'red'].map((key) => ({
    win: rate(overall[key + 'SideWinRate']),
    pick: rate(overall[key + 'SidePickRate']),
    ban: rate(overall[key + 'SideBanRate'])
  }))
  const early = rate(overall.earlyPickWinRate)
  const late = rate(overall.latePickWinRate)
  const orders = list(data.pickOrderStats ?? [])
    .slice(0, 10)
    .map((slot) => ({
      label: text(slot.slotLabel),
      win: rate(slot.winRate),
      pick: rate(slot.pickRate)
    }))
  if (
    !orders.length &&
    early === undefined &&
    late === undefined &&
    sides.every((s) => s.win === undefined && s.pick === undefined && s.ban === undefined)
  )
    return
  return { sides, early, late, orders }
}

export function globalStats(input: unknown) {
  if (input == null) return
  const data = row(input)
  if (!['blueTeamWinRate', 'redTeamWinRate', 'averageDurationInSeconds'].some((k) => k in data)) throw invalid()
  const blue = rate(data.blueTeamWinRate)
  const red = rate(data.redTeamWinRate)
  const seconds = optional(data.averageDurationInSeconds)
  if (seconds !== undefined && seconds < 0) throw invalid()
  if (blue === undefined && red === undefined && seconds === undefined) return
  return { blue, red, seconds }
}
