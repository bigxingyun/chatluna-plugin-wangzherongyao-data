import assert from 'node:assert/strict'
import test from 'node:test'
import { createCanvas, loadImage } from '@napi-rs/canvas'
import { Cards, outputMode } from '../lib/cards/index.js'
import { drawCard } from '../lib/cards/draw.js'
import { selectCjkFont } from '../lib/cards/draw.js'
import { Icons } from '../lib/cards/icons.js'
import { Config, apply } from '../lib/index.js'
import { Client } from '../lib/client.js'
import { createQuery } from '../lib/query.js'

const icon = 'https://img.pvp.mcxssg.net/hero/example.webp'

test('Linux TTC collections may only expose the first CJK family', () => {
  assert.equal(selectCjkFont(['DejaVu Sans', 'Noto Sans CJK JP']), 'Noto Sans CJK JP')
  assert.equal(selectCjkFont(['Noto Sans CJK JP', 'Noto Sans CJK SC']), 'Noto Sans CJK SC')
  assert.equal(selectCjkFont(['DejaVu Sans']), undefined)
})
const roster = [
  { id: 106, name: '小乔', roles: '中路', avatarUrl: icon },
  { id: 312, name: '沈梦溪', roles: '中路' },
  { id: 582, name: '元流之子(法师)', roles: '中路' }
]
const data = {
  '/api/allheroes': roster,
  '/api/herostats': roster.map((h, i) => ({
    heroId: h.id,
    heroName: h.name,
    roles: h.roles,
    avatarUrl: h.avatarUrl,
    winRate: 50 + i,
    pickRate: 2.5 + i,
    banRate: 0,
    kda: 0,
    avgJoinGamePercent: 0.64
  })),
  '/api/hero/equip': {
    topFullBuilds: [
      {
        build: Array.from({ length: 6 }, (_, i) => ({ equipName: '装备' + (i + 1), equipIcon: icon })),
        summonerSkill: { skillName: '闪现', skillIcon: icon }
      }
    ]
  },
  '/api/match/find': { totalMatchesFound: 5, camp1WinRate: 0.6, camp2WinRate: 0.4 },
  '/api/global/tier': {
    tiers: Array.from({ length: 20 }, (_, i) => ({
      heroName: '元流之子(射手)',
      role: '发育路',
      tierInRole: 'T0.5',
      lowPick: true,
      highBan: true,
      finalNormalizedTierScore: 90 - i
    }))
  },
  '/api/global/winrate': { blueTeamWinRate: 49, redTeamWinRate: 51, averageDurationInSeconds: 803 }
}
const api = async (url) => Response.json(data[url.pathname])
test('text default, explicit suffix, format overrides and aliases containing 图片', () => {
  assert.equal(Config({}).replyMode, 'text')
  assert.equal(Config({}).loadIcons, true)
  assert.deepEqual(outputMode('小乔 图片', 'text'), { text: '小乔', image: true })
  assert.deepEqual(outputMode('小乔 文字', 'image'), { text: '小乔', image: false })
  assert.deepEqual(outputMode('英雄 小乔 --image', 'text'), { text: '英雄 小乔', image: true })
  assert.equal(outputMode('小乔图片', 'text').image, false)
})
test('all layouts produce decodable PNG including 20 rows and no icons', async (t) => {
  const client = new Client(api)
  const cards = new Cards(false)
  t.after(async () => {
    await client.close()
    await cards.close()
  })
  const query = createQuery(client, Config({}))
  t.mock.method(globalThis, 'fetch', async () => {
    throw Error('icons disabled')
  })
  for (const text of [
    '小乔',
    '趋势 元流之子(法师)',
    '趋势 小乔 禁用率',
    '变化 小乔',
    '对比 元流之子(法师) 小乔',
    '出装 小乔',
    '对位 小乔 沈梦溪 中路',
    '梯度 前20',
    '禁用榜 中单',
    '全局'
  ]) {
    const answer = await query(text)
    assert.ok(answer.ok, text)
    const bytes = await cards.render(answer)
    assert.ok(bytes, text)
    const img = await loadImage(bytes)
    assert.equal(img.width, 940)
    assert.ok(img.height >= 350 && img.height <= 3100)
    if (text === '梯度 前20') assert.ok(img.height > 2100)
    if (text.startsWith('对位')) assert.match(answer.notes.join(''), /不足 30/)
    if (text.startsWith('出装')) assert.equal(answer.card.items[5].name, '装备6')
  }
  assert.equal(globalThis.fetch.mock.callCount(), 0)
})
test('change rankings render twenty dated rows with missing metrics excluded', async (t) => {
  const client = new Client(async (url) => Response.json(Array.from({ length: 21 }, (_, i) => ({
    heroId: i + 1, heroName: '元流之子(射手)', pickRate: 5,
    winRate: url.searchParams.get('date') === '2025-01-01' ? (i ? 49 : null) : 51
  }))))
  const cards = new Cards(false)
  t.after(() => Promise.all([client.close(), cards.close()]))
  const result = await createQuery(client, Config({}))('涨幅榜 前20 2025-01-01 2025-01-02')
  assert.equal(result.card.kind, 'changes')
  assert.equal(result.card.entries.length, 20)
  const img = await loadImage(await cards.render(result))
  assert.ok(img.height > 2000 && img.height <= 3100)
})
test('restrict remote requests, deduplicate, downsize and cache', async (t) => {
  const bytes = createCanvas(666, 666).toBuffer('image/png')
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls.push({ url: url.href, init })
    return new Response(bytes)
  })
  const icons = new Icons(new AbortController().signal)
  const inputs = [
    icon,
    icon,
    undefined,
    'file:///tmp/file.png',
    'http://127.0.0.1/hero/a.png',
    'https://img.pvp.mcxssg.net.example.org/manage/a.png',
    'https://img.pvp.mcxssg.net/api/hero.png',
    icon + '?next=jump',
    icon.replace('.webp', '.svg')
  ]
  const [a, b] = await Promise.all([icons.load(inputs), icons.load(inputs)])
  assert.equal(a.get(icon).width, 160)
  assert.equal(b.get(icon), (await icons.load(inputs)).get(icon))
  assert.equal(calls.length, 1)
  assert.equal(calls[0].url, icon)
  assert.equal(calls[0].init.credentials, 'omit')
  assert.equal(calls[0].init.redirect, 'error')
})
test('bad image data, large dimensions, failed requests and missing icons use placeholders', async (t) => {
  const responses = [
    () => new Response('not an image'),
    () => new Response(createCanvas(1025, 2).toBuffer('image/png')),
    () => new Response(Buffer.alloc(512 * 1024 + 1)),
    () => new Response(null, { status: 404 })
  ]
  t.mock.method(globalThis, 'fetch', async () => responses.shift()())
  const urls = [icon, ...[1, 2, 3].map((i) => icon.replace('example', String(i)))]
  const icons = new Icons(new AbortController().signal)
  assert.equal((await icons.load(urls)).size, 0)
  assert.equal((await icons.load(urls)).size, 0)
  assert.equal(globalThis.fetch.mock.callCount(), 4)
})
test('unloading cancels a pending icon fetch', async (t) => {
  const started = Promise.withResolvers()
  t.mock.method(
    globalThis,
    'fetch',
    async (_, init) =>
      new Promise((_, reject) => {
        init.signal.addEventListener('abort', () => reject(init.signal.reason), { once: true })
        started.resolve()
      })
  )
  const client = new Client(api)
  const cards = new Cards(true)
  const answer = await createQuery(client, Config({}))('小乔')
  const done = assert.rejects(cards.render(answer), { name: 'AbortError' })
  await started.promise
  await cards.close()
  await done
  await client.close()
})
test('oversized labels fit inside cards and tools exclude image payloads', async (t) => {
  let command, tool, dispose
  const warnings = []
  const ctx = {
    logger: { warn: (message) => warnings.push(message) },
    command: () => ({
      action: (fn) => {
        command = fn
      }
    }),
    tools: {
      define: (def) => {
        tool = def
      }
    },
    effect: (setup) => {
      dispose = setup()
    },
    inject: (_, fn) => fn(ctx)
  }
  const long = '乔'.repeat(60)
  t.mock.method(globalThis, 'fetch', async () => Response.json([{ heroId: 1, heroName: long, winRate: 49.12 }]))
  apply(ctx, Config({ replyMode: 'image' }))
  t.after(() => dispose())
  const message = await command({}, long)
  assert.match(message, /^<img src="data:image\/png;base64,/)
  assert.equal(warnings.length, 0)
  const result = await tool.run({ query: long + ' 图片' }, { signal: new AbortController().signal })
  assert.ok(!('card' in result))
  assert.equal(globalThis.fetch.mock.callCount(), 1)
})

test('long labels in hero, ranking and duel cards stay inside their layouts', async () => {
  const long = '元流之子（非常非常长的测试英雄名称）'
  const base = {
    ok: true,
    action: '英雄',
    title: long + ' 数据详情标题也很长',
    date: '2026-12-23',
    rows: [],
    notes: ['这是一条很长的说明文字，用来检查底部注释是否会碰到卡片边缘。'],
    source: '天元之弈数据站这是很长的来源名称',
    url: 'https://pvp.mcxssg.net/heroes/very-long-path-for-overflow-check'
  }
  const cards = [
    {
      ...base,
      card: {
        kind: 'hero',
        mode: '巅峰千强',
        hero: {
          name: long,
          roles: '中路/打野/发育路/游走',
          winRate: 47.3,
          pickRate: 12.01,
          banRate: 2.39,
          kda: 3.02,
          join: 63.97,
          damage: 5591,
          economy: 614
        }
      }
    },
    {
      ...base,
      action: '榜单',
      card: {
        kind: 'ranking',
        entries: Array.from({ length: 5 }, (_, i) => ({
          name: long,
          role: '对抗路/中路/发育路/打野/游走',
          rate: 53 - i
        }))
      }
    },
    {
      ...base,
      action: '对比',
      card: {
        kind: 'compare',
        heroes: [
          { name: long, roles: '中路/打野/发育路', winRate: 47.3, pickRate: 12, banRate: 2 },
          { name: long, roles: '对抗路/游走/打野', winRate: 49, pickRate: 4, banRate: 1 }
        ]
      }
    }
  ]
  for (const answer of cards) {
    const image = await loadImage(await drawCard(answer, new Map()))
    assert.equal(image.width, 940)
    assert.ok(image.height <= 3100)
  }
})
