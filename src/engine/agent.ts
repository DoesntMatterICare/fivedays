// The agent: read a message, look at the case, pick a step, do it, look again.
import type { ReadAnswers, Step, Usage } from '../../api/agent.ts'
import { findAmounts, findComplaintNumber, findDates, findReference, hidePersonalDetails } from './extract.ts'
import { heldSteps, letterFor, type Letter } from './letters.ts'
import { addDays, checkReply, isReady, makePlan, NEW_RULES_START, reportTiming, type Cause, type Facts, type Plan, type ReplyCheck } from './rules.ts'

export type Brain = {
  read(text: string, amounts: number[]): Promise<{ answers: ReadAnswers; usage?: Usage }>
  step(state: Record<string, unknown>, options: Step[]): Promise<{ answers: { value: string; sure: number }; usage?: Usage }>
}
export type Question = { id: 'kind' | 'cause' | 'confirm_cause' | 'reported' | 'reported_when' | 'amount' | 'date'; text: string; why?: string; options?: { id: string; label: string }[]; input?: 'date' | 'amount' }
export type LogEntry = { who: 'AI' | 'Code' | 'You'; text: string; sure?: number }
export type Reply = { outcome: 'rejected' | 'needs_more' | 'paid'; reason: boolean | null; compensation: boolean | null; checked: boolean }
export type Case = {
  facts: Facts; reference?: string; complaintNumber?: string
  suggestedCause?: Cause; pendingText?: string
  plan?: Plan; planKey?: string; before?: number
  reply?: Reply; checks?: ReplyCheck[]
  heldReady?: number; letters: Letter[]; letterKey?: string
  question?: Question; testDate?: boolean; lastKind?: string; warning?: string; note?: string; closed?: boolean
  log: LogEntry[]
}
export const newCase = (today: string): Case => ({ facts: { today }, letters: [], log: [] })

export const SURE = 0.6
const TEST_DATE = '2027-01-02'
const yesNo = (p: number): boolean | null => (p >= 0.7 ? true : p <= 0.3 ? false : null)
const CAUSES: { id: Cause; label: string; short: string; confirm: string }[] = [
  { id: 'customer_negligence', label: 'I shared an OTP, PIN or card details, or let someone in', short: 'you were tricked into sharing a code or details', confirm: 'It sounds like you were tricked into sharing a code or your details. Is that right?' },
  { id: 'willing_payment', label: 'I paid them myself, like a shop or seller', short: 'you paid someone who turned out to be fake', confirm: 'It sounds like you sent this payment yourself, and they turned out to be fake. Is that right?' },
  { id: 'third_party', label: 'My SIM or details were stolen. I shared nothing', short: 'your details were stolen', confirm: 'It sounds like your details were stolen and you shared nothing. Is that right?' },
  { id: 'bank_fault', label: "It was the bank's mistake", short: "the bank's mistake", confirm: "It sounds like this was the bank's mistake. Is that right?" },
]
export const KINDS = [
  { id: 'bank_alert', label: 'A bank SMS about money leaving' }, { id: 'story', label: 'What happened, in my words' },
  { id: 'hold_notice', label: 'A message that money is on hold' }, { id: 'bank_reply', label: "The bank's reply to my complaint" },
]
const kindName: Record<string, string> = { bank_alert: 'a bank alert', story: 'your own account of what happened', hold_notice: 'a notice that money is on hold', bank_reply: "the bank's reply", scam_offer: 'a possible second scam', other: 'something unclear' }
const planKey = (f: Facts, reply?: Reply) => JSON.stringify([f, reply?.outcome])
export const add = (c: Case, who: LogEntry['who'], text: string, sure?: number): Case => ({ ...c, log: [...c.log, { who, text, sure }] })

/** What the agent is allowed to do now. Code sets the limits and the AI picks from what is left. First = safe default. */
export function allowedSteps(c: Case): Step[] {
  if (c.closed || c.question || c.warning) return []
  const f = c.facts, out: Step[] = []
  const planStale = isReady(f) && c.planKey !== planKey(f, c.reply)
  if (f.held && c.heldReady !== f.held) out.push('open_held_route')
  if (c.reply && !c.reply.checked && f.fraudDate && f.cause && f.bankReportedOn !== undefined) out.push('check_reply')
  if (!f.lost) out.push('ask_amount')
  if (f.lost && !f.fraudDate) out.push('ask_date')
  if (f.lost && !f.cause) out.push('ask_cause')
  if (f.lost && f.fraudDate && (f.bankReportedOn === undefined || f.portalReportedOn === undefined)) out.push('ask_reported')
  if (planStale) out.push('make_plan')
  if (c.plan && !planStale && c.letterKey !== c.planKey && !out.includes('check_reply')) out.push('write_letter')
  return out
}

const summary = (c: Case) => ({
  amount_known: Boolean(c.facts.lost), date_known: Boolean(c.facts.fraudDate), cause: c.facts.cause ?? 'unknown', cause_confirmed: Boolean(c.facts.cause),
  reports_known: c.facts.bankReportedOn !== undefined, money_on_hold: Boolean(c.facts.held), held_request_ready: Boolean(c.facts.held && c.heldReady === c.facts.held),
  bank_reply: c.reply?.outcome ?? 'none', bank_reply_checked: Boolean(c.reply?.checked), plan_up_to_date: Boolean(c.plan && c.planKey === planKey(c.facts, c.reply)),
})

function doStep(c: Case, step: Step): Case {
  const f = c.facts
  switch (step) {
    case 'ask_amount': return { ...c, question: { id: 'amount', text: 'How much money was taken?', input: 'amount' } }
    case 'ask_date': return { ...c, question: { id: 'date', text: 'What date was the money taken?', why: 'RBI’s new rules cover fraud from 1 January 2027.', input: 'date', options: [{ id: 'test', label: 'Just testing? Use 2 January 2027' }] } }
    case 'ask_cause': {
      const guess = CAUSES.find((x) => x.id === c.suggestedCause)
      return { ...c, question: guess
        ? { id: 'confirm_cause', text: guess.confirm, why: 'This decides which money you can claim. Please answer honestly.', options: [{ id: 'yes', label: "Yes, that's right" }, { id: 'no', label: 'No, something else' }] }
        : { id: 'cause', text: 'How did this happen?', why: 'This decides which money you can claim. Please answer honestly.', options: CAUSES.map(({ id, label }) => ({ id, label })) } }
    }
    case 'ask_reported': if (c.reply) return { ...c, question: { id: 'reported', text: 'Did you report it to 1930 as well?', why: 'Calling 1930 or using cybercrime.gov.in both count.', options: [{ id: 'both', label: 'Yes' }, { id: 'bank', label: 'No, only the bank' }] } }
      return { ...c, question: { id: 'reported', text: 'Who have you told so far?', why: 'Both reports matter, and there is a 5-day limit.', options: [{ id: 'both', label: 'My bank and 1930' }, { id: 'bank', label: 'Only my bank' }, { id: 'portal', label: 'Only 1930' }, { id: 'none', label: 'Nobody yet' }] } }
    case 'open_held_route': return add({ ...c, heldReady: f.held, letters: [...c.letters.filter((l) => l.id !== 'held'), heldSteps(f, c.complaintNumber)] }, 'Code', 'Opened a second route: the money on hold.')
    case 'check_reply': {
      const checks = checkReply(f, c.reply!)
      return add({ ...c, checks, reply: { ...c.reply!, checked: true } }, 'Code', checks.length ? `Checked the bank's reply against RBI's rules: ${checks.filter((x) => x.ok).length} of ${checks.length} found.` : "RBI's 2027 reply rules don't cover this date, so there was nothing to check.")
    }
    case 'make_plan': {
      const plan = makePlan(f)
      return add({ ...c, plan, before: c.reply?.outcome === 'rejected' ? 0 : c.plan?.total, planKey: planKey(f, c.reply) }, 'Code', `Checked 3 money routes. ${plan.total ? `Up to ₹${plan.total.toLocaleString('en-IN')} may be possible.` : 'No amount can be shown yet.'}`)
    }
    case 'write_letter': {
      const letter = letterFor(c)
      return add({ ...c, letterKey: c.planKey, letters: [letter, ...c.letters.filter((l) => l.id === 'held')] }, 'Code', `Wrote: ${letter.title}.`)
    }
  }
}

const stepName: Record<Step, string> = { ask_amount: 'ask how much was lost', ask_date: 'ask for the date', ask_cause: 'ask how it happened', ask_reported: 'ask who has been told', open_held_route: 'open the held-money route', check_reply: "check the bank's reply", make_plan: 'work out the money routes', write_letter: 'write the next letter' }

/** The loop. It stops when it needs the user, or when there is nothing left to do. */
export async function run(c: Case, brain: Brain, show: (c: Case) => void = () => {}): Promise<Case> {
  for (let i = 0; i < 8; i++) {
    const options = allowedSteps(c)
    if (!options.length) break
    let step = options[0]
    if (options.length > 1) {
      try {
        const { answers } = await brain.step(summary(c), options)
        if (options.includes(answers.value as Step) && answers.sure >= 0.5) { step = answers.value as Step; c = add(c, 'AI', `Next step: ${step === 'ask_cause' && c.suggestedCause ? 'confirm how it happened' : stepName[step]}.`, answers.sure) }
        else c = add(c, 'AI', `Not sure what to do next, so I took the safe step: ${stepName[step]}.`, answers.sure)
      } catch { c = add(c, 'Code', `The AI is busy, so I took the safe step: ${stepName[step]}.`) }
    }
    c = doStep(c, step)
    show(c)
  }
  return c
}

/** Take in a new message. Throws only if the AI cannot be reached, so the screen can offer buttons instead. */
export async function receive(c: Case, raw: string, brain: Brain, show: (c: Case) => void = () => {}, fromBank = false): Promise<Case> {
  const { text, hidden } = hidePersonalDetails(raw)
  const amounts = findAmounts(raw).slice(0, 8)
  c = { ...c, question: undefined, warning: undefined, note: undefined, pendingText: raw }
  if (hidden) c = add(c, 'Code', `Hid ${hidden} personal detail${hidden > 1 ? 's' : ''} before the AI saw the message.`)
  show(c)
  const { answers } = await brain.read(text, amounts)
  // In "You be the bank" we already know who wrote it, so only the decision and the contents are judged.
  if (fromBank) answers.kind = { value: 'bank_reply', sure: Math.max(answers.kind.sure, SURE) }
  return run(understand(c, raw, answers), brain, show)
}

export function understand(c: Case, raw: string, a: ReadAnswers, byUser = false): Case {
  // When the user picked the answer, the log must not credit the AI.
  const ai = (x: Case, text: string, sure: number) => (byUser ? x : add(x, 'AI', text, sure))
  const f = { ...c.facts }, amounts = findAmounts(raw)
  const amount = a.amount && a.amount.sure >= SURE ? Number(a.amount.value) : amounts.length === 1 ? amounts[0] : undefined
  if (a.kind.value === 'scam_offer' || a.asksForMoney >= 0.8)
    return ai({ ...c, pendingText: undefined, warning: 'This looks like a second scam. Official recovery is free. Do not pay, and do not share any OTP or PIN.' }, 'This looks like someone trying to scam you again.', Math.max(a.asksForMoney, a.kind.value === 'scam_offer' ? a.kind.sure : 0))
  if (a.kind.sure < SURE || a.kind.value === 'other')
{
    const clear = a.kind.value === 'other' && a.kind.sure >= 0.8
    return ai({ ...c, question: { id: 'kind', text: clear ? "This doesn't look like a fraud alert, a hold notice or a bank's decision. What is it?" : "I'm not sure what this message is. Which is it?", why: "I'd rather ask than guess.", options: [...KINDS, { id: 'none', label: 'None of these' }] } }, clear ? "This isn't a message I can use, so I'm asking." : "I can't tell what this message is, so I'm asking.", a.kind.sure)
  }
  c = ai({ ...c, pendingText: undefined, lastKind: a.kind.value }, `This is ${kindName[a.kind.value]}.`, a.kind.sure)

  const cause = a.cause.value !== 'other' && a.cause.sure >= SURE ? (a.cause.value as Cause) : undefined
  if (a.kind.value === 'bank_alert' || a.kind.value === 'story') {
    if (!f.lost && amount) f.lost = amount
    f.fraudDate ??= findDates(raw)[0]
    if (f.fraudDate && f.fraudDate > f.today) { f.today = f.fraudDate; c = { ...c, testDate: true } }
    c = { ...c, reference: c.reference ?? findReference(raw), suggestedCause: cause ?? c.suggestedCause }
    if (!f.cause && cause) c = ai(c, `Likely cause: ${CAUSES.find((x) => x.id === cause)!.short}. I'll check with you.`, a.cause.sure)
  } else if (a.kind.value === 'hold_notice') {
    if (amount) f.held = amount
    else c = { ...c, note: "I couldn't tell how much is on hold. Paste the full message, with the amount." }
    c = { ...c, complaintNumber: findComplaintNumber(raw) ?? c.complaintNumber }
    if (f.portalReportedOn === null) f.portalReportedOn = undefined
  } else if (a.kind.value === 'bank_reply') {
    const outcome = a.outcome.sure >= SURE ? a.outcome.value : 'other'
    if (outcome === 'other') return ai({ ...c, note: "I couldn't tell what the bank decided. Please paste the full reply." }, 'The decision in this reply is unclear.', a.outcome.sure)
    f.replyOn = f.today
    f.bankReportedOn ||= undefined
    c = ai(c, outcome === 'rejected' ? 'The bank said no.' : outcome === 'paid' ? 'The bank says it will return the money.' : 'The bank wants more information.', a.outcome.sure)
    if (outcome === 'paid') {
      const paid = amount ?? f.lost
      if (f.lost && paid && paid < f.lost) return { ...c, facts: { ...f, recovered: paid }, reply: { outcome: 'rejected', reason: yesNo(a.reason), compensation: yesNo(a.compensation), checked: false }, checks: undefined, note: `The bank is returning ₹${paid.toLocaleString('en-IN')} of ₹${f.lost.toLocaleString('en-IN')}. That is still a no to the rest, so here is what else may be due.` }
      return { ...c, facts: f, closed: true, reply: { outcome: 'paid', reason: null, compensation: null, checked: true }, checks: undefined }
    }
    if (outcome === 'needs_more') return { ...c, note: 'Send the bank what it asked for, and keep a copy. Nothing in your plan changes yet.' }
    // Someone may paste the rejection first, so take what it already tells us.
    if (!f.lost && amount) { f.lost = amount; c = add(c, 'Code', `Took the amount, ₹${amount.toLocaleString('en-IN')}, from the bank's reply.`) }
    c = { ...c, suggestedCause: c.suggestedCause ?? cause, reference: c.reference ?? findReference(raw), reply: { outcome: 'rejected', reason: yesNo(a.reason), compensation: yesNo(a.compensation), checked: false }, checks: undefined }
  }
  return { ...c, facts: f }
}

/** The user answered a question, by button or by typing a date or amount. */
export async function answer(c: Case, value: string, brain: Brain, show: (c: Case) => void = () => {}): Promise<Case> {
  const q = c.question, f = { ...c.facts }
  if (!q) return c
  const label = q.options?.find((o) => o.id === value)?.label ?? value
  c = add({ ...c, question: undefined }, 'You', label)
  switch (q.id) {
    case 'kind': {
      if (value === 'none') return { ...c, pendingText: undefined, note: "Nothing to check in that one. Paste a bank SMS, a hold message or the bank's reply." }
      const raw = c.pendingText ?? '', no = { value: 'other', sure: 0 }
      const outcome = /reject|declin|closed|not accept|refus/i.test(raw) ? 'rejected' : /credited|refund|revers/i.test(raw) ? 'paid' : 'needs_more'
      c = understand(c, raw, { kind: { value, sure: 1 }, cause: no, outcome: { value: outcome, sure: 1 }, reason: 0.5, compensation: /compensat/i.test(raw) ? 1 : 0, asksForMoney: 0 }, true)
      return run(c, brain, show)
    }
    case 'confirm_cause': if (value === 'yes') f.cause = c.suggestedCause; c = { ...c, suggestedCause: undefined }; break
    case 'cause': f.cause = value as Cause; break
    case 'amount': f.lost = Number(value.replace(/[^\d.]/g, '')) || undefined; break
    case 'date':
      if (value === 'test') {
        f.fraudDate = TEST_DATE; f.today = c.reply ? addDays(TEST_DATE, 18) : TEST_DATE
        if (c.reply) f.replyOn = f.today
        c = { ...c, testDate: true }
      } else if (value > f.today) return { ...c, question: { ...q, why: 'That date is in the future. Please check it, or use the test date.' } }
      else f.fraudDate = value
      break
    case 'reported': {
      const when = f.today
      f.bankReportedOn = value === 'both' || value === 'bank' ? when : null
      f.portalReportedOn = value === 'both' || value === 'portal' ? when : null
      if (value !== 'none' && f.fraudDate && f.fraudDate < f.today) { show(c); return { ...c, facts: f, question: { id: 'reported_when', text: 'When did you report it?', why: 'If you told them on different days, use the later one.', input: 'date' } } }
      break
    }
    case 'reported_when': {
      if (value < (f.fraudDate ?? '') || value > f.today) return { ...c, question: { ...q, why: 'That date is before the fraud or in the future. Please check it.' } }
      if (f.bankReportedOn) f.bankReportedOn = value
      if (f.portalReportedOn) f.portalReportedOn = value
    }
  }
  return run({ ...c, facts: f }, brain, show)
}

/** Time passes. If the bank stays silent past its limit, the agent acts by itself. */
export async function moveTo(c: Case, today: string, brain: Brain, show: (c: Case) => void = () => {}): Promise<Case> {
  const limit = c.plan?.bankDecisionBy
  c = { ...c, facts: { ...c.facts, today } }
  if (limit && today > limit && !c.facts.replyOn) c = add(c, 'Code', 'The bank never replied and its time limit has passed. Moving on without waiting.')
  return run(c, brain, show)
}
/** Forget the bank's last reply, so a new one can be tried. */
export const beforeReply = (c: Case): Case => ({ ...c, closed: undefined, reply: undefined, checks: undefined, warning: undefined, note: undefined, question: undefined, facts: { ...c.facts, replyOn: undefined, recovered: undefined } })
export const onNewRules = (f: Facts) => Boolean(f.fraudDate && f.fraudDate >= NEW_RULES_START)
export { reportTiming }
