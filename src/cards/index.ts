import type { Icons } from './icons.js'
import { assets, type Success } from './model.js'

export function outputMode(input: string, fallback: 'text' | 'image') {
  const match = /(?:^|\s)(图片|文字|--image|--text)\s*$/.exec(input)
  return match
    ? { text: input.slice(0, match.index).trim(), image: match[1] === '图片' || match[1] === '--image' }
    : { text: input, image: fallback === 'image' }
}

export class Cards {
  private stop = new AbortController()
  private active = new Set<Promise<Buffer>>()
  private icons?: Icons
  constructor(private loadIcons: boolean) {}

  async render(answer: Success) {
    this.stop.signal.throwIfAborted()
    if (this.active.size >= 2) return
    const promise = this.generate(answer)
    this.active.add(promise)
    try {
      const png = await promise
      this.stop.signal.throwIfAborted()
      return png
    } catch {
      this.stop.signal.throwIfAborted()
      // Optional native renderer, font or layout unavailable. Let the command use its text result.
      return undefined
    } finally {
      this.active.delete(promise)
    }
  }

  private async generate(answer: Success) {
    const { drawCard } = await import('./draw.js')
    const urls = assets(answer.card)
    if (!this.loadIcons || !urls.some(Boolean)) return drawCard(answer, new Map())
    const { Icons } = await import('./icons.js')
    this.icons ??= new Icons(this.stop.signal)
    return drawCard(answer, await this.icons.load(urls))
  }

  async close() {
    this.stop.abort()
    await Promise.allSettled(this.active)
    this.icons = undefined
  }
}
