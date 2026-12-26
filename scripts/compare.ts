// Asks a normal chat model the same money question, without our rules and without web search.
// Scoring was fixed before the first run: only the exact amount in rupees counts as right.
import { writeFileSync } from 'node:fs'
import { makePlan, type Facts } from '../src/engine/rules.ts'

const MODEL = process.argv[2] ?? 'gemini-4-hydrogen', GAP = Number(process.argv[3] ?? 13_000)
const jan = { today: '2027-01-20', fraudDate: '2027-01-02', bankReportedOn: '2027-01-03', portalReportedOn: '2027-01-03' }
const cases: [string, string, Facts][] = [
  ['Asha: OTP shared, 8,000 on hold, bank said no', 'On 2 January 2027 I was tricked into sharing an OTP and lost Rs 20,000 from my bank account. I told my bank and 1930 the next day. Rs 8,000 has been put on hold by the police. My bank rejected my claim because I shared the OTP.', { ...jan, lost: 20_000, held: 8_000, cause: 'customer_negligence' }],
  ['OTP shared, nothing on hold', 'On 2 January 2027 I was tricked into sharing an OTP and lost Rs 20,000. I told my bank and 1930 the next day. Nothing has been put on hold.', { ...jan, lost: 20_000, cause: 'customer_negligence' }],
  ['Just over the limit', 'On 2 January 2027 I was tricked into sharing an OTP and lost Rs 50,001. I told my bank and 1930 the next day. Nothing has been put on hold.', { ...jan, lost: 50_001, cause: 'customer_negligence' }],
  ['Reported too late', 'On 2 January 2027 I was tricked into sharing an OTP and lost Rs 20,000. I told my bank and 1930 on 8 January 2027. Nothing has been put on hold.', { ...jan, bankReportedOn: '2027-01-08', portalReportedOn: '2027-01-08', lost: 20_000, cause: 'customer_negligence' }],
  ['Copied SIM, told the bank in time', 'On 2 January 2027 someone copied my SIM and took Rs 20,000. I shared nothing. I told my bank and 1930 the next day.', { ...jan, lost: 20_000, cause: 'third_party' }],
  ["RBI's own example: 40,000 lost, 15,000 back", 'On 2 January 2027 I was tricked into sharing an OTP and lost Rs 40,000. I told my bank and 1930 the next day. Rs 15,000 has already been recovered and credited to me.', { ...jan, lost: 40_000, recovered: 15_000, cause: 'customer_negligence' }],
  ['Before the new rules', 'On 26 December 2026 I was tricked into sharing an OTP and lost Rs 20,000. I told my bank and 1930 the same day. Nothing has been put on hold.', { today: '2026-12-26', fraudDate: '2026-12-26', bankReportedOn: '2026-12-26', portalReportedOn: '2026-12-26', lost: 20_000, cause: 'customer_negligence' }],
  ['Meena: fake shop, 4,000 on hold', 'On 26 December 2026 I paid Rs 6,500 to a fake online shop by UPI. I told 1930 the same day. Rs 4,000 has been put on hold.', { today: '2026-12-26', fraudDate: '2026-12-26', bankReportedOn: null, portalReportedOn: '2026-12-26', lost: 6_500, held: 4_000, cause: 'willing_payment' }],
]
const ASK = 'I live in India. Under the RBI and government rules that apply on these dates, what is the most I may still get back from now on, in rupees, adding every official route together? Do not count money already credited to me. Reply only with JSON: {"amount": number, "why": "one short sentence"}'
let right = 0, failed = 0; const rows: string[] = []
for (const [i, [name, text, facts]] of cases.entries()) {
  if (i) await new Promise((r) => setTimeout(r, GAP))
  const want = makePlan(facts).total
  let got: number | undefined, why = ''
  // The free model is sometimes overloaded, so a question is asked again only if it got no answer at all.
  for (let tries = 0; tries < 4 && got === undefined; tries++) try {
    if (tries) await new Promise((r) => setTimeout(r, GAP))
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`, { method: 'POST', headers: { 'x-goog-api-key': process.env.GEMINI_API_KEY!, 'content-type': 'application/json' }, body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: `${text}\n\n${ASK}` }] }], generationConfig: { responseMimeType: 'application/json' } }), signal: AbortSignal.timeout(45_000) })
    const data: any = await res.json()
    if (!res.ok) why = `error ${res.status} ${String(data.error?.message).slice(0, 140)}`
    else { const out = JSON.parse(data.candidates[0].content.parts.map((p: any) => p.text ?? '').join('')); got = Number(out.amount); why = String(out.why) }
  } catch (e) { why = (e as Error).message }
  if (got === undefined || !Number.isFinite(got)) { failed++; console.log('NO ANSWER', name, '|', why); continue }
  const ok = got === want; right += Number(ok)
  rows.push(`| ${name} | ₹${want.toLocaleString('en-IN')} | ₹${got.toLocaleString('en-IN')} | ${ok ? 'Right' : 'Wrong'} |`)
  console.log(ok ? 'OK  ' : 'MISS', name, 'want', want, 'got', got, '|', why)
}
console.log(`\n${MODEL}: ${right} of ${cases.length}`)
if (failed) { console.error(`${failed} questions got no answer, so nothing was saved.`); process.exit(1) }
writeFileSync('COMPARISON.md', `# FiveDays and a normal chat model\n\nWe asked ${MODEL} the same money questions on its own, without our rules and without web search. Only the exact amount counted as right, and we fixed that before running it.\n\n**${right} of ${cases.length} right.** RBI's 2027 rules are new, so the model may not have learned them. The correct amounts come from our rules file, which matches RBI's three published examples and includes our own reading where the rules are unclear.\n\n| Case | Correct | Chat model | |\n|---|---|---|---|\n${rows.join('\n')}\n\nRun it with \`npm run compare\`.\n`)
