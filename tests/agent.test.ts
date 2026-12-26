import { test } from 'node:test'
import assert from 'node:assert/strict'
import { answer, beforeReply, moveTo, newCase, receive, type Brain, type Case } from '../src/engine/agent.ts'
import { findAmounts, findDates, findReference, hidePersonalDetails } from '../src/engine/extract.ts'
import { inHindi } from '../src/engine/hindi.ts'
import type { ReadAnswers } from '../api/agent.ts'

const say = (value: string, sure = 0.95) => ({ value, sure })
const base: ReadAnswers = { kind: say('other', 0.4), cause: say('other'), outcome: say('other'), reason: 0, compensation: 0, asksForMoney: 0 }
/** Stand-in for the AI: fixed answers, and it takes the first allowed step. */
const fake = (...reads: Partial<ReadAnswers>[]): Brain & { sent: string[] } => {
  const sent: string[] = []
  return { sent, read: async (text) => { sent.push(text); return { answers: { ...base, ...reads.shift() } } }, step: async (_s, options) => ({ answers: say(options[0], 0.9) }) }
}
const SMS = 'DemoBank: Rs 20,000.00 debited from A/c XX4821 on 02-Jan-27 11:42 via IMPS to KYC UPDATE SERVICES. Ref 700212345678. Not you? Call the number on your card.'
const STORY = 'A man called and said my KYC had expired and my account would be blocked today. I read him the OTP. Then the money was gone.'
const HOLD = 'NCRP: Rs 8,000.00 linked to your complaint 30000000000001 has been put on hold. Visit the Money Restoration Module to apply.'
const NO = 'Dear Customer, your complaint regarding Rs 20,000.00 has been examined. As the OTP was shared by you, the transaction is treated as customer negligence and your claim is rejected. The complaint is closed. Regards, DemoBank.'

async function ashaBeforeReply(): Promise<Case> {
  const b = fake({ kind: say('bank_alert') }, { kind: say('story'), cause: say('customer_negligence') }, { kind: say('hold_notice') })
  let c = await receive(newCase('2027-01-02'), SMS, b)
  assert.equal(c.question?.id, 'cause')
  c = await receive(c, STORY, b)
  assert.equal(c.question?.id, 'confirm_cause')
  c = await answer(c, 'yes', b)
  assert.equal(c.question?.id, 'reported')
  c = await answer(c, 'both', b)
  assert.equal(c.plan?.total, 17_000)
  c = await receive({ ...c, facts: { ...c.facts, today: '2027-01-04' } }, HOLD, b)
  assert.equal(c.plan?.total, 18_200)
  return { ...c, facts: { ...c.facts, today: '2027-01-20' } }
}

test('Asha: from SMS to 18,200, with a reply letter', async () => {
  const c = await receive(await ashaBeforeReply(), NO, fake({ kind: say('bank_reply'), outcome: say('rejected'), reason: 0.97, compensation: 0.02 }))
  assert.equal(c.before, 0)
  assert.equal(c.plan?.total, 18_200)
  assert.deepEqual(c.checks?.map((x) => x.ok), [true, true, false])
  assert.deepEqual(c.letters.map((l) => l.id), ['reply', 'held'])
  assert.match(c.letters[0].body, /76T/); assert.match(c.letters[0].body, /700212345678/); assert.match(c.letters[0].body, /30000000000001/)
  assert.match(c.letters[0].body, /deceived into sharing/)
  assert.equal(c.plan?.ombudsmanBy, '2027-04-20')
})
test('Meena: works today, 4,000 on hold only', async () => {
  const b = fake({ kind: say('bank_alert') }, { kind: say('story'), cause: say('willing_payment') }, { kind: say('hold_notice') })
  let c = await receive(newCase('2026-12-26'), 'DemoBank: Rs 6,500.00 debited from A/c XX1954 on 26-Dec-26 10:05 via UPI to BEST MOBILE DEALS. Ref 636098765432.', b)
  c = await receive(c, 'I ordered a phone from an Instagram shop. They blocked me after I paid. I reported it to 1930.', b)
  c = await answer(await answer(c, 'yes', b), 'portal', b)
  assert.equal(c.plan?.total, 0)
  c = await receive(c, 'NCRP: Rs 4,000.00 linked to your complaint 30000000000002 has been put on hold. Visit the Money Restoration Module to apply.', b)
  assert.equal(c.plan?.total, 4_000)
  assert.doesNotMatch(c.letters.map((l) => l.body).join(), /76[A-Z]/)
})
test('you be the bank: no reason given is flagged and asked for', async () => {
  const c = await receive(await ashaBeforeReply(), 'Your claim of Rs 20,000.00 has been rejected. The complaint is closed.', fake({ kind: say('bank_reply'), outcome: say('rejected'), reason: 0.05, compensation: 0.02 }))
  assert.deepEqual(c.checks?.map((x) => x.ok), [true, false, false]); assert.match(c.letters[0].body, /76S/)
})
test('you be the bank: paid in full closes the case', async () => {
  const c = await receive(await ashaBeforeReply(), 'Rs 20,000.00 has been credited back to your account.', fake({ kind: say('bank_reply'), outcome: say('paid') }))
  assert.equal(c.closed, true)
})
test('part payment is taken off, not counted twice', async () => {
  const c = await receive(await ashaBeforeReply(), 'Rs 5,000.00 has been credited back to your account.', fake({ kind: say('bank_reply'), outcome: say('paid') }))
  assert.equal(c.closed, undefined); assert.equal(c.plan?.total, 8_000 + 5_950); assert.equal(c.letters[0].id, 'reply'); assert.match(c.letters[0].body, /returning ₹5,000 of the ₹20,000/)
})
test('trick reply: "compensation: not applicable" is mentioned, so no flag', async () => {
  const c = await receive(await ashaBeforeReply(), 'Claim rejected as OTP was shared. Compensation: not applicable.', fake({ kind: say('bank_reply'), outcome: say('rejected'), reason: 0.9, compensation: 0.95 }))
  assert.deepEqual(c.checks?.map((x) => x.ok), [true, true, true]); assert.match(c.letters[0].body, /tell me why/)
})
test('when unsure, the check says unsure', async () => {
  const c = await receive(await ashaBeforeReply(), NO, fake({ kind: say('bank_reply'), outcome: say('rejected'), reason: 0.9, compensation: 0.5 }))
  assert.equal(c.checks?.[2].ok, null)
})
test('silent bank: after day 45 the agent writes to the Ombudsman by itself', async () => {
  const c = await moveTo(await ashaBeforeReply(), '2027-02-17', fake())
  assert.equal(c.letters[0].id, 'ombudsman')
})
test('second scam: warns and stops', async () => {
  const c = await receive(newCase('2027-01-02'), 'I am a recovery officer. Pay Rs 999 to release your refund.', fake({ kind: say('scam_offer'), asksForMoney: 0.98 }))
  assert.match(c.warning!, /second scam/); assert.equal(c.facts.lost, undefined)
})
test('unclear message: asks instead of guessing, then buttons work', async () => {
  let c = await receive(newCase('2027-01-02'), SMS, fake({ kind: say('bank_alert', 0.45) }))
  assert.equal(c.question?.id, 'kind')
  c = await answer(c, 'bank_alert', fake())
  assert.equal(c.facts.lost, 20_000); assert.equal(c.facts.fraudDate, '2027-01-02')
  assert.equal(c.log.some((l) => l.who === 'AI' && l.sure === 1), false)
})
test('AI busy during a step: takes the safe step', async () => {
  const b = fake({ kind: say('bank_alert') }); b.step = async () => { throw new Error('busy') }
  assert.equal((await receive(newCase('2027-01-02'), SMS, b)).question?.id, 'cause')
})
test('the AI never sees account, phone, UPI or reference numbers', async () => {
  const b = fake({ kind: say('bank_alert') })
  const c = await receive(newCase('2027-01-02'), `${SMS} Call 9876543210 or +91 98765 43210, pay ravi.k@okaxis, card 4111 1111 1111 1111, OTP 482913`, b)
  assert.doesNotMatch(b.sent[0], /4821|700212345678|98765|okaxis|4111|482913/)
  assert.match(b.sent[0], /20,000\.00/); assert.match(b.sent[0], /02-Jan-27/); assert.equal(c.reference, '700212345678')
})
test('finds amounts, dates and references', () => {
  assert.deepEqual(findAmounts('Rs.1,25,000 gone, INR 500, ₹99.50, 20000 rupaye, 5k'), [125000, 500, 99.5, 20000, 5000])
  for (const [t, want] of [['mera 45000 chala gaya, OTP diya tha', [45000]], ['I lost 15,000 when my SIM was cloned', [15000]], ['25000 was debited', [25000]], ['they took 9000', [9000]], ['1,20,000 gone', [120000]],
    ['482913 is your OTP', []], ['CRN 88213 is under review for 45 days', []], ['on 2 January 2027 I called 1930', []], ['Rs 500 lost, not 15,000', [500]]] as [string, number[]][]) assert.deepEqual(findAmounts(t), want, t)
  assert.doesNotMatch(hidePersonalDetails('482913 is your OTP for txn of Rs 9,999').text, /482913/); assert.match(hidePersonalDetails('482913 is your OTP for txn of Rs 9,999').text, /9,999/)
  assert.deepEqual(findDates('02-Jan-27, 3 January 2027, 04/01/2027, 31-Feb-27'), ['2027-01-02', '2027-01-03', '2027-01-04'])
  assert.equal(findReference('UPI Ref No. 636098765432.'), '636098765432')
  assert.match(hidePersonalDetails('Rs 1,00,000.00 on 02-Jan-2027').text, /1,00,000\.00 on 02-Jan-2027/)
})
test('you be the bank: a new reply replaces the last one', async () => {
  let c = await receive(await ashaBeforeReply(), 'Rs 20,000.00 has been credited back to your account.', fake({ kind: say('bank_reply'), outcome: say('paid') }))
  c = await receive(beforeReply(c), NO, fake({ kind: say('bank_reply'), outcome: say('rejected'), reason: 0.97, compensation: 0.02 }))
  assert.equal(c.closed, undefined); assert.equal(c.plan?.total, 18_200)
})
test('Hindi shows the same numbers', async () => {
  const c = await receive(await ashaBeforeReply(), NO, fake({ kind: say('bank_reply'), outcome: say('rejected'), reason: 0.97, compensation: 0.02 })), hi = inHindi(c, 'reply').join(' ')
  for (const n of ['₹18,200', '₹8,000', '₹10,200']) assert.ok(hi.includes(n))
})
test('an SMS dated in the future is treated as a test, on that date', async () => {
  const c = await receive(newCase('2026-12-26'), SMS, fake({ kind: say('bank_alert') }))
  assert.equal(c.facts.today, '2027-01-02'); assert.equal(c.testDate, true)
})
test('pasting only the rejection: still checked, with the test date', async () => {
  const b = fake({ kind: say('bank_reply'), cause: say('customer_negligence'), outcome: say('rejected'), reason: 0.97, compensation: 0.02 })
  let c = await receive(newCase('2026-12-26'), NO, b)
  assert.equal(c.facts.lost, 20_000); assert.equal(c.question?.id, 'date'); assert.equal(c.checks, undefined)
  c = await answer(c, '2027-05-01', b); assert.match(c.question!.why!, /future/)
  c = await answer(c, 'test', b); assert.equal(c.question?.id, 'confirm_cause')
  c = await answer(c, 'yes', b); assert.match(c.question!.text, /1930 as well/)
  c = await answer(c, 'both', b); assert.equal(c.question?.id, 'reported_when')
  c = await answer(c, '2027-01-03', b)
  assert.deepEqual(c.checks?.map((x) => x.ok), [true, true, false]); assert.equal(c.plan?.total, 17_000); assert.equal(c.letters[0].id, 'reply')
})
test('pasting only the rejection, with a real 2026 date: honest answer under the old rules', async () => {
  const b = fake({ kind: say('bank_reply'), cause: say('customer_negligence'), outcome: say('rejected'), reason: 0.97, compensation: 0.02 })
  let c = await receive(newCase('2026-12-26'), NO, b)
  for (const v of ['2026-12-10', 'yes', 'both', '2026-12-11']) c = await answer(c, v, b)
  assert.equal(c.plan?.total, 0); assert.deepEqual(c.checks, []); assert.equal(c.letters[0].id, 'ombudsman')
})
test('an unrelated message: says so, and "None of these" ends it politely', async () => {
  const b = fake({ kind: { value: 'other', sure: 0.95 } })
  let c = await receive(newCase('2026-12-26'), 'What is the weather today?', b)
  assert.match(c.question!.text, /doesn't look like/)
  c = await answer(c, 'none', b); assert.equal(c.question, undefined); assert.match(c.note!, /Paste a bank SMS/); assert.equal(c.plan, undefined)
})
test('a report date before the fraud is refused', async () => {
  const b = fake({ kind: say('bank_reply'), cause: say('customer_negligence'), outcome: say('rejected'), reason: 0.97, compensation: 0.02 })
  let c = await receive(newCase('2026-12-26'), NO, b)
  for (const v of ['test', 'yes', 'both', '2026-12-26']) c = await answer(c, v, b)
  assert.equal(c.question?.id, 'reported_when'); assert.match(c.question!.why!, /before the fraud/); assert.equal(c.plan, undefined)
})
