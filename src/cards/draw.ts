import { createCanvas, GlobalFonts, type SKRSContext2D } from '@napi-rs/canvas'
import type { Icon } from './icons.js'
import type { Layout, Portrait, Rank, Success } from './model.js'

const width = 940
const ink = '#13263b',
  paper = '#f8fafc',
  muted = '#54697e',
  line = '#dce5ed'
const aqua = '#58e5cb',
  blue = '#2466ca',
  teal = '#007e74',
  coral = '#ce5038'
const pale = '#b9ccdc'
const percent = (n?: number) => (n == null ? '暂无' : n.toFixed(2) + '%')
const sign = (n: number) => (n > 0 ? '+' : '') + n.toFixed(2)
const fonts = GlobalFonts.families.map((f) => f.family)
const preferredFonts = [
  'Microsoft YaHei',
  'Noto Sans CJK SC',
  'Noto Sans SC',
  'PingFang SC',
  'Source Han Sans SC',
  'WenQuanYi Micro Hei',
  'SimHei',
  'DengXian',
  'Microsoft JhengHei',
  'SimSun',
  // Skia can expose just the first family in a pan-CJK .ttc collection.
  'Noto Sans CJK JP',
  'Noto Sans CJK TC',
  'Noto Sans CJK HK',
  'Noto Sans CJK KR'
]
export function selectCjkFont(available: readonly string[]) {
  return preferredFonts.find((f) => available.includes(f))
}
const cjk = selectCjkFont(fonts)
const digits = fonts.includes('Arial') ? 'Arial' : 'DejaVu Sans'

class Paint {
  constructor(
    readonly ctx: SKRSContext2D,
    readonly icons: Map<string, Icon>
  ) {}
  font(size: number, bold = false) {
    this.ctx.font = `${bold ? 'bold' : 'normal'} ${size}px "${digits}", "${cjk}", sans-serif`
  }
  text(
    value: string,
    x: number,
    y: number,
    size: number,
    color = ink,
    bold = false,
    align: 'left' | 'right' | 'center' = 'left',
    max = width - 92
  ) {
    const c = this.ctx
    let rendered = value
    let renderedSize = size
    this.font(renderedSize, bold)
    if (c.measureText(rendered).width > max) {
      renderedSize = Math.max(12, size * (max / c.measureText(rendered).width))
      this.font(renderedSize, bold)
      while (rendered.length > 1 && c.measureText(rendered).width > max) {
        rendered = rendered.slice(0, -1)
        if (c.measureText(rendered + '…').width <= max) {
          rendered += '…'
          break
        }
      }
      if (rendered.length === 1 && c.measureText(rendered).width > max) rendered = '…'
    }
    c.textBaseline = 'middle'
    c.textAlign = align
    c.fillStyle = color
    c.fillText(rendered, x, y, max)
  }
  box(x: number, y: number, w: number, h: number, r: number, fill: string) {
    if (w <= 0) return
    const c = this.ctx
    c.fillStyle = fill
    c.beginPath()
    c.roundRect(x, y, w, h, r)
    c.fill()
  }
  portrait(item: Portrait, x: number, y: number, size: number, radius = size / 4) {
    const c = this.ctx
    const image = item.icon && this.icons.get(item.icon)
    c.save()
    c.beginPath()
    c.roundRect(x, y, size, size, radius)
    c.clip()
    if (image) {
      const side = Math.min(image.width, image.height)
      c.drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, x, y, size, size)
    } else {
      this.box(x, y, size, size, 0, '#284862')
      this.text(Array.from(item.name)[0] ?? '?', x + size / 2, y + size / 2, size * 0.5, aqua, true, 'center')
    }
    c.restore()
  }
  wrap(lines: string[], size: number, max: number) {
    this.font(size)
    const rows: string[] = []
    for (const line of lines) {
      let s = ''
      for (const ch of line) {
        if (this.ctx.measureText(s + ch).width > max) {
          rows.push(s)
          s = ''
        }
        s += ch
      }
      rows.push(s)
    }
    return rows
  }
  bar(x: number, y: number, w: number, n: number, color: string) {
    this.box(x, y, w, 12, 6, line)
    this.box(x, y, (w * n) / 100, 12, 6, color)
  }
}

function frame(p: Paint, a: Success, height: number, foot: number, notes: string[]) {
  const c = p.ctx
  c.fillStyle = '#edf3f5'
  c.fillRect(0, 0, width, height)
  const bg = c.createLinearGradient(0, 0, width, 0)
  bg.addColorStop(0, '#0d1c31')
  bg.addColorStop(0.65, '#132c47')
  bg.addColorStop(1, '#124651')
  c.fillStyle = bg
  c.fillRect(0, 0, width, 265)
  c.save()
  c.beginPath()
  c.rect(0, 0, width, 265)
  c.clip()
  c.strokeStyle = '#77ddce25'
  for (let i = 0; i < 6; i++) {
    c.beginPath()
    c.arc(862, 250, 106 + i * 29, 0, Math.PI * 2)
    c.stroke()
  }
  c.translate(796, 205)
  c.rotate(-Math.PI / 4)
  c.fillStyle = '#92ffed09'
  for (let i = 0; i < 3; i++) c.fillRect(-320, 35 * i, 640, 23)
  c.restore()
  c.save()
  c.translate(60, 50)
  c.rotate(Math.PI / 4)
  p.box(-14, -14, 28, 28, 4, aqua)
  p.box(-6, -6, 12, 12, 2, ink)
  c.restore()
  p.text('王者荣耀', 95, 51, 26, paper, true)
  p.text('／  ' + a.action + (a.action === 'BP' ? ' 分析' : a.action === '榜单' ? '' : '数据'), 217, 51, 23, aqua, true)
  const period = a.startDate ? a.startDate + ' → ' + a.date : a.date?.replaceAll('-', '  /  ')
  p.text(period ?? '站点默认周期', 894, 51, 23, pale, true, 'right')
  p.box(44, 86, 852, 1, 0, '#ffffff2e')
  notes.forEach((s, i) => p.text(s, 48, foot + 32 + i * 30, 18, muted, false, 'left', width - 96))
  p.text(a.source + '  ·  ' + a.url.replace('https://', ''), 892, height - 23, 16, muted, false, 'right', width - 96)
}

function heading(p: Paint, title: string, subtitle?: string, portrait?: Portrait) {
  const x = portrait ? 204 : 48
  if (portrait) {
    p.box(45, 113, 132, 132, 32, '#7ce7d5')
    p.portrait(portrait, 49, 117, 124, 28)
  }
  p.text(title, x, subtitle ? 148 : 176, 56, paper, true, 'left', 890 - x)
  if (subtitle) p.text(subtitle, x, 216, 24, pale, false, 'left', 890 - x)
}

function heroPanel(p: Paint, layout: Extract<Layout, { kind: 'hero' }>) {
  const h = layout.hero
  const detail = [
    ['KDA', h.kda],
    ['参团率', h.join === undefined ? undefined : percent(h.join)],
    ['分均输出', h.damage],
    ['分均经济', h.economy]
  ].filter(([, n]) => n !== undefined)
  return {
    bottom: detail.length ? 668 : 610,
    draw() {
      heading(p, h.name, [h.roles, layout.mode].filter(Boolean).join('   /   '))
      p.box(36, 275, 868, this.bottom - 275, 28, '#fbfdfd')
      p.box(64, 306, 222, 280, 28, '#edf7f5')
      p.box(76, 318, 198, 198, 32, '#d8f6ef')
      p.portrait(h, 84, 326, 182, 32)
      p.text('英雄档案', 175, 533, 19, muted, true, 'center')
      p.box(84, 550, 182, 28, 14, '#d9f2eb')
      p.text(h.roles || '全分路', 175, 564, 18, teal, true, 'center', 166)
      p.ctx.save()
      if (!detail.length) p.ctx.translate(0, 47)
      p.text('数据概览', 306, 303, 21, muted, true)
      const series = [
        ['胜率', h.winRate, teal, '#e4f7f1'],
        ['出场率', h.pickRate, blue, '#eaf1ff'],
        ['禁用率', h.banRate, coral, '#ffede8']
      ] as const
      series.forEach(([label, value, color, tint], i) => {
        const x = i === 0 ? 306 : 580 + (i - 1) * 144
        const cardWidth = i === 0 ? 258 : 132
        const c = p.ctx
        c.fillStyle = tint
        if (i === 0) {
          const gradient = c.createLinearGradient(x, 330, x + cardWidth, 500)
          gradient.addColorStop(0, '#12334a')
          gradient.addColorStop(1, '#0b786f')
          c.fillStyle = gradient
        }
        c.beginPath()
        c.roundRect(x, 330, cardWidth, 170, 20)
        c.fill()
        p.box(x, 330, cardWidth, 6, 3, color)
        p.text(i === 0 ? '核心胜率' : label, x + (i === 0 ? 24 : cardWidth / 2), 365, i === 0 ? 22 : 20, i === 0 ? '#b8eee2' : color, true, i === 0 ? 'left' : 'center', cardWidth - (i === 0 ? 36 : 18))
        p.text(percent(value), x + (i === 0 ? 24 : cardWidth / 2), 420, i === 0 ? 46 : 30, i === 0 ? paper : ink, true, i === 0 ? 'left' : 'center', cardWidth - (i === 0 ? 48 : 20))
        p.bar(x + (i === 0 ? 24 : 14), 468, i === 0 ? 210 : 104, value ?? 0, color)
      })
      p.ctx.restore()
      if (!detail.length) return
      p.box(306, 526, 562, 2, 0, line)
      detail.forEach(([label, value], i) => {
        const w = 562 / detail.length,
          x = 306 + w * (i + 0.5)
        if (i) p.box(x - w / 2, 560, 2, 76, 0, line)
        p.text(String(label), x, 570, 21, muted, false, 'center')
        p.text(String(value), x, 620, 32, ink, true, 'center', w - 20)
      })
    }
  }
}

function buildPanel(p: Paint, layout: Extract<Layout, { kind: 'build' }>, title: string) {
  const { hero, items, skill, skillIcon } = layout
  if (items.length > 9) throw Error('Too many items')
  return {
    bottom: 391 + Math.ceil(items.length / 3) * 186,
    draw() {
      heading(p, hero.name, title.split(' · ').slice(1).join('   /   '), hero)
      p.box(36, 275, 868, this.bottom - 275, 28, paper)
      p.text(layout.complete ? '热门套装' : '各位置热门单件', 74, 323, 28, ink, true)
      if (skill) {
        p.portrait({ name: skill, icon: skillIcon }, 600, 298, 50, 14)
        p.text('召唤师技能 · ' + skill, 665, 323, 23, muted, true, 'left', 212)
      }
      p.box(72, 365, 796, 2, 0, line)
      items.forEach((item, i) => {
        const x = 190 + 280 * (i % 3),
          y = 388 + Math.floor(i / 3) * 186
        p.portrait(item, x - 51, y, 102, 24)
        if (layout.complete) {
          p.box(x - 70, y - 4, 42, 34, 10, ink)
          p.text(String(i + 1).padStart(2, '0'), x - 49, y + 14, 20, aqua, true, 'center')
        }
        p.text(item.name, x, y + 139, 27, ink, true, 'center', 250)
      })
    }
  }
}

function rankingPanel(p: Paint, title: string, entries: Rank[]) {
  return {
    bottom: 235 + entries.length * 95,
    draw() {
      p.text(title, 48, 150, 42, paper, true, 'left', 674)
      p.text(entries.length + ' 位英雄', 892, 152, 24, aqua, true, 'right')
      p.box(36, 213, 868, this.bottom - 213, 28, paper)
      entries.forEach((entry, i) => {
        const y = 270 + i * 95
        if (i) p.box(70, y - 48, 800, 1, 0, line)
        const rankTone = i === 0 ? '#d5a62a' : i === 1 ? '#71859a' : i === 2 ? '#b36b43' : muted
        if (i < 3) p.box(62, y - 31, 58, 62, 18, i === 0 ? '#fff4cf' : i === 1 ? '#edf2f6' : '#f8e8df')
        p.text(String(i + 1).padStart(2, '0'), 91, y, 25, rankTone, true, 'center', 52)
        p.portrait(entry, 145, y - 34, 68, 18)
        p.text(entry.name, 238, y - 16, 29, ink, true, 'left', 300)
        p.text(entry.role, 238, y + 19, 20, muted, false, 'left', 300)
        if (entry.tier) {
          const flag = [entry.banned && '高禁用', entry.low && '低出场'].filter(Boolean).join(' · ')
          p.text(flag, 650, y, 20, coral, true, 'right', 156)
          const top = entry.tier.startsWith('T0')
          p.box(764, y - 26, 108, 52, 14, top ? '#c6f4e9' : '#e1ebfd')
          p.text(entry.tier, 818, y + 1, 28, top ? teal : blue, true, 'center', 90)
        } else if (entry.rate !== undefined) {
          p.bar(570, y - 6, 170, entry.rate, i < 3 ? teal : blue)
          p.box(754, y - 27, 118, 54, 15, i < 3 ? '#e5f7f2' : '#edf2fc')
          p.text(percent(entry.rate), 813, y, 27, i < 3 ? teal : ink, true, 'center', 108)
        }
      })
    }
  }
}

function duelPanel(p: Paint, layout: Extract<Layout, { kind: 'match' | 'compare' }>, title: string) {
  const match = layout.kind === 'match'
  return {
    bottom: match ? 626 : 752,
    draw() {
      const subtitle = match ? layout.position + '   /   ' + layout.count + ' 场对局' : title
      p.text(subtitle, 470, 133, 26, pale, true, 'center')
      layout.heroes.forEach((h, i) => {
        const x = i ? 685 : 255
        p.box(x - 68, 175, 136, 136, 36, i ? '#ffae8f' : aqua)
        p.portrait(h, x - 64, 179, 128, 32)
      })
      p.box(433, 214, 74, 74, 37, '#f7fbfc')
      p.text('VS', 470, 251, 31, ink, true, 'center')
      p.box(36, 311, 398, 82, 20, '#dff6f0')
      p.box(504, 311, 400, 82, 20, '#ffebe5')
      p.text(layout.heroes[0].name, 235, 351, 31, teal, true, 'center', 350)
      p.text(layout.heroes[1].name, 704, 351, 31, coral, true, 'center', 350)
      p.text(layout.heroes[0].roles || '全分路', 235, 378, 18, muted, false, 'center', 350)
      p.text(layout.heroes[1].roles || '全分路', 704, 378, 18, muted, false, 'center', 350)
      p.box(36, 410, 868, this.bottom - 410, 28, paper)
      p.box(36, 410, 434, 6, 3, teal)
      p.box(470, 410, 434, 6, 3, coral)
      p.text('左方 · ' + layout.heroes[0].name, 80, 440, 19, teal, true, 'left', 330)
      p.text('右方 · ' + layout.heroes[1].name, 860, 440, 19, coral, true, 'right', 330)
      if (match) {
        const [a, b] = layout.sides
        p.text('整场胜率', 470, 471, 25, muted, true, 'center')
        p.text(percent(a.winRate), 80, 471, 50, teal, true)
        p.text(percent(b.winRate), 860, 471, 50, coral, true, 'right')
        if (a.winRate != null && b.winRate != null && Math.abs(a.winRate + b.winRate - 100) < 0.1) {
          p.box(80, 519, 780, 16, 8, coral)
          p.box(80, 519, (780 * a.winRate) / 100, 16, 8, teal)
        }
        layout.sides.forEach((s, i) =>
          p.text(
            '较基准 ' + (s.delta == null ? '暂无' : sign(s.delta) + ' 个百分点'),
            i ? 860 : 80,
            579,
            24,
            muted,
            true,
            i ? 'right' : 'left',
            370
          )
        )
      } else {
        const [a, b] = layout.heroes
        const series = [
          ['胜率', a.winRate, b.winRate],
          ['出场率', a.pickRate, b.pickRate],
          ['禁用率', a.banRate, b.banRate]
        ] as const
        series.forEach(([label, x, y], i) => {
          const cy = 480 + 100 * i
          if (i) p.box(80, cy - 50, 780, 1, 0, line)
          p.text(label, 470, cy - 16, 26, ink, true, 'center')
          p.text(
            x == null || y == null ? '差值暂无' : '左 − 右   ' + sign(x - y) + ' 个百分点',
            470,
            cy + 20,
            21,
            muted,
            false,
            'center'
          )
          p.text(percent(x), 82, cy, 38, teal, true)
          p.text(percent(y), 858, cy, 38, coral, true, 'right')
        })
      }
    }
  }
}

function trendPanel(p: Paint, layout: Extract<Layout, { kind: 'trend' }>) {
  const { hero, icon, mode, dates, series } = layout
  const colors = { 胜率: teal, 出场率: blue, 禁用率: coral }
  const spacing = 100
  const x = (i: number) => 248 + spacing * i
  const rowHeight = series.length === 1 ? 248 : 166
  return {
    bottom: 366 + rowHeight * series.length,
    draw() {
      heading(p, hero, mode + '   /   近 7 天趋势', { name: hero, icon })
      p.box(36, 283, 868, this.bottom - 283, 28, '#fbfdfd')
      p.text('期末值', 66, 321, 20, muted, true)
      dates.forEach((d, i) => {
        if (i === dates.length - 1) p.box(x(i) - 41, 303, 82, 36, 14, ink)
        p.text(d.slice(5).replace('-', '/'), x(i), 321, 20, i === dates.length - 1 ? paper : muted, true, 'center', 76)
      })
      series.forEach(({ label, values, deltaPoints }, index) => {
        const y = 354 + index * rowHeight
        const color = colors[label]
        p.box(62, y, 816, 1, 0, line)
        const mid = y + rowHeight / 2
        p.box(64, mid - 52, 5, 20, 2, color)
        p.text(label, 80, mid - 42, 21, color, true)
        p.text(percent(values.at(-1) ?? undefined), 62, mid - 1, 31, ink, true, 'left', 130)
        const delta = deltaPoints == null ? '首尾暂无' : sign(deltaPoints) + ' 点'
        p.text(delta, 65, mid + 41, 20, muted, true, 'left', 126)
        const samples = values.filter((v) => v != null)
        const min = samples.length ? Math.min(...samples) : 0
        const max = samples.length ? Math.max(...samples) : 0
        const top = y + 62, bottom = y + rowHeight - 31
        const center = (min + max) / 2
        // Keep flat lines centered. A tiny change should not span the entire plot.
        const scale = (bottom - top) / Math.max(1, max - min)
        const cy = (v: number) => (top + bottom) / 2 - (v - center) * scale
        for (const h of [top, (top + bottom) / 2, bottom]) p.box(x(0), h, 600, 1, 0, line)
        const c = p.ctx
        c.save()
        c.strokeStyle = color
        c.lineWidth = 4
        c.lineJoin = 'round'
        c.beginPath()
        values.forEach((v, i) => {
          if (v == null) return
          if (values[i - 1] == null) c.moveTo(x(i), cy(v))
          else c.lineTo(x(i), cy(v))
        })
        c.stroke()
        c.restore()
        values.forEach((v, i) => {
          p.text(v == null ? '—' : v.toFixed(2), x(i), y + 27, 21, i === values.length - 1 ? color : ink, true, 'center', 86)
          if (v == null) return
          const r = i === values.length - 1 ? 8 : 6
          p.box(x(i) - r, cy(v) - r, 2 * r, 2 * r, r, color)
          p.box(x(i) - 3, cy(v) - 3, 6, 6, 3, paper)
        })
      })
    }
  }
}

function changesPanel(p: Paint, layout: Extract<Layout, { kind: 'changes' }>, title: string) {
  const ranked = !layout.hero
  return {
    bottom: 302 + layout.entries.length * 86,
    draw() {
      p.text(title, 48, 150, 42, paper, true, 'left', 842)
      p.box(36, 213, 868, this.bottom - 213, 28, paper)
      p.text(ranked ? '英雄' : '指标', 72, 256, 24, muted, true)
      p.text(layout.startDate, 495, 256, 23, muted, true, 'right')
      p.text(layout.endDate, 680, 256, 23, muted, true, 'right')
      p.text('变化（百分点）', 876, 256, 22, muted, true, 'right')
      layout.entries.forEach(({ label, before, after, deltaPoints }, i) => {
        const y = 338 + 86 * i
        p.box(70, y - 43, 800, 1, 0, line)
        if (ranked) p.text(String(i + 1).padStart(2, '0'), 70, y, 23, muted, true)
        p.text(label, ranked ? 119 : 72, y, 27, ink, true, 'left', 226)
        p.text(percent(before), 495, y, 28, muted, false, 'right')
        p.text(percent(after), 680, y, 28, ink, true, 'right')
        const tone = !deltaPoints ? muted : deltaPoints > 0 ? teal : coral
        p.box(726, y - 25, 144, 50, 14, !deltaPoints ? line : deltaPoints > 0 ? '#d6f5ed' : '#ffe7df')
        p.text(deltaPoints == null ? '暂无' : sign(deltaPoints), 798, y, 28, tone, true, 'center', 132)
      })
    }
  }
}

function panel(p: Paint, a: Success) {
  const card = a.card
  switch (card?.kind) {
    case 'trend':
      return trendPanel(p, card)
    case 'hero':
      return heroPanel(p, card)
    case 'build':
      return buildPanel(p, card, a.title)
    case 'ranking':
      return rankingPanel(p, a.title, card.entries)
    case 'changes':
      return changesPanel(p, card, a.title)
    case 'compare':
    case 'match':
      return duelPanel(p, card, a.title)
    default: {
      const groups = a.rows.map((s) => p.wrap([s], 27, 788))
      const bottom = 246 + groups.reduce((n, g) => n + g.length * 41 + 26, 0)
      return {
        bottom,
        draw() {
          p.text(a.title, 48, 150, 42, paper, true, 'left', 838)
          p.box(36, 213, 868, bottom - 213, 28, paper)
          let y = 265
          for (const [i, lines] of groups.entries()) {
            if (i) p.box(72, y - 34, 796, 1, 0, line)
            for (const s of lines) {
              p.text(s, 74, y, 27, i === 0 ? teal : ink, i === 0, 'left', 790)
              y += 41
            }
            y += 26
          }
        }
      }
    }
  }
}

export async function drawCard(answer: Success, icons: Map<string, Icon>) {
  if (!cjk) throw Error('未检测到中文字体，请安装 Noto Sans CJK 后重启 ChatLuna')
  const canvas = createCanvas(width, 1)
  const p = new Paint(canvas.getContext('2d'), icons)
  const body = panel(p, answer)
  const notes = p.wrap(answer.card?.kind === 'trend'
    ? ['每日数值单位为 %，首尾差值单位为百分点。各行纵轴独立缩放。', ...answer.notes]
    : answer.notes, 21, width - 96)
  const height = body.bottom + notes.length * 32 + 86
  if (height > 3100) throw Error('Card too tall')
  canvas.height = height
  frame(p, answer, height, body.bottom, notes)
  body.draw()
  return canvas.encode('png')
}
