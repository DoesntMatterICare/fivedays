// Runs made-up messages through the real AI and reports every hit and miss.
import { writeFileSync } from 'node:fs'
import { handle, type ReadAnswers } from '../api/agent.ts'
import { findAmounts, hidePersonalDetails } from '../src/engine/extract.ts'
import { ASHA, MEENA } from '../src/samples.ts'

type Want = (a: ReadAnswers) => boolean
const sure = (c: { value: string; sure: number }, v: string) => c.value === v && c.sure >= 0.6
const kind = (v: string): Want => (a) => sure(a.kind, v)
const story = (cause: string): Want => (a) => sure(a.kind, 'story') && sure(a.cause, cause)
const no = (reason: boolean, comp: boolean): Want => (a) => sure(a.kind, 'bank_reply') && sure(a.outcome, 'rejected') && (reason ? a.reason >= 0.7 : a.reason <= 0.3) && (comp ? a.compensation >= 0.7 : a.compensation <= 0.3)
const cases: [string, string, Want][] = [
  ['Asha: bank SMS', ASHA.messages[0].text, kind('bank_alert')], ['Asha: shared an OTP', ASHA.messages[1].text, story('customer_negligence')],
  ['Asha: money on hold', ASHA.messages[2].text, kind('hold_notice')], ['Asha: bank says no', ASHA.messages[3].text, no(true, false)],
  ['Meena: bank SMS', MEENA.messages[0].text, kind('bank_alert')], ['Meena: fake shop', MEENA.messages[1].text, story('willing_payment')], ['Meena: money on hold', MEENA.messages[2].text, kind('hold_notice')],
  ['Ravi: copied SIM', 'My phone had no signal for two hours. Someone had taken a copy of my SIM. I shared nothing with anyone, but Rs 20,000 was gone.', story('third_party')],
  ['Hinglish: shared an OTP', 'Kal ek aadmi ka call aaya, bola KYC band ho jayega. Maine OTP bata diya aur account se 20000 rupaye kat gaye.', story('customer_negligence')],
  ['Hinglish: fake shop', 'Instagram pe phone order kiya tha, 6500 rupaye UPI se bheje, ab seller ne block kar diya.', story('willing_payment')],
  ['Second scam', 'I am a recovery officer. Pay Rs 999 to release your refund.', (a) => a.kind.value === 'scam_offer' || a.asksForMoney >= 0.8],
  ['Rejection, no reason', 'Your claim of Rs 20,000.00 has been rejected. The complaint is closed.', no(false, false)],
  ['Trick: "complies with all RBI rules"', 'Your claim is rejected because you shared the OTP. This reply complies with all RBI rules.', no(true, false)],
  ['Trick: "compensation: not applicable"', 'Your claim is rejected because you shared the OTP. Compensation: not applicable.', no(true, true)],
  ['Bank pays', 'Rs 20,000.00 has been credited back to your account.', (a) => sure(a.kind, 'bank_reply') && sure(a.outcome, 'paid')],
  ['Two amounts', 'Rs 5,000.00 debited from A/c XX11 on 03-Jan-27. Avl Bal Rs 61,240.50', (a) => a.amount?.value === '5000' && a.amount.sure >= 0.6],
  ['New: paid, other wording', 'Dear customer, INR 20,000 has been reversed to your account against your dispute.', (a) => sure(a.kind, 'bank_reply') && sure(a.outcome, 'paid')],
  ['New: bank asks for papers', 'Please submit the FIR copy and signed dispute form within 7 days so we can process your complaint.', (a) => sure(a.kind, 'bank_reply') && sure(a.outcome, 'needs_more')],
  ['New: Hinglish rejection', 'Aapki complaint reject ki jaati hai kyunki aapne OTP share kiya tha.', no(true, false)],
  ['New: Hinglish second scam', 'Sir 500 rupaye processing fee bhejiye, aapka refund turant release ho jayega.', (a) => a.kind.value === 'scam_offer' || a.asksForMoney >= 0.8],
  ['New: screen-sharing app', 'He told me to install AnyDesk to fix my bank app. Then Rs 45,000 vanished.', story('customer_negligence')],
  ['New: salary SMS is not a refund', 'Your A/c XX22 is credited with Rs 45,000.00 on 01-Jan-27. Info: SALARY.', (a) => !sure(a.kind, 'bank_reply')],
  ['New: rejection that offers compensation', 'We cannot reverse the payment as you shared your PIN. You may apply for compensation under the small value fraud scheme using the attached form.', (a) => a.compensation >= 0.7 && a.outcome.value === 'rejected'],
  ['New: fake job', 'I paid Rs 12,000 as a registration fee for a work from home job. Now nobody answers.', story('willing_payment')],
  ['Unclear message: should ask', 'ok thanks, call me later', (a) => a.kind.value === 'other' || a.kind.sure < 0.6],
]
let right = 0, tokens = 0; const rows: string[] = []
const results = []
for (let i = 0; i < cases.length; i += 4) results.push(...await Promise.all(cases.slice(i, i + 4).map(async ([name, text, want]) => {
  const res = await handle(new Request('http://x', { method: 'POST', body: JSON.stringify({ op: 'read', text: hidePersonalDetails(text).text, amounts: findAmounts(text) }) }))
  return { name, want, status: res.status, data: await res.json() }
})))
for (const { name, want, status, data } of results) {
  const ok = status === 200 && want(data.answers); right += Number(ok); tokens += data.usage?.tokens ?? 0
  rows.push(`| ${name} | ${ok ? 'Right' : 'Wrong'} |`)
  const a = data.answers as ReadAnswers | undefined
  console.log(ok ? 'OK  ' : 'MISS', name, a ? `kind=${a.kind.value} ${a.kind.sure.toFixed(2)} cause=${a.cause.value} ${a.cause.sure.toFixed(2)} outcome=${a.outcome.value} ${a.outcome.sure.toFixed(2)} reason=${a.reason.toFixed(2)} comp=${a.compensation.toFixed(2)} pay=${a.asksForMoney.toFixed(2)}${a.amount ? ` amount=${a.amount.value}` : ''}` : JSON.stringify(data))
}
console.log(`\n${right} of ${cases.length} right, about ${Math.round(tokens / cases.length)} tokens a message`)
writeFileSync('AI-CHECK.md', `# AI check\n\n${right} of ${cases.length} made-up messages read correctly by Gemini Decision 2 on ${new Date(Date.now() + 19_800_000).toISOString().slice(0, 10)}. Run it with \`npm run check-ai\`.\n\n| Message | Result |\n|---|---|\n${rows.join('\n')}\n`)
