import type { Brain } from './engine/agent.ts'

type Recording = { recordedOn: string; model: string; calls: Record<string, unknown> }
const files = import.meta.glob<{ default: Recording }>('./recorded.json', { eager: true })
export const recording: Recording | undefined = Object.values(files)[0]?.default

export class AiUnavailable extends Error {}
const keyOf = (body: unknown) => JSON.stringify(body)

/** Real calls to the AI. Every answer is kept in memory, so a real run can be saved as the recorded one. */
export const captured: Record<string, unknown> = {}
async function call(body: object) {
  let res: Response
  try { res = await fetch('/api/agent', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }) } catch { throw new AiUnavailable('offline') }
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new AiUnavailable(data.error ?? 'busy')
  captured[keyOf(body)] = data
  return data
}
export const live: Brain = {
  read: (text, amounts) => call({ op: 'read', text: text.slice(0, 1_500), amounts }),
  step: (state, options) => call({ op: 'step', state, options }),
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
async function replay(body: object, ms: number) {
  const saved = recording?.calls[keyOf(body)]
  if (!saved) throw new AiUnavailable('not_recorded')
  await wait(ms)
  return saved as never
}
export const recorded: Brain = {
  read: (text, amounts) => replay({ op: 'read', text, amounts }, 700),
  step: (state, options) => replay({ op: 'step', state, options }, 350),
}
