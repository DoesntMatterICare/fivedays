// Set wording, filled only with facts the user confirmed. No AI writes these.
import type { Case } from './agent.ts'
import { NEW_RULES_START, type Cause, type Facts } from './rules.ts'

export type Letter = { id: 'complaint' | 'reply' | 'ombudsman' | 'held'; title: string; hint: string; body: string; link?: { label: string; url: string } }
export const money = (n: number) => `₹${n.toLocaleString('en-IN')}`
export const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })

const story: Record<Cause, string> = {
  customer_negligence: 'I was deceived into sharing a code or my details with the fraudster. I did not intend to make this payment.',
  third_party: 'My details were stolen. I did not share any OTP, PIN or password.',
  bank_fault: "I believe this happened because of a failure on the bank's side.",
  willing_payment: 'I made this payment myself to someone who turned out to be a fraudster.',
}
const facts = (c: Case) => [
  `Amount: ${money(c.facts.lost!)}`, `Date: ${day(c.facts.fraudDate!)}`, `Transaction reference: ${c.reference ?? '[add from your bank SMS]'}`,
  `1930 / cybercrime.gov.in complaint number: ${c.complaintNumber ?? '[add your number]'}`,
].map((l) => `- ${l}`).join('\n')
const sign = '\n\nName: [your name]\nAccount: [last 4 digits only]\nPhone: [your phone]'

export function letterFor(c: Case): Letter {
  const f = c.facts, plan = c.plan!, isNew = f.fraudDate! >= NEW_RULES_START
  const comp = plan.routes.find((r) => r.id === 'compensation')!
  const mayCompensate = comp.amount > 0

  if (plan.bankIsLate || (c.reply?.outcome === 'rejected' && !mayCompensate))
    return {
      id: 'ombudsman', title: 'Complaint to the RBI Ombudsman', hint: 'Free. File it on the RBI website.', link: { label: 'Open the RBI complaint website', url: 'https://cms.rbi.org.in' },
      body: `Subject: ${plan.bankIsLate ? 'No reply from my bank to a fraud complaint' : 'Fraud complaint rejected by my bank'}\n\n${facts(c)}\n- Complaint made to the bank: ${f.bankReportedOn ? day(f.bankReportedOn) : '[date]'}\n${plan.bankIsLate ? `- The bank's time limit ended on ${day(plan.bankDecisionBy!)}. I have not received a decision.` : `- The bank ${f.recovered ? `agreed to return only ${money(f.recovered)}` : 'rejected my complaint'} on ${day(f.replyOn!)}.`}\n\n${story[f.cause!]}\n\nI request the Ombudsman to look at my complaint and direct the bank to give a proper decision.${mayCompensate ? ' I also request that my case be considered for compensation under paragraph 76T.' : ''}${sign}`,
    }
  if (c.reply?.outcome === 'rejected') {
    const missing = c.checks?.find((x) => x.id === 'compensation')?.ok === false, noReason = c.checks?.find((x) => x.id === 'reason')?.ok === false
    const asks = ['Examine my complaint for compensation under paragraph 76T.', 'Send me the application form (Annex II).', 'If you think I am not eligible, tell me why in writing.', ...(noReason ? ['Tell me the reason my claim was rejected, as paragraph 76S requires.'] : [])]
    return {
      id: 'reply', title: 'Reply to your bank', hint: 'Send this to the same address you complained to.',
      body: `Subject: Please review my rejected fraud complaint\n\n${f.recovered ? `You replied on ${day(f.replyOn!)} and are returning ${money(f.recovered)} of the ${money(f.lost!)} I lost.` : `You rejected my complaint on ${day(f.replyOn!)}.`}\n\n${facts(c)}\n\n${story[f.cause!]}\n\nRBI's directions on customer liability include compensation for small losses, even when the customer made a mistake (paragraph 76T).${missing ? ' Your reply does not mention this. Paragraph 76Q says the reply should include these details in eligible cases.' : ''}\n\nI reported the fraud to you on ${f.bankReportedOn ? day(f.bankReportedOn) : '[date]'}${f.portalReportedOn ? ` and to 1930 on ${day(f.portalReportedOn)}` : ''}.\n\nPlease:\n${asks.map((a, i) => `${i + 1}. ${a}`).join('\n')}\n\nIf this is not resolved, I may approach the RBI Ombudsman.${sign}`,
    }
  }
  const asks = isNew
    ? ['Block any further payments and secure my account.', 'Ask the receiving bank to hold any money that is left.', `Decide my complaint and reply in writing within 45 days${plan.bankDecisionBy ? `, by ${day(plan.bankDecisionBy)}` : ''} (paragraph 76Q).`, ...(mayCompensate ? ['If you decide paragraph 76N applies, tell me about compensation under 76T and send me the form.'] : [])]
    : ['Block any further payments and secure my account.', 'Ask the receiving bank to hold any money that is left.', 'Give me a complaint number and a written reply.']
  return {
    id: 'complaint', title: 'Complaint to your bank', hint: f.bankReportedOn ? 'You already told them. Send this so it is in writing.' : 'Send this today.',
    body: `Subject: Fraud complaint for ${money(f.lost!)} on ${day(f.fraudDate!)}\n\nI am reporting a fraudulent transaction from my account.\n\n${facts(c)}\n\n${story[f.cause!]}\n\nPlease:\n${asks.map((a, i) => `${i + 1}. ${a}`).join('\n')}${sign}`,
  }
}

export function heldSteps(f: Facts, complaintNumber?: string): Letter {
  return {
    id: 'held', title: 'Get back the money on hold', hint: 'Free. You do this yourself on the government website.', link: { label: 'Open the Money Restoration website', url: 'https://mrm-ncrp.mha.gov.in' },
    body: [
      `1. Open the Money Restoration website and log in with your complaint number${complaintNumber ? ` (${complaintNumber})` : ''}.`,
      '2. It sends an OTP to your phone. Type it only on that website. Never tell it to a caller.',
      '3. Keep your PAN card and bank account details ready.',
      `4. Ask for the ${money(f.held!)} on hold to be returned.`,
      f.held! < 50_000 ? '5. The police check your request. Below ₹50,000, an FIR may not be needed.' : '5. The police check your request. At this amount, expect to need an FIR.',
      '6. You sign an indemnity bond. That is a promise to return the money if a court later says so.',
      '', 'The police decide, so there is no fixed date.',
    ].join('\n'),
  }
}
