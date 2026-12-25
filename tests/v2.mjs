import assert from 'node:assert/strict'
import { createRequire, registerHooks } from 'node:module'
import { mkdtempSync, rmSync, existsSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve, join } from 'node:path'
import { pathToFileURL } from 'node:url'

const host = resolve(process.env.CHATLUNA_V2_DIR ?? '../v2-mirror-cordis4')
const req = createRequire(join(host, 'package.json'))
const load = (id) => import(pathToFileURL(req.resolve(id)))
const plugin = process.env.WZRY_ENTRY
  ? pathToFileURL(resolve(process.env.WZRY_ENTRY)).href
  : new URL('../lib/index.js', import.meta.url).href

// Type-only builds of the development host have no JS entry. Bundle the real service in memory.
async function loadTools() {
  if (existsSync(join(host, 'packages/tool/core/lib/index.js'))) return load('@chatluna/tool')
  const entry = join(host, 'packages/tool/core/src/index.ts')
  const { outputFiles } = await req('esbuild').build({
    absWorkingDir: host,
    entryPoints: [entry],
    write: false,
    platform: 'node',
    format: 'esm',
    packages: 'external',
    bundle: true,
    loader: { '.yml': 'text' },
    plugins: [
      {
        name: 'v2-workspaces',
        setup(build) {
          build.onResolve({ filter: /^@chatluna\// }, ({ path }) => {
            const [scope, name, ...sub] = path.split('/')
            const dir = join(host, 'node_modules', scope, name)
            if (!existsSync(dir)) return
            const file = join(realpathSync(dir), 'src', sub.join('/') || 'index')
            for (const suffix of ['.ts', '/index.ts']) if (existsSync(file + suffix)) return { path: file + suffix }
          })
        }
      }
    ]
  })
  const url = pathToFileURL(entry + '.test.mjs').href
  const hooks = registerHooks({
    resolve(spec, ctx, next) {
      return spec === url ? { url, shortCircuit: true } : next(spec, ctx)
    },
    load(spec, ctx, next) {
      return spec === url ? { format: 'module', source: outputFiles[0].text, shortCircuit: true } : next(spec, ctx)
    }
  })
  try {
    return await import(url)
  } finally {
    hooks.deregister()
  }
}

const { Context } = await load('cordis')
const { Session } = await load('@satorijs/core')
const { OneBotMessageEncoder } = await load('koishi-plugin-adapter-onebot')
const { default: Tools } = await loadTools()
const ctx = new Context()
const dir = mkdtempSync(join(tmpdir(), 'wzry-v2-'))
const cwd = process.cwd()
ctx.baseUrl = pathToFileURL(dir).href + '/'
process.chdir(dir)
const sent = []
const bot = {
  ctx,
  platform: 'onebot',
  selfId: '10000',
  async sendMessage(channel, elements) {
    if (elements[0]?.type === 'img') {
      assert.equal(elements.length, 1)
      assert.match(elements[0].attrs.src, /^data:image\/png;base64,iVBORw0KGgo/)
      const encoder = Object.create(OneBotMessageEncoder.prototype)
      encoder.children = []
      encoder.stack = [{ type: 'message', author: {}, children: [] }]
      await encoder.visit(elements[0])
      assert.equal(encoder.children.length, 1)
      assert.equal(encoder.children[0].type, 'image')
      assert.equal(encoder.children[0].data.file, 'base64://' + elements[0].attrs.src.split(',')[1])
      sent.push([channel, '[PNG]'])
      return ['m1']
    }
    sent.push([channel, elements.map((e) => e.attrs.content ?? e.toString()).join('')])
    return ['m1']
  }
}
async function dispatch(direct, query = '小乔', expected = /小乔.*巅峰千强[\s\S]*47\.30%/) {
  const id = direct ? 'private' : 'group'
  const session = new Session(bot, {
    type: 'message',
    selfId: bot.selfId,
    platform: bot.platform,
    user: { id: 'user' },
    channel: { id, type: direct ? 1 : 0 },
    ...(!direct && { guild: { id } }),
    message: { id: 'msg-' + sent.length }
  })
  session.content = '/王者 ' + query
  const previous = sent.length
  await new Promise((done, fail) => {
    const timer = setTimeout(() => fail(Error('message timeout')), 5000)
    const off = ctx.on('middleware', (current) => {
      if (current.id !== session.id) return
      clearTimeout(timer)
      off()
      done()
    })
    ctx.emit('message', session)
  })
  assert.equal(sent.length, previous + 1)
  assert.equal(sent.at(-1)[0], id)
  assert.match(sent.at(-1)[1], expected)
}
const original = globalThis.fetch
let calls = 0
try {
  globalThis.fetch = async (url) => {
    if (url.pathname === '/api/allheroes') return Response.json([{ id: 106, name: '小乔', roles: '中路' }])
    if (url.pathname === '/api/hero/lane-matchups') {
      return Response.json({
        heroId: 106,
        position: 1,
        baselineWinRate: 0.4801,
        baselineMatches: 89184,
        lanes: [{ position: 1, heroes: [{ heroName: '大乔', winRate: 0.4416, totalMatches: 4676 }] }],
        synergyLanes: []
      })
    }
    assert.equal(url.pathname, '/api/herostats')
    calls++
    return Response.json([
      { heroId: 106, heroName: '小乔', roles: '中路', winRate: 47.3, pickRate: 12.01, banRate: 2.39 }
    ])
  }
  await ctx.plugin((await load('@cordisjs/plugin-logger')).default)
  await ctx.plugin((await load('@cordisjs/plugin-loader')).default, { baseUrl: ctx.baseUrl })
  await ctx.plugin((await load('@cordisjs/plugin-database')).default)
  await ctx.plugin((await load('koishi')).default, { prefix: ['/'] })
  ctx.provide('chatluna_storage', { async createTempFile() { return { id: 'web-only' } } })
  const commands = () => ctx.$commander._commandList.map((c) => c.name).sort()
  const baseline = commands()
  const name = 'wangzherongyao_data'
  for (let round = 0; round < 4; round++) {
    if (round === 1) await ctx.plugin(Tools)
    await ctx.loader.root.create({
      id: 'wzry',
      name: plugin,
      config: round === 3 ? { aiTool: false, replyMode: 'image', loadIcons: false } : {}
    })
    await ctx.loader.await()
    await ctx.loader.resolve('wzry').fiber.await()
    assert.ok(commands().includes('王者'))
    const png = process.env.WZRY_TEXT_ONLY ? /小乔.*巅峰千强/ : /^\[PNG\]$/
    if (round === 3) {
      await dispatch(true, '小乔', png)
      await dispatch(false, '趋势 小乔', png)
      await dispatch(false, '小乔 文字')
      await dispatch(false, '小乔 2099-01-01', /非未来日期/)
      await dispatch(false, '帮助', /图片.*文字/)
    } else {
      await dispatch(true, '小乔 图片', png)
      await dispatch(false)
    }
    if (round === 1 || round === 2) {
      const tool = ctx.tools.list().find((t) => t.name === name)
      assert.equal(tool?.traits.effect, 'read')
      const result = await ctx.tools.execute({ name, args: { query: '小乔' } })
      assert.equal(result.ok, true, JSON.stringify(result))
      assert.equal('card' in result.value, false)
      assert.ok(sent.at(-1)[1].includes(result.value.rows[0]))
      await dispatch(true, '变化 小乔', /数据变化.*→[\s\S]*0\.00 个百分点/)
      const changes = await ctx.tools.execute({ name, args: { query: '变化 小乔 图片' } })
      assert.equal(changes.value.statistics.entries[0].deltaPoints, 0)
      assert.ok(sent.at(-1)[1].includes(changes.value.rows[0]))
      assert.equal('card' in changes.value, false)
      await dispatch(false, '小乔近7天胜率趋势', /近7天胜率趋势.*→[\s\S]*47\.30%/)
      const trend = await ctx.tools.execute({ name, args: { query: '趋势 小乔 胜率 图片' } })
      assert.deepEqual(trend.value.statistics.series[0].values, Array(7).fill(47.3))
      assert.ok(sent.at(-1)[1].includes(trend.value.rows[1]))
      assert.equal('card' in trend.value, false)
      await dispatch(false, '克制 小乔 前3', /大乔.*44\.16%.*4676/)
      const counters = await ctx.tools.execute({ name, args: { query: '克制 小乔 前3' } })
      assert.equal(counters.value.statistics.entries[0].deltaPoints, -3.85)
      assert.ok(sent.at(-1)[1].includes(counters.value.rows[1]))
      const off = ctx.on('chatluna/tool-authorize', () => ({ ok: false, reason: 'access denied' }))
      const denied = await ctx.tools.execute({ name, args: { query: '小乔 全分段' } })
      assert.equal(denied.error?.message, 'access denied')
      off()
    } else if (round === 3) assert.ok(!ctx.tools.list().some((t) => t.name === name))
    assert.equal(calls, [1, 9, 17, 24][round])
    await ctx.loader.root.remove('wzry')
    await ctx.loader.await()
    assert.deepEqual(commands(), baseline)
    if (round) assert.ok(!ctx.tools.list().some((t) => t.name === name))
    console.log('Round', round + 1, 'passed')
  }
} finally {
  globalThis.fetch = original
  await ctx.fiber.dispose()
  process.chdir(cwd)
  rmSync(dir, { recursive: true, force: true })
}
