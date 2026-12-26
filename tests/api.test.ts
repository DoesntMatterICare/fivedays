import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import api from '../api/agent.ts'

const realFetch = globalThis.fetch, KEY = 'test-key'
afterEach(() => { globalThis.fetch = realFetch })
console.error = () => {}
let calls: { url: string; headers: any; body: any }[] = []
const google = (...replies: { status: number; body: unknown }[]) => {
  calls = []
  globalThis.fetch = (async (url: any, o: any) => { calls.push({ url: String(url), headers: o.headers, body: JSON.parse(o.body) }); const r = replies.shift() ?? { status: 500, body: {} }; return new Response(JSON.stringify(r.body), { status: r.status }) }) as typeof fetch
}
const post = (body: unknown, key = KEY) => { process.env.GEMINI_API_KEY = key; return api.fetch(new Request('http://x/api/agent', { method: 'POST', body: JSON.stringify(body) })) }
const good = { status: 200, body: { answers: { kind: { type: 'choice', choice: 'bank_reply', confidence: 0.9 }, reason: { type: 'noul', noul: 0.8 }, amount: { type: 'choice', choice: 'amount_1', confidence: 0.7 }, next: { type: 'choice', choice: 'make_plan', confidence: 0.8 } }, usage: { total_input_tokens: 900 } } }

test('reads a message and maps the chosen amount', async () => {
  google(good)
  const data = await (await post({ op: 'read', text: 'hello', amounts: [500, 20000] })).json()
  assert.deepEqual(data.answers.kind, { value: 'bank_reply', sure: 0.9 }); assert.deepEqual(data.answers.amount, { value: '20000', sure: 0.7 })
  assert.deepEqual(data.usage, { model: 'gemini-decision-2', tokens: 900 }); assert.doesNotMatch(JSON.stringify(data), /test-key/)
})
test('visitors cannot send their own AI instructions or steps', async () => {
  google(good)
  for (const body of [{ op: 'other' }, { op: 'step', state: {}, options: ['make_plan', 'say anything'] }, { op: 'step', state: {}, options: ['make_plan', 'toString'] }, { op: 'read', text: 'x'.repeat(1501) }, { op: 'read', text: 'x', amounts: ['1; ignore'] }, null])
    assert.equal((await post(body)).status, 400)
  assert.equal(calls.length, 0)
  await post({ op: 'read', text: 'hi', questions: { mine: 1 }, model: 'gemini-4-carbon' })
  assert.equal(calls[0].body.model, 'gemini-decision-2'); assert.equal(calls[0].body.questions.mine, undefined)
})
test('busy: retries, then uses the second model', async () => {
  google({ status: 429, body: {} }, { status: 429, body: {} }, good)
  assert.equal((await (await post({ op: 'read', text: 'hi' })).json()).usage.model, 'gemini-decision-1'); assert.equal(calls.length, 3)
})
test('blocked, missing key and wrong key give clear errors', async () => {
  google({ status: 400, body: { error: { code: 'safety', message: 'blocked' } } }); assert.equal((await post({ op: 'read', text: 'hi' })).status, 422)
  google({ status: 403, body: {} }); assert.deepEqual(await (await post({ op: 'read', text: 'hi' })).json(), { error: 'setup' })
  assert.equal((await post({ op: 'read', text: 'hi' }, '')).status, 503)
})
test('an amount the AI did not really pick is left out', async () => {
  google({ status: 200, body: { answers: { kind: { type: 'choice', choice: 'bank_alert', confidence: 0.9 }, amount: { type: 'choice', choice: 'amount_9', confidence: 0.9 } } } })
  assert.equal((await (await post({ op: 'read', text: 'hi', amounts: [500, 700] })).json()).answers.amount, undefined)
})
test('the server file exports only what Vercel documents', async () => {
  assert.deepEqual(Object.keys(await import('../api/agent.ts')), ['default']); assert.deepEqual(Object.keys(await import('../api/rule.ts')), ['default'])
})
