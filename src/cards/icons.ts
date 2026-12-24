import { createCanvas, loadImage, type Image, type Canvas } from '@napi-rs/canvas'
import { imageSize } from 'image-size'

const maxBytes = 512 * 1024
const iconHost = 'https://img.pvp.mcxssg.net'
function allowed(value: string | undefined): value is string {
  if (!value || !URL.canParse(value)) return false
  const url = new URL(value)
  return (
    url.origin === iconHost &&
    !url.username &&
    !url.password &&
    !url.search &&
    !url.hash &&
    /^\/(?:manage|hero)\/[\w/-]+\.(?:png|jpe?g|webp)$/i.test(url.pathname)
  )
}

async function download(url: string, signal: AbortSignal) {
  const response = await fetch(new URL(url), {
    signal,
    credentials: 'omit',
    redirect: 'error',
    headers: { Accept: 'image/png,image/jpeg,image/webp' }
  })
  if (!response.ok || !response.body || Number(response.headers.get('content-length')) > maxBytes) {
    await response.body?.cancel()
    return
  }
  const parts: Uint8Array[] = []
  let length = 0
  for await (const chunk of response.body) {
    length += chunk.byteLength
    if (length > maxBytes) return
    parts.push(chunk)
  }
  const bytes = Buffer.concat(parts)
  const info = imageSize(bytes)
  if (!['jpg', 'png', 'webp'].includes(info.type ?? '') || info.width > 1024 || info.height > 1024) return
  signal.throwIfAborted()
  const image = await loadImage(bytes)
  if (Math.max(image.width, image.height) <= 160) return image
  const thumb = createCanvas(160, 160)
  const side = Math.min(image.width, image.height)
  thumb
    .getContext('2d')
    .drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, 160, 160)
  return thumb
}

export type Icon = Image | Canvas
type Entry = { expires: number; image?: Icon }
export class Icons {
  private cache = new Map<string, Entry>()
  private pending = new Map<string, Promise<Icon | undefined>>()

  constructor(private signal: AbortSignal) {}

  private get(url: string) {
    const cached = this.cache.get(url)
    if (cached && cached.expires > Date.now()) return Promise.resolve(cached.image)
    const pending = this.pending.get(url)
    if (pending) return pending
    const request = download(url, AbortSignal.any([this.signal, AbortSignal.timeout(2200)]))
      .catch(() => undefined)
      .then((image) => {
        this.pending.delete(url)
        this.cache.delete(url)
        if (this.cache.size >= 80) this.cache.delete(this.cache.keys().next().value!)
        this.cache.set(url, { image, expires: Date.now() + (image ? 3600000 : 60_000) })
        return image
      })
    this.pending.set(url, request)
    return request
  }

  async load(urls: (string | undefined)[]) {
    const results = new Map<string, Icon>()
    const todo = [...new Set(urls.filter(allowed))].slice(0, 20)
    const deadline = Date.now() + 2100
    const worker = async () => {
      while (todo.length && Date.now() < deadline && !this.signal.aborted) {
        const url = todo.shift()!
        const image = await this.get(url)
        if (image) results.set(url, image)
      }
    }
    await Promise.all(Array.from({ length: Math.min(4, todo.length) }, worker))
    this.signal.throwIfAborted()
    return results
  }
}
