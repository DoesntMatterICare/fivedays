// The same result in simple Hindi. Set wording, with numbers from the rules file.
import type { Case } from './agent.ts'
import { money, type Letter } from './letters.ts'

const din = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('hi-IN-u-nu-latn', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
const NEXT: Record<Letter['id'], string> = {
  complaint: 'अपने बैंक को नीचे दी गई शिकायत भेजें।', reply: 'अपने बैंक को नीचे दिया गया जवाब भेजें।',
  ombudsman: 'RBI लोकपाल को नीचे दी गई शिकायत भेजें। यह मुफ़्त है।', held: 'रोके गए पैसे वापस माँगने के लिए नीचे दिए गए कदम अपनाएँ।',
}
export function inHindi(c: Case, first?: Letter['id']): string[] {
  const p = c.plan!, of = (id: string) => p.routes.find((r) => r.id === id)!.amount, out: string[] = []
  if (p.bankIsLate) out.push('बैंक ने तय समय में जवाब नहीं दिया।')
  else if (c.reply?.outcome === 'rejected') out.push(c.facts.recovered ? `बैंक सिर्फ़ ${money(c.facts.recovered)} लौटा रहा है, लेकिन बात यहीं ख़त्म नहीं होती।` : 'बैंक ने मना कर दिया है, लेकिन बात यहीं ख़त्म नहीं होती।')
  out.push(p.total ? `आपको ${money(p.total)} तक ${c.facts.recovered ? 'और ' : ''}वापस मिल सकते हैं।` : 'अभी पैसा वापस पाने का कोई रास्ता खुला नहीं है। अपनी 1930 वाली शिकायत की स्थिति देखते रहें।')
  if (of('held')) out.push(`${money(of('held'))} रोक लिए गए हैं। इन्हें लौटाने का फ़ैसला पुलिस करेगी।`)
  if (of('compensation')) out.push(`${money(of('compensation'))} तक का मुआवज़ा मिल सकता है। इसका फ़ैसला आपका बैंक करेगा।`)
  if (of('reversal')) out.push(`${money(of('reversal'))} बैंक को लौटाने पड़ सकते हैं। इसका फ़ैसला आपका बैंक करेगा।`)
  if (p.routes.some((r) => r.status === 'action')) out.push(`${din(p.reportBy!)} तक अपने बैंक और 1930, दोनों को बताएँ।`)
  if (first) out.push(`अब यह करें: ${NEXT[first]}`)
  out.push('पैसा वापस पाने के लिए कोई फ़ीस नहीं लगती। अपना OTP या PIN किसी को न बताएँ।')
  return out
}
