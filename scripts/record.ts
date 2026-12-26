// Plays both samples with the real AI and saves the answers as the recorded run.
import { writeFileSync } from 'node:fs'
import { handle } from '../api/agent.ts'
import type { Brain } from '../src/engine/agent.ts'
import { playSample } from '../src/engine/play.ts'
import { ASHA, MEENA, type Sample } from '../src/samples.ts'

const calls: Record<string, unknown> = {}; let model = ''
async function call(body: object) {
  const res = await handle(new Request('http://x', { method: 'POST', body: JSON.stringify(body) })), data = await res.json()
  if (!res.ok) throw new Error(JSON.stringify(data))
  model = data.usage.model; calls[JSON.stringify(body)] = data
  return data
}
const brain: Brain = { read: (text, amounts) => call({ op: 'read', text, amounts }), step: (state, options) => call({ op: 'step', state, options }) }
async function play(s: Sample) {
  const c = await playSample(s, brain)
  console.log(s.name, c.plan?.total, c.checks?.map((x) => x.ok), c.log.filter((l) => l.who === 'AI').map((l) => `${l.text} ${Math.round((l.sure ?? 0) * 100)}%`))
  return c
}
const [asha, meena] = [await play(ASHA), await play(MEENA)]
if (asha.plan?.total !== 18_200 || String(asha.checks?.map((x) => x.ok)) !== 'true,true,false' || meena.plan?.total !== 4_000) { console.error('Not saved: a sample ended with the wrong result.'); process.exit(1) }
writeFileSync('src/recorded.json', JSON.stringify({ recordedOn: new Date().toISOString(), model, calls }, null, 1))
console.log('Saved', Object.keys(calls).length, 'answers from', model)
