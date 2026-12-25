import type { Hero } from '../input.js'
import type { Stat } from '../data.js'
import type { Answer } from '../query.js'
import type { compareDates } from '../changes.js'
import type { heroTrend } from '../trend.js'

export interface Portrait {
  name: string
  icon?: string
}
export interface Rank extends Portrait {
  role: string
  tier?: string
  banned?: boolean
  low?: boolean
  rate?: number
}
export type Layout =
  | ({ kind: 'trend'; icon?: string } & Awaited<ReturnType<typeof heroTrend>>['statistics'])
  | { kind: 'hero'; hero: Stat; mode: string }
  | { kind: 'build'; hero: Hero; items: Portrait[]; complete: boolean; skill?: string; skillIcon?: string }
  | { kind: 'ranking'; entries: Rank[] }
  | ({ kind: 'changes' } & ReturnType<typeof compareDates>['statistics'])
  | {
      kind: 'match'
      heroes: [Hero, Hero]
      sides: { winRate?: number; delta?: number }[]
      position: string
      count: number
    }
  | { kind: 'compare'; heroes: [Stat, Stat] }
export type Success = Extract<Answer, { ok: true }>
export function assets(layout?: Layout): (string | undefined)[] {
  switch (layout?.kind) {
    case 'trend':
      return [layout.icon]
    case 'hero':
      return [layout.hero.icon]
    case 'ranking':
      return layout.entries.map((h) => h.icon)
    case 'match':
    case 'compare':
      return layout.heroes.map((h) => h.icon)
    case 'build':
      return [layout.hero.icon, layout.skillIcon, ...layout.items.map((h) => h.icon)]
    default:
      return []
  }
}
