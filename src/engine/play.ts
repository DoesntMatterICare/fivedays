// Plays a sample from start to end. Used to record the real run and to test the recording.
import { answer, newCase, receive, type Brain, type Case } from './agent.ts'
import type { Sample } from '../samples.ts'

export async function playSample(s: Sample, brain: Brain): Promise<Case> {
  let c = newCase(s.start)
  for (const [i, m] of s.messages.entries()) {
    c = await receive({ ...c, facts: { ...c.facts, today: m.today } }, m.text, brain, undefined, m.from === 'bank')
    while (c.question && !(c.question.id === 'cause' && s.messages[i + 1]?.answers === 'cause')) c = await answer(c, s.replies[c.question.id], brain)
  }
  return c
}
