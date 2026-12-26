// Finds facts in a message and hides personal details before anything goes to the AI.

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const num = (s: string) => Number(s.replace(/,/g, ''))

export function findAmounts(text: string): number[] {
  const found: number[] = []
  for (const m of text.matchAll(/(?:rs\.?|inr|₹)\s*(\d[\d,]*(?:\.\d{1,2})?)|(\d[\d,]*(?:\.\d{1,2})?)\s*(?:rupees|rupaye|rupee|rs)\b/gi)) found.push(num(m[1] ?? m[2]))
  for (const m of text.matchAll(/\b(\d+(?:\.\d+)?)\s*(k|hazaar|hazar|lakh)\b/gi)) found.push(Number(m[1]) * (/lakh/i.test(m[2]) ? 100_000 : 1_000))
  // People often leave out "Rs". Only then, accept 15,000 or a number next to a word such as "lost" or "chala gaya".
  if (!found.length) {
    for (const m of text.matchAll(/(?<![\d,.])(\d{1,2}(?:,\d{2})*,\d{3})(?![\d,])/g)) found.push(num(m[1]))
    for (const m of text.matchAll(/\b(?:lost|lose|losing|paid|sent|took|stole|taken|transferred)\s+(\d{3,7})\b(?!\s*(?:days?|hours?|times?))|\b(\d{3,7})\s+(?:(?:chal[aei]|kat|nikal|udd?)\s*(?:gay[aei])|gay[aei]|(?:was|were|is|has been|have been)?\s*(?:gone|debited|stolen|taken|deducted|lost))\b/gi)) found.push(num(m[1] ?? m[2]))
  }
  return [...new Set(found.filter((n) => n > 0))]
}

const iso = (y: number, m: number, d: number) => {
  const date = new Date(Date.UTC(y < 100 ? 2000 + y : y, m - 1, d))
  return date.getUTCMonth() === m - 1 ? date.toISOString().slice(0, 10) : undefined
}

export function findDates(text: string): string[] {
  const out: (string | undefined)[] = []
  for (const m of text.matchAll(/\b(\d{1,2})[-\s/]([a-z]{3})[a-z]*[-\s/,]*(\d{4}|\d{2})\b/gi)) {
    const month = MONTHS.indexOf(m[2].toLowerCase()) + 1
    if (month) out.push(iso(+m[3], month, +m[1]))
  }
  for (const m of text.matchAll(/\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})\b/g)) out.push(iso(+m[3], +m[2], +m[1]))
  return [...new Set(out.filter((d): d is string => Boolean(d)))]
}

export const findReference = (text: string) => text.match(/\b(?:ref|utr|rrn|txn)[a-z.:#\s]{0,12}(\d{10,16})\b/i)?.[1]
export const findComplaintNumber = (text: string) => text.match(/\b(3\d{13})\b/)?.[1]

/** Hides what we can detect. Amounts and dates must survive, because the AI needs them. */
export function hidePersonalDetails(text: string): { text: string; hidden: number } {
  let hidden = 0
  const swap = (label: string) => () => (hidden++, label)
  const out = text
    .replace(/[\w.+-]{2,}@[a-z][\w.-]*\b/gi, swap('[ID hidden]'))
    .replace(/\b(?:a\/c|acct|account)(\s*(?:no\.?|number|ending)?\s*:?\s*)[x*\d][x*\d\s-]{2,}\d\b/gi, swap('account [hidden]'))
    .replace(/(?:\+91[\s-]?)[6-9]\d{4}[\s-]?\d{5}\b/g, swap('[phone hidden]'))
    .replace(/\b(?:\d[ -]?){12,18}\d\b/g, swap('[number hidden]'))
    .replace(/\b\d{11,}\b/g, swap('[number hidden]'))
    .replace(/\b[6-9]\d{4}[\s-]?\d{5}\b/g, swap('[phone hidden]'))
    .replace(/\b\d{4,8}(\s*(?:is|-|:)\s*(?:your\s+|the\s+)?(?:[a-z]+\s+){0,2}(?:otp|pin|cvv|password|verification code))\b/gi, (_m, rest: string) => (hidden++, `[hidden]${rest}`))
    .replace(/\b(otp|pin|cvv|password)(\s*(?:is|was|:|-)?\s*)\d{3,8}\b/gi, (_m, w: string, mid: string) => (hidden++, `${w}${mid}[hidden]`))
  return { text: out, hidden }
}
