// Asks a normal chat model the same money question, without our rules and without web search.
// Scoring was fixed before the first run: only the exact amount in rupees counts as right.
import { writeFileSync } from 'node:fs'
import { makePlan, type Facts } from '../src/engine/rules.ts'

// The free plan allows 5 questions a minute per model, so they go out 4 at a time.
const MODELS = process.argv.slice(2).length ? process.argv.slice(2) : ['gemini-4-hydrogen', 'gemini-3.5-flash'], BATCH = 4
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
type Got = { amount: number; why: string }
async function ask(model: string, text: string): Promise<Got | string> {
  try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, { method: 'POST', headers: { 'x-goog-api-key': process.env.GEMINI_API_KEY!, 'content-type': 'application/json' }, body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: `${text}\n\n${ASK}` }] }], generationConfig: { responseMimeType: 'application/json' } }), signal: AbortSignal.timeout(75_000) })
    const data: any = await res.json()
    if (!res.ok) return `error ${res.status} ${String(data.error?.message).slice(0, 90)}`
    const out = JSON.parse(data.candidates[0].content.parts.map((p: any) => p.text ?? '').join('')), amount = Number(out.amount)
    return Number.isFinite(amount) ? { amount, why: String(out.why) } : 'no amount in the answer'
  } catch (e) { return (e as Error).name }
}
async function run(model: string) {
  const got: (Got | undefined)[] = cases.map(() => undefined)
  // A question is asked again only if it got no answer at all, never because the answer was wrong.
  for (let round = 0; round < 2; round++) {
    const todo = cases.map((_, i) => i).filter((i) => !got[i])
    for (let b = 0; b < todo.length; b += BATCH) {
      if (round || b) await new Promise((r) => setTimeout(r, 61_000))
      await Promise.all(todo.slice(b, b + BATCH).map(async (i) => { const a = await ask(model, cases[i][1]); if (typeof a === 'string') console.log('NO ANSWER', model, '|', cases[i][0], '|', a); else got[i] = a }))
    }
  }
  return got
}
const results = await Promise.all(MODELS.map(async (model) => ({ model, got: await run(model) })))
const full = results.filter((r) => r.got.every(Boolean)), rupees = (n: number) => `₹${n.toLocaleString('en-IN')}`, want = cases.map((c) => makePlan(c[2]).total)
for (const { model, got } of results) {
  got.forEach((g, i) => console.log(!g ? 'NONE' : g.amount === want[i] ? 'OK  ' : 'MISS', model, '|', cases[i][0], '| want', want[i], '| got', g?.amount, '|', g?.why))
  console.log(`${model}: ${got.filter((g, i) => g?.amount === want[i]).length} right, ${got.filter((g) => !g).length} without an answer\n`)
}
if (!full.length) { console.error('No model answered every question, so nothing was saved.'); process.exit(1) }
const score = (g: (Got | undefined)[]) => g.filter((x, i) => x!.amount === want[i]).length
const day = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })
writeFileSync('COMPARISON.md', `# FiveDays and a normal chat model

We asked a normal chat model the same money questions on its own, without our rules. Only the exact amount counted as right, and we fixed that before running it. Models that did not answer every question are left out.

${full.map((r) => `## ${r.model}: ${score(r.got)} of ${cases.length} right (${day})

| Case | Correct | Its answer | | What it said |
|---|---|---|---|---|
${cases.map((c, i) => `| ${c[0]} | ${rupees(want[i])} | ${rupees(r.got[i]!.amount)} | ${r.got[i]!.amount === want[i] ? '✓' : '✗'} | ${r.got[i]!.why} |`).join('\n')}`).join('\n\n')}

## How to read this

- RBI's 2027 rules are new, so a model may not have learned them. That is why FiveDays takes amounts from the rules and not from a model's memory.
- The model had no web search, and each question was asked once. With search it might do better.
- Some "wrong" answers count money the police might recover one day. We only count money that is already on hold or that a rule provides for.
- The correct amounts come from our rules file, which matches RBI's three published examples and includes our own reading where the rules are unclear.

Run it with \`npm run compare\`.
`)
