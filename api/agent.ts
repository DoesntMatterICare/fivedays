// The only place that holds the AI key and the AI questions.
// The browser can send a short message or a list of allowed steps. It can never send its own AI instructions.

export type Choice = { value: string; sure: number }
export type ReadAnswers = {
  kind: Choice; cause: Choice; outcome: Choice
  reason: number; compensation: number; asksForMoney: number
  amount?: Choice
}
export type Usage = { model: string; tokens: number }

const URL_ = 'https://generativelanguage.googleapis.com/v1beta/decisions'
const MODELS = ['gemini-decision-2', 'gemini-decision-1']

const READ = {
  kind: {
    type: 'choice', instructions: 'What kind of message is this? It was pasted by a person in India who may have lost money to fraud.',
    criteria: {
      bank_alert: 'An automatic bank alert saying money was debited, paid or transferred out of an account.',
      bank_reply: 'A bank answering a customer complaint or claim: rejecting it, closing it, asking for documents, or saying that lost money has been credited back, reversed or refunded.',
      hold_notice: 'A notice that some of the lost money has been put on hold, frozen or blocked after a fraud complaint.',
      other: 'Anything else, or too unclear to tell.',
      scam_offer: 'Someone offering to recover or release lost money in return for a fee, an OTP, a PIN or remote access.',
      story: 'A person describing in their own words how they lost money or what they did about it.',
    },
  },
  cause: {
    type: 'choice', instructions: 'According to this message, how did the money leave the account?',
    criteria: {
      bank_fault: 'The bank made a mistake, or its own staff or systems failed.',
      customer_negligence: 'The customer was tricked into sharing an OTP, PIN, password or card details, or into installing an app or giving access.',
      other: 'The message does not say how it happened.',
      third_party: "Someone stole the details without the customer sharing anything, for example a copied or swapped SIM, or a leak at a phone company or shop.",
      willing_payment: 'The customer chose to send the payment themselves, for example to a fake shop, seller, job or investment.',
    },
  },
  outcome: {
    type: 'choice', instructions: "If this is a bank's reply to a complaint, what did the bank decide?",
    criteria: {
      needs_more: 'The bank is still looking into it or wants more information or documents.',
      other: "This is not a bank's reply, or the decision is unclear.",
      paid: 'The bank has agreed to return, credit or reverse the money.',
      rejected: 'The bank refused the claim or closed the complaint without paying.',
    },
  },
  reason: { type: 'noul', instructions: "Does this message explain why the customer's claim was refused?", criteria: { true_description: 'It gives a specific reason, such as the customer sharing an OTP.', false_description: 'It refuses or closes the claim without saying why, or it is not a refusal.' } },
  compensation: { type: 'noul', instructions: 'Does this message mention compensation for the customer, or a compensation scheme, even if only to say it does not apply?', criteria: { true_description: 'The word compensation or a clear equivalent scheme is mentioned.', false_description: 'Compensation is not mentioned. General claims of following the rules do not count.' } },
  asksForMoney: { type: 'noul', instructions: 'Does this message ask the reader to pay a fee, or share an OTP or PIN, in order to get lost money back?' },
} as const

const STEPS = {
  ask_amount: 'Ask how much money was lost. Best when the amount is missing.',
  ask_cause: 'Ask or confirm how the fraud happened. Best before anything else when the cause is unknown or not confirmed.',
  ask_date: 'Ask when the money was taken. Best when the date is missing.',
  ask_reported: 'Ask whether the bank and the 1930 helpline have been told. Best once the cause is confirmed.',
  check_reply: "Check the bank's reply against RBI's rules. Best as soon as a bank reply arrives, before changing the plan.",
  make_plan: 'Work out which money routes are open. Best when the facts have changed and nothing else needs checking first.',
  open_held_route: 'Prepare the request for money that is on hold. Best as soon as a hold is reported.',
  write_letter: 'Write the next letter. Best when the plan is up to date.',
} as const
export type Step = keyof typeof STEPS

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } })
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms))

const seen = new Map<string, { n: number; since: number; day: number; dayStart: number }>()
function tooMany(ip: string) {
  const now = Date.now(), hit = seen.get(ip)
  if (!hit || now - hit.dayStart > 86_400_000) { if (seen.size > 5_000) seen.clear(); seen.set(ip, { n: 1, since: now, day: 1, dayStart: now }); return false }
  if (now - hit.since > 600_000) { hit.n = 0; hit.since = now }
  return ++hit.n > 80 || ++hit.day > 800
}

type Answer = { type: string; noul?: number; choice?: string; confidence?: number }
async function decide(key: string, input: string, questions: Record<string, unknown>): Promise<{ answers: Record<string, Answer>; usage: Usage } | 'blocked' | 'busy' | 'setup'> {
  for (const [i, model] of [MODELS[0], MODELS[0], MODELS[1]].entries()) {
    if (i === 1) await pause(900)
    try {
      const res = await fetch(URL_, { method: 'POST', headers: { 'x-goog-api-key': key, 'content-type': 'application/json' }, body: JSON.stringify({ model, input, questions }), signal: AbortSignal.timeout(6_000) })
      if (res.ok) {
        const data = (await res.json()) as { answers: Record<string, Answer>; usage?: { total_input_tokens?: number } }
        return { answers: data.answers, usage: { model, tokens: data.usage?.total_input_tokens ?? 0 } }
      }
      const detail = (await res.text()).slice(0, 400)
      console.error('AI error', res.status, model, detail)
      if (res.status === 400) return /safety|prohibited|blocklist|content_blocked/i.test(detail) ? 'blocked' : 'setup'
      if (res.status === 401 || res.status === 403) return 'setup'
    } catch (e) { console.error('AI call failed', model, (e as Error).name) }
  }
  return 'busy'
}
const choice = (a?: Answer): Choice => ({ value: a?.choice ?? 'other', sure: a?.confidence ?? 0 })

async function handle(request: Request): Promise<Response> {
  const key = process.env.GEMINI_API_KEY?.trim()
  if (request.method !== 'POST') return json({ error: 'post_only' }, 405)
  if (tooMany(request.headers.get('x-forwarded-for')?.split(',')[0] ?? 'local')) return json({ error: 'busy' }, 429)
  if (!key) return json({ error: 'setup' }, 503)
  let body: any
  try { const raw = await request.text(); if (raw.length > 8_000) return json({ error: 'too_long' }, 413); body = JSON.parse(raw) } catch { return json({ error: 'bad_request' }, 400) }

  let result
  if (body?.op === 'read') {
    const text = body.text, amounts = body.amounts ?? []
    if (typeof text !== 'string' || !text.trim() || text.length > 1_500) return json({ error: 'bad_request' }, 400)
    if (!Array.isArray(amounts) || amounts.length > 8 || amounts.some((a: unknown) => typeof a !== 'number' || !Number.isFinite(a))) return json({ error: 'bad_request' }, 400)
    const questions: Record<string, unknown> = { ...READ }
    if (amounts.length > 1) questions.amount = {
      type: 'choice', instructions: 'Which amount is the money that was lost, or the money put on hold? Ignore balances, limits and fees.',
      criteria: Object.fromEntries(amounts.map((a: number, i: number) => [`amount_${i}`, `Rs ${a.toLocaleString('en-IN')}`])),
    }
    result = await decide(key, `Message:\n"""\n${text}\n"""`, questions)
    if (typeof result === 'string') return json({ error: result }, result === 'blocked' ? 422 : 503)
    const a = result.answers
    const out: ReadAnswers = { kind: choice(a.kind), cause: choice(a.cause), outcome: choice(a.outcome), reason: a.reason?.noul ?? 0.5, compensation: a.compensation?.noul ?? 0.5, asksForMoney: a.asksForMoney?.noul ?? 0 }
    const picked = amounts[Number(a.amount?.choice?.split('_')[1])]
    if (picked !== undefined) out.amount = { value: String(picked), sure: a.amount?.confidence ?? 0 }
    return json({ answers: out, usage: result.usage })
  }
  if (body?.op === 'step') {
    const options = body.options
    if (!Array.isArray(options) || options.length < 2 || options.some((o: unknown) => typeof o !== 'string' || !Object.hasOwn(STEPS, o))) return json({ error: 'bad_request' }, 400)
    if (typeof body.state !== 'object' || body.state === null) return json({ error: 'bad_request' }, 400)
    const state = Object.fromEntries(Object.entries(body.state).slice(0, 14).map(([k, v]) => [k.slice(0, 40), typeof v === 'string' ? v.slice(0, 40) : typeof v === 'number' ? v : Boolean(v)]))
    result = await decide(key, `Fraud recovery case so far:\n${JSON.stringify(state)}`, {
      next: { type: 'choice', instructions: 'What should the case worker do next for this fraud victim?', criteria: Object.fromEntries((options as Step[]).map((o) => [o, STEPS[o]])) },
    })
    if (typeof result === 'string') return json({ error: result }, 503)
    return json({ answers: choice(result.answers.next), usage: result.usage })
  }
  return json({ error: 'bad_request' }, 400)
}

// Vercel calls this. The tests and scripts use the same entry point.
export default { fetch: handle }
