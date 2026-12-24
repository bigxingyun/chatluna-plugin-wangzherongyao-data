import assert from 'node:assert/strict'
import test from 'node:test'
import { apply } from '../lib/index.js'

test('only Web uses storage references, OneBot gets PNG bytes even when storage is available', async (t) => {
  const files = []
  const commands = []
  const host = {
    effect(setup) { t.after(setup()) },
    get(name) {
      if (name !== 'chatluna_storage') return undefined
      return {
        async createTempFile(buffer, filename, options) {
          files.push({ buffer, filename, options })
          return { id: 'stored-image-1' }
        }
      }
    },
    inject(keys, callback) {
      if (keys.includes('koishi')) callback(host)
    },
    command() {
      return { action(handler) { commands.push(handler) } }
    },
    tools: { define() {} }
  }
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (url) => {
    const path = new URL(url).pathname
    if (path === '/api/allheroes') return Response.json([{ id: 106, name: '小乔', roles: '中路' }])
    if (path === '/api/hero/lane-matchups') {
      return Response.json({
        heroId: 106,
        position: 1,
        baselineWinRate: 0.4801,
        baselineMatches: 89184,
        lanes: [{ position: 1, heroes: [{ heroName: '大乔', winRate: 0.4416, totalMatches: 4676 }] }],
        synergyLanes: []
      })
    }
    if (path === '/api/herostats') {
      return Response.json([{ heroId: 106, heroName: '小乔', roles: '中路', winRate: 47.3, pickRate: 12.01, banRate: 2.39 }])
    }
    throw new Error(`unexpected path ${path}`)
  }
  try {
    apply(host, {
      replyMode: 'text',
      loadIcons: false,
      defaultMode: '巅峰千强',
      limit: 5,
      minMatches: 100,
      aliases: {},
      aiTool: false
    })
    const result = await commands[0]({ session: { platform: 'web' } }, '小乔 图片')
    const qq = await commands[0]({ session: { platform: 'onebot' } }, '小乔 图片')
    assert.match(qq, /^<img src="data:image\/png;base64,iVBORw0KGgo/)
    assert.match(result, /^<img src="storage:\/\/stored-image-1"\/>$/)
    assert.equal(files.length, 1)
    assert.equal(files[0].filename, 'wangzherongyao.png')
    assert.equal(files[0].options.mimeType, 'image/png')
    assert.ok(files[0].buffer.length > 1000)
  } finally {
    globalThis.fetch = originalFetch
  }
})
