// Opens RBI's page and checks that the words we rely on are still there.
const PAGE = 'https://www.rbi.org.in/Scripts/NotificationUser.aspx?Id=13543&Mode=0'
const WORDS = ['85 per cent of the net loss amount', 'within five calendar days', 'details regarding the compensation mechanism']

export default {
  async fetch() {
    try {
      const res = await fetch(PAGE, { headers: { 'user-agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(9_000) })
      const text = (await res.text()).replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ')
      const found = WORDS.filter((w) => text.includes(w)).length
      return Response.json({ ok: res.ok && found === WORDS.length, reached: res.ok, found, of: WORDS.length }, { headers: { 'cache-control': 'public, s-maxage=1800' } })
    } catch { return Response.json({ ok: false, reached: false }, { headers: { 'cache-control': 'no-store' } }) }
  },
}
