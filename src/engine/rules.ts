// Every date, amount and rule in FiveDays comes from this file. No AI is used here.
// Dates are plain YYYY-MM-DD strings, and "today" is always passed in.

export type Cause = 'bank_fault' | 'third_party' | 'customer_negligence' | 'willing_payment'

export type Facts = {
  today: string
  fraudDate?: string
  lost?: number
  cause?: Cause
  /** undefined = not known yet, null = not reported */
  bankReportedOn?: string | null
  portalReportedOn?: string | null
  held?: number
  recovered?: number
  compensationPaid?: number
  compensatedBefore?: boolean
  replyOn?: string
}

export type Status = 'open' | 'borderline' | 'action' | 'unclear' | 'closed'
export type Source = { label: string; url: string }
export type Route = {
  id: 'reversal' | 'compensation' | 'held'
  title: string
  status: Status
  amount: number
  decidedBy: string
  why: string
  /** How the amount was worked out, shown to the user. */
  sum?: string
  sources: Source[]
}
export type Plan = {
  routes: Route[]
  total: number
  reportBy?: string
  borderlineDay?: string
  bankDecisionBy?: string
  ombudsmanBy?: string
  bankIsLate: boolean
  firNeeded?: 'maybe_not' | 'yes'
}

export const NEW_RULES_START = '2027-01-01'
const RBI_2026 = 'https://www.rbi.org.in/Scripts/NotificationUser.aspx?Id=13543&Mode=0'
const RBI_2017 = 'https://www.rbi.org.in/Scripts/NotificationUser.aspx?Id=11040&Mode=0'
const MHA = 'https://cdnbbsr.s3waas.gov.in/s3ec05e250c59336b505ed411d455abaa3/uploads/2026/06/2026061818.pdf'
export const rbi = (para: string): Source => ({ label: `RBI rule ${para}`, url: RBI_2026 })
const old2017: Source = { label: 'RBI 2017 circular', url: RBI_2017 }
const mha: Source = { label: 'Home Ministry procedure, section 11', url: MHA }

const DAY = 86_400_000
const toUtc = (iso: string) => Date.parse(`${iso}T00:00:00Z`)
export const addDays = (iso: string, days: number) => new Date(toUtc(iso) + days * DAY).toISOString().slice(0, 10)
export const daysBetween = (from: string, to: string) => Math.round((toUtc(to) - toUtc(from)) / DAY)

/** 76T: 85% of the net loss, at most 25,000, only if the gross loss is 50,000 or less. */
export function compensation(gross: number, recovered = 0): number {
  if (gross > 50_000) return 0
  const net = Math.max(0, gross - recovered)
  return Math.min(Math.floor((net * 85) / 100), 25_000)
}

/** 76T(3): what is still due when money is recovered after compensation was paid. */
export const dueAfterRecovery = (gross: number, recovered: number, paid: number) =>
  Math.max(0, recovered + compensation(gross, recovered) - paid)

/** Five calendar days. The rule does not say if the fraud day counts, so day 5 is "borderline". */
export function reportTiming(fraudDate: string, reportedOn: string): 'in_time' | 'borderline' | 'late' {
  const days = daysBetween(fraudDate, reportedOn)
  return days <= 4 ? 'in_time' : days === 5 ? 'borderline' : 'late'
}

function reversalRoute(f: Facts, left: number): Route {
  const base = { id: 'reversal' as const, title: 'Bank pays it back', decidedBy: 'Your bank decides' }
  if (f.fraudDate! < NEW_RULES_START)
    return f.cause === 'willing_payment'
      ? { ...base, status: 'unclear', amount: 0, why: 'You approved this payment yourself, so the bank refund rules may not cover it.', sources: [old2017] }
      : f.cause === 'customer_negligence'
        ? { ...base, status: 'closed', amount: 0, why: 'Under the 2017 rules, you bear the loss up to the time you told the bank.', sources: [old2017] }
        : { ...base, status: 'unclear', amount: 0, why: 'The 2017 rules apply. If neither side was at fault, telling the bank within 3 working days of its alert means you owe nothing.', sources: [old2017] }
  if (f.cause === 'bank_fault')
    return { ...base, status: 'open', amount: left, why: 'If the bank was at fault, you owe nothing.', sources: [rbi('76L')] }
  if (f.cause === 'third_party') {
    if (!f.bankReportedOn) return { ...base, status: 'action', amount: left, why: 'Tell your bank within 5 days to keep this route.', sources: [rbi('76M')] }
    const t = reportTiming(f.fraudDate!, f.bankReportedOn)
    if (t === 'late') return { ...base, status: 'unclear', amount: 0, why: "You told the bank after 5 days, so the bank's own policy decides.", sources: [rbi('76M')] }
    return { ...base, status: t === 'borderline' ? 'borderline' : 'open', amount: left, why: 'The leak was not your fault or the bank’s, and you told the bank in time.', sources: [rbi('76M')] }
  }
  if (f.cause === 'willing_payment')
    return { ...base, status: 'unclear', amount: 0, why: 'You approved this payment yourself, so the bank refund rules may not cover it.', sources: [rbi('76N')] }
  return { ...base, status: 'closed', amount: 0, why: 'When a customer shares an OTP or PIN, the bank does not have to pay back the full amount.', sources: [rbi('76N')] }
}

function compensationRoute(f: Facts, recovered: number): Route {
  let base: Pick<Route, 'title' | 'decidedBy' | 'sources' | 'sum'> & { id: 'compensation' } = { id: 'compensation', title: 'RBI small-loss compensation', decidedBy: 'Your bank decides', sources: [rbi('76T')] }
  const no = (why: string, status: Status = 'closed'): Route => ({ ...base, status, amount: 0, why })
  if (f.fraudDate! < NEW_RULES_START) return no('This only covers fraud from 1 January 2027.')
  if (f.cause === 'willing_payment') return no('You approved this payment yourself, so this may not cover it.', 'unclear')
  if (f.cause !== 'customer_negligence') return no('This is only for cases where the customer made a mistake.')
  if (f.lost! > 50_000) return no('The loss is above the ₹50,000 limit.')
  if (f.compensatedBefore) return no('It can only be paid once in a lifetime.')
  const paid = f.compensationPaid ?? 0
  const amount = paid ? Math.max(0, compensation(f.lost!, recovered) - paid) : compensation(f.lost!, recovered)
  const timing = (d?: string | null) => (d ? reportTiming(f.fraudDate!, d) : reportTiming(f.fraudDate!, f.today) === 'late' ? 'late' : 'missing')
  const both = [timing(f.bankReportedOn), timing(f.portalReportedOn)]
  if (both.includes('late')) return no('Both the bank and 1930 had to be told within 5 days.')
  if (!amount) return no(paid ? 'It has already been paid.' : 'All of the money is already on hold or returned.')
  if (!paid) {
    const inr = (n: number) => `₹${n.toLocaleString('en-IN')}`, net = f.lost! - recovered, full = Math.floor((net * 85) / 100)
    base = { ...base, sum: `${recovered ? `${inr(f.lost!)} lost − ${inr(recovered)} ${!f.recovered ? 'on hold' : f.recovered === recovered ? 'returned' : 'on hold or returned'} = ${inr(net)}. ` : ''}85% of ${inr(net)} = ${inr(full)}.${full > amount ? ` The limit is ${inr(amount)}.` : ''}` }
  }
  if (both.includes('missing')) return { ...base, status: 'action', amount, why: 'Report to both your bank and 1930 within 5 days to keep this route.' }
  if (both.includes('borderline')) return { ...base, status: 'borderline', amount, why: 'You reported on day 5. The rule is unclear about whether that counts.' }
  return { ...base, status: 'open', amount, why: 'A mistake like sharing an OTP can still be covered: 85% of what is left, up to ₹25,000.' }
}

function heldRoute(f: Facts, held: number): Route {
  const base = { id: 'held' as const, title: 'Money on hold', decidedBy: 'The police decide', sources: [mha] }
  if (!held) return { ...base, status: 'closed', amount: 0, why: 'No money has been put on hold yet. Check your 1930 complaint status.' }
  return {
    ...base, status: 'open', amount: held,
    why: held < 50_000
      ? 'This money was stopped before the scammer could take it. An FIR may not be needed below ₹50,000.'
      : 'This money was stopped before the scammer could take it. At this amount, expect to need an FIR.',
  }
}

export const isReady = (f: Facts) => Boolean(f.fraudDate && f.lost && f.cause && f.bankReportedOn !== undefined && f.portalReportedOn !== undefined)

export function makePlan(f: Facts): Plan {
  if (!f.fraudDate || !f.lost || !f.cause) throw new Error('makePlan needs a date, an amount and a cause')
  const recovered = Math.min(f.recovered ?? 0, f.lost)
  const held = Math.min(f.held ?? 0, f.lost - recovered)
  const back = recovered + held
  const routes = [reversalRoute(f, f.lost - back), compensationRoute(f, back), heldRoute(f, held)]
  const total = Math.min(f.lost - recovered, routes.reduce((sum, r) => sum + r.amount, 0))
  const bankDecisionBy = f.bankReportedOn ? addDays(f.bankReportedOn, f.fraudDate < NEW_RULES_START ? 90 : 45) : undefined
  return {
    routes, total,
    reportBy: addDays(f.fraudDate, 4),
    borderlineDay: addDays(f.fraudDate, 5),
    bankDecisionBy,
    ombudsmanBy: f.replyOn ? addDays(f.replyOn, 90) : undefined,
    bankIsLate: Boolean(bankDecisionBy && !f.replyOn && f.today > bankDecisionBy),
    firNeeded: held ? (held < 50_000 ? 'maybe_not' : 'yes') : undefined,
  }
}

export type ReplyCheck = { id: 'time' | 'reason' | 'compensation'; ok: boolean | null; label: string; source: Source }

/** What the bank's reply should contain. "null" means the AI was not sure. Only for fraud from 1 January 2027. */
export function checkReply(f: Facts, read: { reason: boolean | null; compensation: boolean | null }): ReplyCheck[] {
  if (!f.fraudDate || f.fraudDate < NEW_RULES_START || !f.replyOn) return []
  const out: ReplyCheck[] = []
  if (f.bankReportedOn) {
    const ok = daysBetween(f.bankReportedOn, f.replyOn) <= 45
    out.push({ id: 'time', ok, label: ok ? 'Replied within 45 days' : 'Took more than 45 days', source: rbi('76Q') })
  }
  out.push({ id: 'reason', ok: read.reason, label: read.reason === null ? 'Not sure if it gives a reason' : read.reason ? 'Gave a reason' : 'No reason given', source: rbi('76S') })
  if (f.cause === 'customer_negligence' && (f.lost ?? 0) <= 50_000)
    out.push({ id: 'compensation', ok: read.compensation, label: read.compensation === null ? 'Not sure if it mentions compensation' : read.compensation ? 'Mentions compensation' : 'Compensation not mentioned', source: rbi('76Q') })
  return out
}
