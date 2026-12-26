import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import type { Brain } from '../src/engine/agent.ts'
import { playSample } from '../src/engine/play.ts'
import { ASHA, MEENA } from '../src/samples.ts'

const { calls } = JSON.parse(readFileSync(new URL('../src/recorded.json', import.meta.url), 'utf8'))
const get = (body: object) => { const hit = calls[JSON.stringify(body)]; assert.ok(hit, `Not in the recording. Run "npm run record". ${JSON.stringify(body).slice(0, 160)}`); return structuredClone(hit) }
// A step missing from the recording would be hidden by the agent's safe fallback, so misses are collected.
const brain = (missed: string[]): Brain => ({
  read: async (text, amounts) => get({ op: 'read', text, amounts }),
  step: async (state, options) => { const body = { op: 'step', state, options }; if (!calls[JSON.stringify(body)]) missed.push(JSON.stringify(body)); return get(body) },
})
test('the recorded run still plays: Asha', async () => {
  const missed: string[] = [], c = await playSample(ASHA, brain(missed))
  assert.deepEqual(missed, []); assert.equal(c.plan?.total, 18_200); assert.deepEqual(c.checks?.map((x) => x.ok), [true, true, false]); assert.equal(c.letters[0].id, 'reply')
})
test('the recorded run still plays: Meena', async () => {
  const missed: string[] = [], c = await playSample(MEENA, brain(missed))
  assert.deepEqual(missed, []); assert.equal(c.plan?.total, 4_000)
})
