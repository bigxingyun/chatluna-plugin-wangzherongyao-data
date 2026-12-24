import assert from 'node:assert/strict'
import test from 'node:test'
import { deliverCard } from '../lib/delivery.js'

test('image delivery falls back once on an explicit OneBot rejection', async () => {
  const calls = []
  const chat = {
    async send(route, content) {
      calls.push(content)
      if (calls.length === 1) {
        const cause = new AggregateError([Object.assign(new Error('retcode'), { code: 1200, url: 'send_group_msg' })])
        throw Object.assign(new Error('delivery failed', { cause }), { name: 'ChatDeliveryError', cause })
      }
      return { messageIds: ['text-1'] }
    }
  }
  const warnings = []
  await deliverCard(chat, { platform: 'onebot', route: 'group:1' }, '<img src="data:image/png;base64,AAAA"/>', '文字回复', warnings.push.bind(warnings), new AbortController().signal)
  assert.deepEqual(calls, ['<img src="data:image/png;base64,AAAA"/>', '文字回复'])
  assert.deepEqual(warnings, ['王者图片投递失败，尝试回复文字。'])
})

test('an unknown delivery result is never sent again', async () => {
  const calls = []
  const warnings = []
  await deliverCard(
    { async send(route, content) { calls.push(content); return { messageIds: [], mediaReports: [{ status: 'sent' }] } } },
    { platform: 'onebot', route: 'group:1' },
    '<img/>',
    '文字回复',
    warnings.push.bind(warnings),
    new AbortController().signal
  )
  assert.deepEqual(calls, ['<img/>'])
  assert.deepEqual(warnings, ['王者图片未收到发送回执，未重发。'])
})
