import test from 'node:test'
import assert from 'node:assert/strict'
import { Config } from '../lib/index.js'
import { Client } from '../lib/client.js'
import { createQuery, render } from '../lib/query.js'
import { beijing, modes, parseInput } from '../lib/input.js'

const sample = [
  {
    heroId: 106,
    heroName: '小乔',
    roles: '中路',
    winRate: 47.3,
    pickRate: 12.01,
    banRate: 0.1,
    kda: 3.02,
    avgJoinGamePercent: 0.6397,
    aqAreaTop10Power: 18117,
    aqAreaTop100Power: 16122
  },
  { heroId: 312, heroName: '沈梦溪', roles: '中路', winRate: 49.3, pickRate: 0.4, banRate: 0 },
  { heroId: 518, heroName: '马超', roles: '打野/对抗路', winRate: 53, pickRate: 2.5, banRate: 0 },
  { heroId: 581, heroName: '元流之子(坦克)', roles: '游走', winRate: 51, pickRate: 8 },
  { heroId: 582, heroName: '元流之子(法师)', roles: '中路', winRate: 50, pickRate: 3 }
]
const dir = sample.map(({ heroId: id, heroName: name, roles }) => ({ id, name, roles }))
const json = (value) => Response.json(value)
function setup(t, send, config = {}) {
  const requests = []
  const client = new Client(async (url, init) => {
    requests.push(url)
    return send ? send(url, init) : json(sample)
  })
  t.after(() => client.close())
  const query = createQuery(client, Config(config))
  return { client, requests, query, reply: async (input) => render(await query(input)) }
}

test('five modes, mixed units, pinyin, alias and exact zero', async (t) => {
  const { reply, requests } = setup(t, undefined, { aliases: { 乔妹: '小乔' } })
  for (const [mode, id] of Object.entries(modes)) {
    const output = await reply('小乔 ' + mode)
    assert.match(output, /47\.30%.*12\.01%.*0\.10%/)
    assert.match(output, /63\.97%/)
    assert.equal(requests.at(-1).searchParams.get('gameMode'), String(id))
  }
  for (const name of ['xq', 'XIAOQIAO', '乔妹']) assert.match(await reply(name), /小乔/)
  assert.match(await reply('沈梦溪'), /禁用 0\.00%[\s\S]*出场率较低/)
  assert.match(await reply('元流之子'), /坦克.*法师/)
  assert.match(await reply('元流之子（法师）'), /禁用 暂无/)
  assert.match(await reply('对比 小乔 沈梦溪'), /-2\.00 个百分点/)
  assert.match(await reply('对比 乔妹 小乔'), /不同/)
  assert.match(await reply('战力 小乔 安卓Q区'), /18117.*16122/)
  assert.equal(requests.length, 5)
})

test('natural-language hero phrases preserve explicit query semantics', () => {
  const settings = Config({})
  assert.equal(parseInput('小乔胜率多少', settings).heroes[0], '小乔')
  assert.equal(parseInput('谁克制小乔', settings).action, '克制')
  assert.equal(parseInput('小乔怎么出装', settings).action, '出装')
  assert.equal(parseInput('中路胜率榜前5', settings).action, '榜单')
  assert.equal(parseInput('中路胜率榜前5', settings).lane, '中路')
  assert.equal(parseInput('小乔和沈梦溪对比', settings).action, '对比')
})
test('trend spans seven dates by ID, keeps gaps and zero, reuses snapshots', async (t) => {
  const { query, requests } = setup(t, (url) => {
    const date = url.searchParams.get('date')
    if (date === '2025-12-30') return json([])
    if (date === '2026-01-01') return json([{ ...sample[0], heroId: 999 }])
    return json([{ ...sample[0], heroName: date === '2026-01-03' ? '小乔' : '旧名',
      winRate: date === '2025-12-28' ? 46.1 : 47.3, banRate: 0,
      pickRate: date === '2025-12-28' ? null : 6 }])
  })
  const [a, b] = await Promise.all(['趋势 xq 1350+', '趋势 小乔 1350+ 禁用率'].map((s) => query(s + ' 2026-01-03')))
  assert.equal(a.card.kind, 'trend')
  assert.equal(a.startDate, '2025-12-28')
  assert.deepEqual(a.statistics.series[0].values, [46.1, 47.3, null, 47.3, null, 47.3, 47.3])
  assert.deepEqual(a.statistics.series.map((s) => s.deltaPoints), [1.2, null, 0])
  assert.deepEqual(b.statistics.series, [a.statistics.series[2]])
  assert.match(render(a), /12-28｜46.10%｜暂无｜0.00%[\s\S]*胜率 \+1.20/)
  await query('小乔 1350+ 2025-12-29')
  assert.equal(requests.length, 7)
  assert.ok(requests.every((r) => r.searchParams.get('gameMode') === '3'))
})

test('trend phrases, fallback across leap day, explicit date and incompatible options', async (t) => {
  t.mock.method(Date, 'now', () => Date.parse('2024-03-01T16:05:00Z'))
  const { query, requests, reply } = setup(t, (url) => json(url.searchParams.get('date') === '2024-03-01' ? [] : sample))
  for (const input of ['趋势 小乔 胜率 出场率', '趋势 小乔 中路', '趋势 小乔 昨天 前天', '趋势 小乔 前5'])
    assert.equal((await query(input)).ok, false)
  assert.equal(requests.length, 0)
  const a = await query('小乔近7天胜率趋势')
  assert.equal(a.date, '2024-02-29')
  assert.equal(a.startDate, '2024-02-23')
  assert.equal(a.statistics.series.length, 1)
  assert.equal(a.statistics.series[0].label, '胜率')
  assert.equal((await query('小乔的走势')).statistics.series.length, 3)
  assert.match(await reply('趋势 小乔 昨天'), /2024-03-01 暂无数据/)
  assert.match(await reply('趋势 元流之子(法师) 禁用率'), /没有可用的禁用率/)
  assert.equal(requests.length, 8)
})

test('trend stops on throttling and propagates cancellation', async (t) => {
  const { query, requests, reply } = setup(t, () => requests.length === 1 ? json(sample) : new Response(null, { status: 429 }))
  assert.match(await reply('趋势 小乔'), /限流/)
  assert.equal(requests.length, 2)
  await assert.rejects(query('趋势 小乔', AbortSignal.abort()), { name: 'AbortError' })
})

function laneData(position = 1, heroId = 106) {
  return {
    heroId,
    position,
    baselineWinRate: 0.4801,
    baselineMatches: 89184,
    lanes: [
      { position: 3, heroes: [{ heroName: '异路', winRate: 0.1, totalMatches: 200 }] },
      {
        position,
        heroes: [
          { heroName: '少样本', winRate: 0.1, totalMatches: 99 },
          { heroName: '王昭君', winRate: 0.4575, totalMatches: 811 },
          { heroName: '大乔', winRate: 0.4416, totalMatches: 4676 },
          { heroName: '沈梦溪', winRate: 0.4868, totalMatches: 11721 },
          { heroName: '相同', winRate: 0.4801, totalMatches: 111 },
          { heroName: '妲己', winRate: 0.5542, totalMatches: 498 }
        ]
      }
    ],
    synergyLanes: [
      { position: 4, heroes: [{ heroName: '鬼谷子', winRate: 0.5381, totalMatches: 2163 }] },
      { position: 3, heroes: [{ heroName: '打野队友', winRate: 0.55, totalMatches: 100 }] }
    ]
  }
}
function relationSetup(t, data = laneData(), config = {}) {
  return setup(t, (url) => (url.pathname === '/api/allheroes' ? json(dir) : json(data)), config)
}
test('direction, selected lane, threshold, delta and one shared response', async (t) => {
  const { query, reply, requests } = relationSetup(t)
  const counters = await query('克制 小乔 前1')
  assert.equal(counters.statistics.hero, '小乔')
  assert.deepEqual(counters.statistics.entries, [
    { name: '大乔', lane: '中路', winRatePercent: 44.16, deltaPoints: -3.85, matches: 4676 }
  ])
  const strong = await reply('优势 小乔')
  assert.match(strong, /妲己.*\+7\.41.*498[\s\S]*沈梦溪/)
  assert.doesNotMatch(strong, /王昭君|大乔|相同/)
  assert.match(await reply('搭配 小乔 游走'), /鬼谷子.*53\.81%/)
  assert.doesNotMatch(await reply('搭配 小乔 队友辅助'), /打野队友/)
  assert.match(await reply('搭配 小乔'), /打野队友.*100 场/)
  assert.equal(requests.length, 2)
})
test('multi-role selection must be explicit and position zero survives', async (t) => {
  const { reply, requests } = relationSetup(t, laneData(0, 518), { minMatches: 500 })
  assert.match(await reply('克制 马超'), /请指定马超的分路/)
  assert.equal(requests.length, 1)
  assert.match(await reply('搭配 马超 上路 队友游走'), /鬼谷子/)
  assert.equal(requests.at(-1).searchParams.get('position'), '0')
  assert.match(await reply('搭配 马超 对抗路 队友打野'), /暂无符合/)
  assert.match(await reply('搭配 马超 对抗路 队友上路'), /不同分路/)
  assert.equal(requests.length, 2)
})
test('reject unsupported filters without HTTP', async (t) => {
  const { query, requests } = relationSetup(t)
  for (const text of [
    '克制 小乔 2026-01-01',
    '优势 小乔 全分段',
    '搭配 小乔 队友上单之外',
    '全局 中路',
    'bp 小乔 1350+',
    '克制 小乔 队友游走'
  ]) {
    assert.equal((await query(text)).ok, false)
  }
  assert.equal(requests.length, 0)
})
test('missing baseline, wrong hero, invalid counts and HTTP 404', async (t) => {
  const data = laneData()
  for (const changed of [{ baselineWinRate: null }, { heroId: 1 }, { position: 0 }, { baselineMatches: -1 }]) {
    const { query } = relationSetup(t, { ...data, ...changed })
    assert.equal((await query('克制 小乔')).ok, false)
  }
  const { reply } = setup(t, (url) =>
    url.pathname === '/api/allheroes' ? json(dir) : new Response(null, { status: 404 })
  )
  assert.match(await reply('克制 小乔'), /暂无对位/)
})
test('BP fields are percentages; keep zeroes and reject mismatched dates', async (t) => {
  const { reply } = setup(t, (url) =>
    json(
      url.pathname === '/api/allheroes'
        ? dir
        : {
            heroId: 106,
            queryEndDate: '2026-01-01',
            overallStats: {
              blueSideWinRate: 46.71,
              blueSideBanRate: 0,
              earlyPickWinRate: 45.96,
              latePickWinRate: 48.15
            },
            pickOrderStats: [{ slotLabel: '红方5楼', winRate: 49.75, pickRate: 15.96 }]
          }
    )
  )
  const text = await reply('bp 小乔 2026-01-01')
  assert.match(text, /蓝方.*46\.71%.*0\.00%/)
  assert.match(text, /红方5楼.*49\.75%.*15\.96%/)
  assert.match(await reply('BP 小乔 2026-01-02'), /格式/)
})
test('global summary converts seconds, honours empty days and explicit dates', async (t) => {
  const { reply, requests } = setup(t, (url) =>
    json(
      url.searchParams.get('date') === beijing(2)
        ? { blueTeamWinRate: 49.94, redTeamWinRate: 50.06, averageDurationInSeconds: 805 }
        : null
    )
  )
  assert.match(await reply('全局'), /49\.94%.*50\.06%[\s\S]*13 分 25 秒/)
  assert.match(await reply('全局 2020-01-01'), /暂无数据/)
  assert.equal(requests.length, 3)
})
test('slot-only equipment never presented as a full build', async (t) => {
  const { reply } = setup(t, (url) =>
    json(
      url.pathname === '/api/allheroes'
        ? dir
        : {
            topItemsBySlot: [{ slot: 1, topItems: [{ equipName: '抵抗之靴' }] }]
          }
    )
  )
  assert.match(await reply('出装 小乔'), /1号位 抵抗之靴[\s\S]*不能视为一整套/)
})
test('same snapshot across commands, tag filters, low picks and limits', async (t) => {
  const { reply, requests } = setup(t)
  const [a, b, c] = await Promise.all(['榜单 中路 胜率 前2', '胜率榜 上路', '禁用榜'].map(reply))
  assert.doesNotMatch(a, /沈梦溪/)
  assert.match(a, /元流.*\n2\. 小乔/)
  assert.match(b, /马超/)
  assert.match(c, /小乔.*0\.10%/)
  assert.match(await reply('胜率榜 含低出场'), /沈梦溪/)
  assert.equal(requests.length, 1)
})
test('check parameters before HTTP; never silently change filters', async (t) => {
  const { reply, requests } = setup(t)
  for (const input of [
    '帮助',
    '对位 小乔 沈梦溪 2026-01-01',
    '小乔 2026-02-29',
    '小乔 2099-01-01',
    '小乔 中路 1350+',
    '出装 小乔 全分段',
    '梯度 前21',
    '禁用榜 前0',
    '小乔 千强 全分段',
    '战力 小乔 未知区'
  ]) {
    assert.ok((await reply(input)).length)
  }
  assert.equal(requests.length, 0)
})
test('Beijing rollover, empty data fallback and explicit date', async (t) => {
  assert.equal(beijing(1, Date.parse('2026-01-01T16:01Z')), '2026-01-01')
  const { reply, requests } = setup(t, (url) => json(url.searchParams.get('date') === beijing(3) ? sample : []))
  assert.ok((await reply('小乔')).includes(beijing(3)))
  assert.equal(requests.length, 3)
  assert.match(await reply('小乔 2020-01-01'), /2020-01-01 暂无/)
  assert.equal(requests.length, 4)
})
test('tier scores and source flags', async (t) => {
  const { reply } = setup(t, (url) =>
    json({
      queryDate: url.searchParams.get('date'),
      tiers: [
        {
          heroName: '马超',
          role: '打野/对抗路(次分路)',
          tierInRole: 'T0',
          highBan: true,
          lowPick: true,
          finalNormalizedTierScore: 90
        }
      ]
    })
  )
  assert.match(await reply('梯度 对抗路'), /T0.*马超.*高禁用.*低出场[\s\S]*算法[\s\S]*\/tier/)
})
test('position code zero, independent role stats and build order', async (t) => {
  const { reply, requests } = setup(t, (url) =>
    json(
      {
        '/api/allheroes': dir,
        '/api/herostats/combined': { positions: { 0: { pickRate: 5, winRate: 0 } } },
        '/api/hero/equip': {
          topFullBuilds: [{ build: [{ equipName: '鞋' }, { equipName: '剑' }], summonerSkill: { skillName: '闪现' } }]
        }
      }[url.pathname]
    )
  )
  assert.match(await reply('马超 对抗路'), /胜率 0\.00%.*占比 5\.00%/)
  assert.match(await reply('出装 马超 对抗路'), /鞋 → 剑[\s\S]*闪现/)
  assert.equal(requests.at(-1).searchParams.get('position'), '0')
})
test('match uses total count, ratios, low sample note, no invented period', async (t) => {
  const { reply, requests } = setup(t, (url) =>
    json(
      url.pathname === '/api/allheroes'
        ? dir
        : {
            totalMatchesFound: 12,
            camp1WinRate: 0.4806,
            camp2WinRate: 0.5194,
            matchIds: [{}],
            heroComparisons: [{ team: 1, winRateDifference: -0.009 }]
          }
    )
  )
  assert.match(await reply('对位 小乔 沈梦溪'), /12 场[\s\S]*48\.06%.*-0\.90[\s\S]*51\.94%[\s\S]*不足 30/)
  assert.equal(requests.at(-1).searchParams.get('camp1Heroes'), '{"1":106}')
  assert.match(await reply('对位 马超 小乔'), /指定同一分路/)
  assert.equal(requests.length, 2)
})
test('invalid response and untrusted tags never become messages or cache', async (t) => {
  const { reply, requests } = setup(t, () => json([{ heroId: 1, heroName: '<img src="x"/>', winRate: 12 }]))
  assert.match(await reply('小乔'), /格式/)
  assert.doesNotMatch(await reply('胜率榜'), /<img/)
  assert.equal(requests.length, 2)
})
test('upstream backoff and stale cache identity', async (t) => {
  const now = Date.now()
  t.mock.method(Date, 'now', () => now)
  let ok = true
  const { reply, requests } = setup(t, () => (ok ? json(sample) : new Response(null, { status: 429 })))
  await reply('小乔 2025-01-01')
  ok = false
  Date.now.mock.mockImplementation(() => now + 3600_001)
  assert.match(await reply('小乔 2025-01-01'), /旧缓存/)
  assert.match(await reply('小乔 2025-01-02'), /限流/)
  assert.equal(requests.length, 2)
})
test('heavy endpoints share a two second interval without blocking normal queries', async (t) => {
  const stamps = []
  const { client, requests } = setup(t, () => {
    stamps.push(Date.now())
    return json({})
  })
  const get = (path) => client.get(path, {}, (x) => x)
  await get('hero/equip')
  const heavy = get('match/find')
  await new Promise((resolve) => setImmediate(resolve))
  await Promise.all([heavy, get('herostats')])
  assert.deepEqual(requests.map((r) => r.pathname), ['/api/hero/equip', '/api/herostats', '/api/match/find'])
  assert.ok(stamps[2] - stamps[0] >= 2000)
})
test('a blocked site never serves an expired empty day as evidence of no data', async (t) => {
  const now = Date.now()
  t.mock.method(Date, 'now', () => now)
  const { reply } = setup(t, () => Date.now() === now ? json([]) : new Response(null, { status: 503 }))
  assert.match(await reply('小乔 2025-01-01'), /暂无/)
  Date.now.mock.mockImplementation(() => now + 60001)
  assert.match(await reply('小乔 2025-01-01'), /限流或维护/)
})
test('unloading during the shared cooldown cancels queued requests', async (t) => {
  const { client, requests } = setup(t)
  await client.get('hero/equip', {}, (v) => v)
  const pending = assert.rejects(client.get('match/find', {}, (v) => v), { name: 'AbortError' })
  await new Promise((resolve) => setImmediate(resolve))
  await client.close()
  await pending
  assert.equal(requests.length, 1)
})
test('one cancelled caller cannot interrupt a shared fetch', async (t) => {
  const gate = Promise.withResolvers()
  const { query, requests } = setup(t, async () => {
    await gate.promise
    return json(sample)
  })
  const controller = new AbortController()
  const a = query('小乔', controller.signal)
  const b = query('小乔')
  controller.abort()
  await assert.rejects(a, { name: 'AbortError' })
  gate.resolve()
  assert.equal((await b).ok, true)
  assert.equal(requests.length, 1)
})

const history = [
  { ...sample[2], winRate: 48, pickRate: 2.49 },
  { ...sample[0], heroName: '旧称', winRate: 46.2, pickRate: 14, banRate: 0 },
  { ...sample[1], winRate: 41, pickRate: 8 },
  { ...sample[4], winRate: 48, pickRate: 4, banRate: 1 }
]

test('changes compare by stable IDs and share both snapshots across charts and hero lookups', async (t) => {
  const { query, reply, requests } = setup(t, (url) =>
    json(url.searchParams.get('date') === '2025-12-25' ? history : sample)
  )
  const [hero, up, down] = await Promise.all([
    query('变化 xq 2026-01-01'),
    reply('涨幅榜 中路 2025-12-25 2026-01-01'),
    reply('跌幅榜 出场率 前1 2026-01-01')
  ])
  assert.equal(hero.statistics.startDate, '2025-12-25')
  assert.equal(hero.statistics.endDate, '2026-01-01')
  assert.equal(hero.statistics.entries[0].deltaPoints, 1.1)
  assert.match(render(hero), /禁用率.*0\.00% → 0\.10%.*\+0\.10 个百分点/)
  assert.match(up, /1\. 元流之子.*\+2\.00.*\n2\. 小乔.*\+1\.10/)
  assert.doesNotMatch(up, /沈梦溪|马超|坦克/)
  assert.match(down, /1\. 小乔.*-1\.99/)
  assert.doesNotMatch(down, /\n2\./)
  assert.match(await reply('涨幅榜 含低出场 2026-01-01'), /1\. 沈梦溪.*\n2\. 马超/)
  assert.match(await reply('涨幅榜 打野 2026-01-01'), /暂无符合/)
  assert.match(await reply('变化 元流之子(法师) 2026-01-01'), /1\.00% → 暂无（差值暂无）/)
  assert.match(await reply('变化 元流之子(坦克) 2026-01-01'), /没有元流之子/)
  await reply('小乔 2026-01-01')
  assert.deepEqual(requests.map((r) => r.searchParams.get('date')), ['2026-01-01', '2025-12-25'])
})
test('comparison dates follow the actual last available day and never shift explicit dates', async (t) => {
  t.mock.method(Date, 'now', () => Date.parse('2026-03-01T16:05:00Z'))
  const { reply, requests } = setup(t, (url) => {
    assert.equal(url.searchParams.get('gameMode'), '3')
    return json(url.searchParams.get('date') === '2026-02-28' ? sample : [])
  })
  assert.match(await reply('变化 小乔 1350+'), /2026-02-21 暂无/)
  assert.match(await reply('变化 小乔 昨天 1350+'), /2026-03-01 暂无/)
  assert.match(await reply('变化 小乔 2026-02-01 前天 1350+'), /2026-02-01 暂无/)
  assert.deepEqual(requests.map((r) => r.searchParams.get('date')), ['2026-03-01', '2026-02-28', '2026-02-21', '2026-02-01'])
})
test('stale history flags identify the correct date and respect the global cooldown', async (t) => {
  const now = Date.now()
  t.mock.method(Date, 'now', () => now)
  const { query, reply, requests } = setup(t, (url) => {
    if (Date.now() !== now) return new Response(null, { status: 429 })
    return json(url.searchParams.get('date') === '2025-12-25' ? history : sample)
  })
  await query('变化 小乔 2026-01-01')
  Date.now.mock.mockImplementation(() => now + 3600_001)
  const text = await reply('变化 小乔 2026-01-01')
  assert.match(text, /2025-12-25 .*旧缓存/)
  assert.match(text, /2026-01-01 .*旧缓存/)
  assert.match(text, /\+1\.10 个百分点/)
  assert.equal(requests.length, 3)
})
test('reject contradictory history filters before fetching', async (t) => {
  const { query, requests } = setup(t)
  for (const text of [
    '变化 小乔 昨天 前天',
    '涨幅榜 昨天 昨天',
    '跌幅榜 2020-01-01 前天 昨天',
    '变化 小乔 中路',
    '变化 小乔 前2',
    '对位 小乔 小乔 昨天',
    '胜率榜 前天 昨天',
    '涨幅榜 胜率 禁用率'
  ]) {
    assert.equal((await query(text)).ok, false, text)
  }
  assert.equal(requests.length, 0)
})
test('queue cap, unload aborts pending and active work', async (t) => {
  const { client, requests } = setup(
    t,
    (_, init) =>
      new Promise((_, reject) => {
        init.signal.addEventListener('abort', () => reject(init.signal.reason), { once: true })
      })
  )
  const promises = Array.from({ length: 10 }, (_, id) => client.get('herostats', { id }, (v) => v))
  const done = Promise.allSettled(promises)
  await assert.rejects(
    client.get('herostats', { id: 10 }, (v) => v),
    /排队/
  )
  await client.close()
  assert.ok((await done).every((r) => r.status === 'rejected' && r.reason.name === 'AbortError'))
  assert.equal(requests.length, 1)
})
