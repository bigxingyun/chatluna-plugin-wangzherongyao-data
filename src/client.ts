import { setTimeout as wait } from 'node:timers/promises'

export const origin = 'https://pvp.mcxssg.net'
export class QueryError extends Error {}
export const invalid = () => new QueryError('站点数据格式已变化，暂时无法解析。')

type Cached = { value: unknown; time: number; expires: number; empty: boolean }
type Pending = { controller: AbortController; users: number; promise: Promise<Snapshot> }
type Snapshot = { value: unknown; stale?: number }
type Transport = (url: URL, init: RequestInit) => Promise<Response>

const hour = 3600_000
const lifetimes = {
  allheroes: 24 * hour,
  herostats: hour,
  'global/tier': hour,
  'hero/equip': hour,
  'hero/lane-matchups': hour / 4,
  'hero/bp': hour,
  'global/winrate': hour,
  'match/find': hour / 4,
  'herostats/combined': hour
}
type Endpoint = keyof typeof lifetimes

export class Client {
  private cache = new Map<string, Cached>()
  private pending = new Map<string, Pending>()
  private tail = Promise.resolve()
  private heavyTail = Promise.resolve()
  private stop = new AbortController()
  private nextHeavy = 0
  private blockedUntil = 0

  constructor(private send: Transport = fetch) {}

  async close() {
    this.stop.abort()
    await Promise.allSettled([...this.pending.values()].map((task) => task.promise))
    await Promise.all([this.tail, this.heavyTail])
    this.cache.clear()
  }

  async get<T>(
    path: Endpoint,
    params: Record<string, string | number>,
    parse: (input: unknown) => T,
    signal?: AbortSignal
  ) {
    this.stop.signal.throwIfAborted()
    signal?.throwIfAborted()
    const url = new URL('/api/' + path, origin)
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, String(value))
    url.searchParams.sort()
    const key = url.href
    const old = this.cache.get(key)
    if (old && old.expires > Date.now()) return { data: parse(old.value), stale: undefined }

    let task = this.pending.get(key)
    if (!task || task.controller.signal.aborted) {
      if (this.pending.size >= 10) throw new QueryError('查询排队已满，请稍后再试。')
      const controller = new AbortController()
      const stop = AbortSignal.any([this.stop.signal, controller.signal])
      const promise = (async (): Promise<Snapshot> => {
        try {
          stop.throwIfAborted()
          const value = await this.schedule(url, path, stop)
          stop.throwIfAborted()
          const parsed = parse(value)
          // Empty daily results should be checked again soon after the site's update.
          const empty = parsed == null || (Array.isArray(parsed) && parsed.length === 0)
          const time = Date.now()
          this.cache.delete(key)
          if (this.cache.size >= 128) this.cache.delete(this.cache.keys().next().value!)
          this.cache.set(key, { value, time, empty, expires: time + (empty ? 60_000 : lifetimes[path]) })
          return { value }
        } catch (error) {
          stop.throwIfAborted()
          if (old && !old.empty && Date.now() - old.expires < 6 * hour) return { value: old.value, stale: old.time }
          throw error
        } finally {
          if (this.pending.get(key)?.controller === controller) this.pending.delete(key)
        }
      })()
      task = { controller, users: 0, promise }
      this.pending.set(key, task)
    }
    // Cancellation by one model call must not cancel other users' shared requests.
    task.users++
    let abort: (() => void) | undefined
    try {
      const result = await (signal
        ? Promise.race([
            task.promise,
            new Promise<never>((_, reject) => {
              abort = () => reject(signal.reason)
              signal.addEventListener('abort', abort, { once: true })
            })
          ])
        : task.promise)
      return { data: parse(result.value), stale: result.stale }
    } finally {
      if (abort) signal?.removeEventListener('abort', abort)
      if (--task.users === 0 && signal?.aborted) task.controller.abort()
    }
  }

  private schedule(url: URL, path: Endpoint, signal: AbortSignal) {
    const heavy = path === 'hero/equip' || path === 'match/find'
    const enqueue = () => {
      const request = this.tail.then(() => {
        signal.throwIfAborted()
        if (Date.now() < this.blockedUntil) throw new QueryError('数据站正在限流或维护，请稍后再试。')
        if (heavy) this.nextHeavy = Date.now() + 2000
        return this.request(url, path, signal)
      })
      this.tail = request.then(() => {}, () => {})
      return request
    }
    if (!heavy) return enqueue()
    // Wait outside the shared HTTP queue so other endpoints can use the cooldown.
    const request = this.heavyTail.then(async () => {
      signal.throwIfAborted()
      while (this.nextHeavy > Date.now() && this.blockedUntil <= Date.now())
        await wait(this.nextHeavy - Date.now(), undefined, { signal })
      return enqueue()
    })
    this.heavyTail = request.then(() => {}, () => {})
    return request
  }

  private async request(url: URL, path: Endpoint, signal: AbortSignal) {
    const timeout = AbortSignal.timeout(10_000)
    try {
      const response = await this.send(url, {
        signal: AbortSignal.any([signal, timeout]),
        redirect: 'error',
        credentials: 'omit',
        headers: { Accept: 'application/json' }
      })
      if (!response.ok) {
        await response.body?.cancel()
        if (response.status === 404 && path === 'hero/lane-matchups')
          throw new QueryError('该英雄在此分路暂无对位和搭配数据。')
        if ([429, 503].includes(response.status)) {
          const retry = response.headers.get('retry-after') ?? ''
          const seconds = Number(retry) || (Date.parse(retry) - Date.now()) / 1000 || 0
          this.blockedUntil = Date.now() + Math.max(60, seconds) * 1000
          throw new QueryError('数据站正在限流或维护，请稍后再试。')
        }
        throw new QueryError('数据站请求失败（HTTP ' + response.status + '），请稍后再试。')
      }
      const data: unknown = await response.json()
      if (path === 'match/find' && data && typeof data === 'object') {
        // Only aggregate team statistics are needed for this plugin.
        Reflect.deleteProperty(data, 'matchIds')
        Reflect.deleteProperty(data, 'lanePhase')
      }
      return data
    } catch (error) {
      signal.throwIfAborted()
      if (error instanceof QueryError) throw error
      if (error instanceof SyntaxError) throw invalid()
      throw new QueryError(timeout.aborted ? '数据站响应超时，请稍后再试。' : '暂时无法连接天元之弈数据站。')
    }
  }
}
