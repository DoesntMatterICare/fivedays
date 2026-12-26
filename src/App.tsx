import { useEffect, useId, useRef, useState, type CSSProperties } from 'react'
import { add, answer, beforeReply, KINDS, moveTo, newCase, onNewRules, receive, type Brain, type Case } from './engine/agent.ts'
import { addDays, type Route } from './engine/rules.ts'
import { flushSync } from 'react-dom'
import { day, money, type Letter } from './engine/letters.ts'
import { inHindi } from './engine/hindi.ts'
import { captured, live, recorded, recording } from './brains.ts'
import { ASHA, BANK_REPLIES, FROM_NAME, MEENA, type From, type Sample } from './samples.ts'

type Item = { from: From; text: string; today: string }
type Mode = { sample?: Sample; brain: Brain; label: 'Recorded run' | 'Live AI' }
const todayInIndia = () => new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10)
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches

/** Moves the page smoothly from one step to the next. A new step cuts the old move short, and clicks work throughout. */
function glide(change: () => void, toTop = false) {
  // The scroll happens inside the move. A separate smooth scroll would be cut off halfway.
  const go = () => { flushSync(change); if (toTop) scrollTo(0, 0) }
  if (!document.startViewTransition || document.hidden || calm()) return go()
  const t = document.startViewTransition(go), skipped = () => {}
  t.ready.catch(skipped); t.finished.catch(skipped)
}
/** What is on screen. The page only moves when this changes, not for every line in the log. */
const scene = (c: Case | null) => c && JSON.stringify([c.question?.id, c.plan?.total, c.plan?.bankIsLate, c.reply?.outcome, c.checks?.length, c.letters.map((l) => l.id), c.closed, c.warning, c.note])

export function App() {
  const [c, setC] = useState<Case | null>(null)
  const [thread, setThread] = useState<Item[]>([])
  const [mode, setMode] = useState<Mode>({ brain: live, label: 'Live AI' })
  const [busy, setBusy] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [trouble, setTrouble] = useState('')
  const runId = useRef(0)
  const latest = useRef<Case | null>(null)
  const put = (next: Case) => {
    const moved = scene(next) !== scene(latest.current); latest.current = next
    // Reads the newest case when it runs, so a late move can never bring back an old one.
    if (moved) glide(() => setC(latest.current)); else setC(next)
  }

  useEffect(() => { if (import.meta.env.DEV) Object.assign(window, { captured }) }, [])

  async function send(text: string, from: From, today: string, brain: Brain, id: number, toTop = from === 'bank') {
    const base = from === 'bank' && latest.current ? beforeReply(latest.current) : latest.current ?? newCase(today)
    const show = (n: Case) => { if (id === runId.current) put(n) }
    setTrouble(''); setBusy(true)
    glide(() => { if (id === runId.current) setThread((t) => [...t, { from, text, today }]) }, toTop)
    const start = { ...base, facts: { ...base.facts, today } }
    try { const n = await receive(start, text, brain, show, from === 'bank'); if (id === runId.current) put(n) }
    catch (e) {
      if (id !== runId.current) return
      const why = (e as Error).message
      setTrouble(why === 'blocked' ? 'The AI would not read this message.' : why === 'setup' ? 'The AI is not connected yet.' : from === 'bank' ? 'The AI is busy, so this is a simpler check without it.' : 'The AI is busy right now. Try again, or carry on without it below.')
      put({ ...start, pendingText: text, question: { id: 'kind', text: 'What is this message?', why: 'You can carry on without the AI. Pick one:', options: KINDS } })
      if (from === 'bank') { const n = await answer(latest.current!, 'bank_reply', brain, show); if (id === runId.current) put(n); return }
      throw e
    } finally { if (id === runId.current) setBusy(false) }
  }
  async function reply(value: string, brain = mode.brain, id = runId.current) {
    if (!latest.current) return
    setBusy(true)
    const n = await answer(latest.current, value, brain, (x) => { if (id === runId.current) put(x) })
    if (id === runId.current) { put(n); setBusy(false) }
  }
  const reset = () => { runId.current++; latest.current = null; setC(null); setThread([]); setBusy(false); setPlaying(false); setTrouble(''); scrollTo(0, 0) }

  async function play(sample: Sample, brain: Brain, upTo = sample.messages.length, pace = 2000) {
    reset()
    const id = runId.current
    setMode({ sample, brain, label: brain === recorded ? 'Recorded run' : 'Live AI' })
    put(newCase(sample.start)); setPlaying(true)
    try {
      for (const [i, m] of sample.messages.slice(0, upTo).entries()) {
        if (i) await wait(calm() ? 400 : pace)
        if (id !== runId.current) return
        await send(m.text, m.from, m.today, brain, id)
        for (let q = latest.current?.question; q; q = latest.current?.question) {
          if (q.id === 'cause' && sample.messages[i + 1]?.answers === 'cause') break
          const a = sample.replies[q.id]
          if (!a) return
          await wait(calm() ? 400 : pace)
          if (id !== runId.current) return
          await reply(a, brain, id)
        }
      }
    } catch { /* the screen already shows what to do */ } finally { if (id === runId.current) setPlaying(false) }
  }
  // From here on the AI is called for real, so the log says where the recording ends.
  const goLive = (wasRecorded = mode.brain === recorded) => {
    if (wasRecorded && latest.current) put(add(latest.current, 'Code', 'The steps above are a recorded run. From here the AI is live.'))
    setMode((m) => ({ ...(latest.current ? m : {}), brain: live, label: 'Live AI' }))
  }
  const beTheBank = () => { const done = play(ASHA, recording ? recorded : live, 3, 250), id = runId.current; void done.then(() => { if (id === runId.current) goLive(Boolean(recording)) }) }
  const paste = (text: string) => { goLive(); send(text, 'you', c?.facts.today ?? todayInIndia(), live, runId.current, true).catch(() => {}) }

  return (
    <>
      <a className="skip" href="#main">Skip to the main part</a>
      <header className="top"><div className="wrap">
        <button className="logo" onClick={reset} aria-label="FiveDays, back to start"><b>5</b> FiveDays</button>
        <span className="free"><span className="long">Official recovery is free. </span>We never ask for money, an OTP or a PIN.</span>
      </div></header>
      {!c ? <Start onWatch={() => play(ASHA, recording ? recorded : live)} onBank={beTheBank} onMeena={() => play(MEENA, recording ? recorded : live)} onPaste={paste} />
        : <CaseView {...{ c, thread, mode, busy, playing, trouble, reset }} onAnswer={(v) => { if (!playing) goLive(); reply(v, playing ? mode.brain : live) }}
            onPaste={paste} onRestart={(b) => mode.sample && play(mode.sample, b)}
            onBank={(text) => { const id = runId.current; goLive(); send(text, 'bank', '2027-01-20', live, id).catch(() => {}) }}
            onSilence={async () => { goLive(); const id = runId.current, now = beforeReply(latest.current!); glide(() => setThread((t) => t.filter((x) => x.from !== 'bank')), true); setBusy(true); const n = await moveTo(now, addDays(now.plan!.bankDecisionBy!, 1), live, put); if (id === runId.current) { put(n); setBusy(false) } }} />}
      <footer><div className="wrap">
        <p>FiveDays is a hackathon demo, not legal advice. It is not linked to RBI, any bank or the government. Banks and the police make the final decision.</p>
        <p>Messages are read by Google's Gemini AI. On the free plan, Google may use them to improve its products, so please use made-up messages.</p>
      </div></footer>
    </>
  )
}

const EXAMPLES = [
  { label: "A bank's rejection", text: 'Dear Customer, we have examined your complaint for Rs 35,000. The payment was authenticated with your PIN, so your claim is rejected.' },
  { label: 'A story in Hinglish', text: 'Mera 45000 chala gaya. KYC ke naam pe call aaya tha aur maine OTP bata diya.' },
  { label: 'A fake refund call', text: 'Sir, I am calling from RBI. Your refund of Rs 50,000 is approved. Pay Rs 999 to release it today.' },
]
const MHA = 'https://cdnbbsr.s3waas.gov.in/s3ec05e250c59336b505ed411d455abaa3/uploads/2026/06/2026061818.pdf'

function Start({ onWatch, onBank, onMeena, onPaste }: { onWatch(): void; onBank(): void; onMeena(): void; onPaste(t: string): void }) {
  return (
    <main id="main">
      <section className="hero"><div className="wrap">
        <div className="pitch">
          <h1>The bank said no. <em>Is that the end?</em></h1>
          <p className="lead">FiveDays is an AI agent for fraud victims in India. It checks the bank's reply against RBI's rules and shows what you may still get back.</p>
          <div className="row">
            <button className="btn gold" onClick={onWatch}>Watch Asha's case <small>15 seconds</small></button>
            <button className="btn ghost" onClick={onBank}>You be the bank</button>
          </div>
          <p className="aside">Asha is made up. Her case is set in January 2027, when RBI's new rules begin. <button className="sample" onClick={onMeena}>See Meena's case, which works today</button></p>
        </div>
        <figure className="proof" aria-label="Example: the bank rejected a claim for ₹20,000. Its reply came in time and gave a reason, but did not mention compensation. Asha may still get up to ₹18,200.">
          <div className="sheet" aria-hidden><Head name="DemoBank" date="20 January 2027" /><p>As the OTP was shared by you, your claim for ₹20,000 is rejected.</p><span className="stamp">Rejected</span>
            <ul className="found"><li><i><Icon name="yes" /></i>Replied in time</li><li><i><Icon name="yes" /></i>Gave a reason</li><li className="miss"><i><Icon name="no" /></i>Compensation not mentioned</li></ul></div>
          <div className="stub" aria-hidden><span>She may still get up to</span><b>₹18,200</b></div>
        </figure>
      </div></section>
      <section className="stat wrap">
        <h2>The money gets stopped. It rarely comes back.</h2>
        <div className="scale" aria-hidden><i /></div>
        <p className="ends"><b>₹167 crore returned to victims</b><span>₹7,647 crore stopped before criminals got it</span></p>
        <p className="quiet">India's fraud reporting system, April 2021 to November 2025. The bar is to scale. <a href={MHA} target="_blank" rel="noreferrer">Home Ministry, section 2</a></p>
      </section>
      <section className="try"><div className="wrap">
        <div><h2>Try your own message</h2><p>Paste a bank SMS, a message about money on hold, or the bank's reply. The agent works out the rest.</p>
          <p className="quiet">Demo for adults 18+. Use made-up messages, not real bank details.</p></div>
        <Paste onPaste={onPaste} label="Your message" button="Check this message" examples={EXAMPLES} />
      </div></section>
    </main>
  )
}
const Head = ({ name, date }: { name: string; date: string }) => <p className="lh"><b>{name}</b><span>{date}</span></p>

function Paste({ onPaste, label, button, disabled, rows = 4, examples }: { onPaste(t: string): void; label: string; button: string; disabled?: boolean; rows?: number; examples?: { label: string; text: string }[] }) {
  const [text, setText] = useState(''), [empty, setEmpty] = useState(false), box = useRef<HTMLTextAreaElement>(null), id = useId()
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (text.trim()) { onPaste(text.trim()); setText('') } else { setEmpty(true); box.current?.focus() } }}>
      <label htmlFor={id}>{label}</label>
      <textarea id={id} ref={box} rows={rows} maxLength={1500} value={text} aria-invalid={empty} aria-describedby={empty ? `${id}e` : undefined} onChange={(e) => { setText(e.target.value); setEmpty(false) }} />
      {empty && <p className="error" id={`${id}e`} role="alert">Paste or type a message first.</p>}
      {examples && <div className="chips"><span className="quiet">Or tap an example:</span>{examples.map((x) => <button type="button" key={x.label} className="chip" onClick={() => { setText(x.text); setEmpty(false) }}>{x.label}</button>)}</div>}
      <button className="btn main" disabled={disabled}>{button}</button>
    </form>
  )
}

const KIND_FROM: Record<string, From> = { bank_alert: 'sms', story: 'you', hold_notice: 'hold', bank_reply: 'bank' }
type CaseProps = { c: Case; thread: Item[]; mode: Mode; busy: boolean; playing: boolean; trouble: string; reset(): void; onAnswer(v: string): void; onPaste(t: string): void; onRestart(b: Brain): void; onBank(t: string): void; onSilence(): void }
function CaseView({ c, thread, mode, busy, playing, trouble, reset, onAnswer, onPaste, onRestart, onBank, onSilence }: CaseProps) {
  const shown = thread.at(-1), asha = mode.sample?.id === 'asha', replied = thread.some((t) => t.from === 'bank')
  const replaced = thread.some((t) => t.from === 'bank' && t.text !== mode.sample?.messages.at(-1)?.text)
  // A pasted message gets its label from what the AI found it to be.
  const last = shown && !mode.sample && c.lastKind && !c.pendingText ? { ...shown, from: KIND_FROM[c.lastKind] ?? shown.from } : shown
  const title = useRef<HTMLHeadingElement>(null)
  useEffect(() => { title.current?.focus({ preventScroll: true }) }, [])
  // During a sample, show which answer is picked. "How did it happen?" is answered by the next message instead.
  const picked = c.question && c.question.id !== 'cause' ? c.question.options?.find((o) => o.id === mode.sample?.replies[c.question!.id])?.label : undefined
  const canBeBank = asha && !playing && Boolean(c.plan) && !c.question
  // Nobody has replied yet, so the reply box is the next thing to do.
  const deskFirst = canBeBank && !replied && !c.plan?.bankIsLate
  // The button you just used is gone after each step. Move keyboard and screen reader users to what replaced it.
  useEffect(() => {
    const at = document.activeElement
    if (busy || playing || (at !== document.body && at !== title.current && !at?.closest('.desk'))) return
    const next = document.querySelector<HTMLElement>('#ans') ?? document.querySelector<HTMLElement>('.ask h2, .stop h2, .good h2, .late h2, .desk.first h2, .result')
    next?.focus({ preventScroll: true })
    const card = next?.closest('section'), top = card?.getBoundingClientRect().top ?? 0
    if (top < 0 || top > innerHeight * .7) card?.scrollIntoView()
  }, [busy, playing, c.question?.id])
  const toDesk = () => { const box = document.querySelector<HTMLElement>('.desk textarea'); box?.closest('section')?.scrollIntoView({ behavior: calm() ? 'auto' : 'smooth', block: 'center' }); box?.focus({ preventScroll: true }) }
  const desk = canBeBank && <section className={`card desk ${deskFirst ? 'first' : ''}`} inert={busy}><div>
      <h2 tabIndex={-1}>{replied ? 'Now you be the bank' : 'You be the bank'}</h2>
      <p>Asha asked for her {money(20_000)} back. What do you say? The agent reads your reply live.</p>
      <div className="chips">{BANK_REPLIES.map((r) => <button key={r.label} className="chip" onClick={() => onBank(r.text)}>{r.label}</button>)}
        <button className="chip" onClick={onSilence}>Never reply</button></div></div>
      <Paste onPaste={onBank} label="Or write your own reply" button="Send to Asha" rows={3} />
    </section>
  return (
    <main id="main" className="wrap case" aria-busy={busy || playing}>
      <div className="head">
        <h1 ref={title} tabIndex={-1}>{mode.sample ? `${mode.sample.name}'s case` : 'Your case'}</h1>
        <p className="tags"><span className={`tag ${mode.label === 'Live AI' && !trouble ? 'live' : ''}`}>{trouble ? 'Without AI' : mode.label}</span>
          {(mode.sample?.simulated || c.testDate) && <span className="tag sim">Simulated: {day(c.facts.today)}</span>}</p>
        <div className="acts">{mode.sample && !playing && <button className="link" onClick={() => onRestart(live)}>Run it live</button>}
          <button className="link" onClick={reset}>Start over</button></div>
      </div>
      {mode.sample && <Timeline sample={mode.sample} thread={thread} playing={playing} late={Boolean(c.plan?.bankIsLate)} />}
      <div className="cols">
        <Log c={c} busy={busy} name={mode.sample?.name} />
        <div className="left">
          {trouble && <div className="notice" role="alert"><p>{trouble}</p>{c.pendingText && <button className="btn" onClick={() => onPaste(c.pendingText!)}>Try the AI again</button>}</div>}
          {c.warning && <section className="card stop" role="alert"><h2 tabIndex={-1}>Stop. Don't pay.</h2><p>{c.warning}</p></section>}
          {c.closed && <section className="card good"><h2 tabIndex={-1}>The bank is paying it back</h2><p>Check that the full {money(c.facts.lost ?? 0)} reaches your account. Keep the reply until it does.{c.facts.held ? ' You don’t need to ask for the money on hold as well.' : ''}</p></section>}
          {c.question && !playing && <Ask c={c} onAnswer={onAnswer} busy={busy} />}
          {c.question && playing && <section className="card ask"><h2>{c.question.text}</h2>{picked && <p className="picked"><b>{mode.sample!.name}</b>{picked}</p>}</section>}
          {c.plan?.bankIsLate && !c.closed && <section className="card late"><h2 tabIndex={-1}>The bank ran out of time</h2><p>It had to decide by {day(c.plan.bankDecisionBy!)}. You can now complain to the RBI Ombudsman, free of charge.</p></section>}
          {!c.plan && !c.question && !c.warning && !c.note && busy && <div className="card ghost" aria-hidden><i /><i /><i /></div>}
          {deskFirst && desk}
          {c.plan && !c.closed && <Result c={c} />}
          {canBeBank && c.reply?.outcome === 'rejected' && !replaced && <p className="turn"><span><b>Your turn.</b> Write the bank's reply and see what the agent does.</span><button className="btn" onClick={toDesk}>Be the bank</button></p>}
          {last && !(c.plan && last.from !== 'bank') && <Message item={last} c={c} busy={busy} sample={Boolean(mode.sample)} />}
          {c.note && <p className="notice">{c.note}</p>}
          {!c.closed && !c.warning && c.letters.length > 0 && <Letters letters={ordered(c)} />}
          {!deskFirst && desk}
          {!playing && !asha && !c.question && !c.closed && <section className="card"><h2>Got another message?</h2><Paste onPaste={onPaste} disabled={busy} label="Paste it here and the plan will update" button="Update my plan" rows={3} /></section>}
          {c.plan && !c.closed && <Routes c={c} />}
        </div>
      </div>
    </main>
  )
}

function Ask({ c, onAnswer, busy }: { c: Case; onAnswer(v: string): void; busy: boolean }) {
  const q = c.question!, [value, setValue] = useState(''), [error, setError] = useState(''), [chosen, setChosen] = useState(''), box = useRef<HTMLInputElement>(null)
  // The agent sends the same question back when a date can't be right.
  const refused = /Please check/.test(q.why ?? '') ? q.why! : '', problem = error || (value ? '' : refused)
  useEffect(() => { setValue(''); setError(''); setChosen(''); if (refused) box.current?.focus() }, [q])
  const submit = () => {
    const n = Number(value.replace(/[^\d.]/g, ''))
    const wrong = q.input === 'amount' ? (n > 0 ? '' : 'Type the amount in rupees, like 20000.') : value ? '' : 'Pick a date first.'
    setError(wrong); if (wrong) box.current?.focus(); else onAnswer(value)
  }
  return (
    <section className="card ask">
      <h2 tabIndex={-1}>{q.text}</h2>
      {q.input && <form noValidate onSubmit={(e) => { e.preventDefault(); submit() }}>
        <label className="sr" htmlFor="ans">{q.text}</label>
        <input id="ans" ref={box} autoFocus type={q.input === 'date' ? 'date' : 'text'} inputMode={q.input === 'amount' ? 'numeric' : undefined} max={c.facts.today} placeholder={q.input === 'amount' ? '₹20,000' : undefined} value={value} aria-invalid={Boolean(problem)} aria-describedby="help" onChange={(e) => { setValue(e.target.value); setError('') }} />
        {problem && <p className="error" id="help" role="alert">{problem}</p>}
        <button className="btn main" disabled={busy}>Continue</button></form>}
      {q.options?.map((o) => <button key={o.id} className={`btn wide ${chosen === o.id ? 'chosen' : ''}`} aria-pressed={chosen === o.id} disabled={busy} onClick={() => { setChosen(o.id); onAnswer(o.id) }}>{o.label}{chosen === o.id && <Icon name="yes" />}</button>)}
      {q.why && !refused && <p className="quiet" id={problem ? undefined : 'help'}>{q.why}</p>}
    </section>
  )
}

const PATHS = { yes: 'M5 12.5l4.5 4.5L19 7.5', no: 'M7 7l10 10M17 7L7 17', unsure: 'M9 9.2a3 3 0 1 1 4.4 2.7c-.9.5-1.4 1-1.4 2.1M12 17.6v.1' }
const Icon = ({ name }: { name: keyof typeof PATHS }) => <svg className="icon" viewBox="0 0 24 24" aria-hidden><path d={PATHS[name]} /></svg>

/** Opens on hover, focus or tap. Escape closes it. */
function Tip({ about, children }: { about: string; children: string }) {
  const id = useId(), [open, setOpen] = useState(false), byTouch = useRef(false)
  return (
    <span className="tip" onPointerEnter={(e) => { byTouch.current = e.pointerType !== 'mouse'; if (!byTouch.current) setOpen(true) }} onPointerLeave={(e) => { if (e.pointerType === 'mouse') setOpen(false) }}>
      <button type="button" aria-label={`About: ${about}`} aria-describedby={open ? id : undefined} onFocus={(e) => { if (e.target.matches(':focus-visible')) setOpen(true) }} onBlur={() => setOpen(false)} onKeyDown={(e) => { if (e.key === 'Escape') setOpen(false) }} onClick={() => { if (byTouch.current) setOpen(!open) }}>?</button>
      {open && <span role="tooltip" id={id}>{children}</span>}
    </span>
  )
}
const RULE: Record<string, string> = {
  time: 'RBI rule 76Q: the bank should decide within 45 days of your complaint, or 60 days if the payment went abroad.',
  reason: 'RBI rule 76S: when a bank rejects a complaint, it should tell you the reason.',
  compensation: 'RBI rule 76Q: when a customer made a mistake and the loss may qualify, the reply should explain the compensation.',
}

function useCount(to: number) {
  const [n, setN] = useState(to), from = useRef(0)
  useEffect(() => {
    if (calm() || document.hidden) { setN(to); from.current = to; return }
    const a = from.current, t0 = performance.now(); let raf = 0
    const tick = (t: number) => { const p = Math.min(1, (t - t0) / 700), v = Math.round(a + (to - a) * (1 - (1 - p) ** 3)); setN(v); from.current = v; if (p < 1) raf = requestAnimationFrame(tick) }
    raf = requestAnimationFrame(tick); return () => cancelAnimationFrame(raf)
  }, [to])
  return n
}

function Result({ c }: { c: Case }) {
  const p = c.plan!, lost = c.facts.lost!, n = useCount(p.total), parts = p.routes.filter((r) => r.amount > 0), rejected = c.reply?.outcome === 'rejected'
  const next = p.routes.some((r) => r.status === 'action')
  return (
    <section className="result" tabIndex={-1} aria-label="What you may get back"><div>
      {rejected && <p className="said">The bank said <b>{money(c.facts.recovered ?? 0)}</b></p>}
      {p.total > 0 ? <><p className="may">{rejected ? c.facts.recovered ? 'You may get up to this much more' : 'You may still get up to' : 'You may get back up to'}</p><p className="big" style={{ '--len': money(p.total).length } as CSSProperties}><span aria-hidden>{money(n)}</span><span className="sr" role="status">{money(p.total)}</span></p><p className="of">of the {money(lost)} you lost</p></>
        : <><p className="big small" role="status">No clear claim right now</p><p className="of">You lost {money(lost)}</p></>}
      </div>
      {!p.total && <ul className="whynot">{p.routes.map((r) => <li key={r.id}><b>{r.title}</b>{r.why}</li>)}<li><b>What can change this</b>If you get a message that money is on hold, paste it below.</li></ul>}
      {parts.length > 0 && <div>
        <div className="split" aria-hidden>{parts.map((r) => <i key={r.id} className={r.id} style={{ flexGrow: r.amount }} />)}{p.total < lost && <i className="rest" style={{ flexGrow: lost - p.total }} />}</div>
        <ul className="parts">{parts.map((r) => <li key={r.id}><i className={r.id} /><b>{money(r.amount)}</b><span>{r.title}<small>{r.decidedBy}</small></span></li>)}</ul></div>}
      {next && <p className="due">Report to your bank and call 1930 by <b>{day(p.reportBy!)}</b></p>}
      <Hindi c={c} />
    </section>
  )
}

function Hindi({ c }: { c: Case }) {
  const [open, setOpen] = useState(false), [voice, setVoice] = useState<SpeechSynthesisVoice>()
  const lines = inHindi(c, ordered(c)[0]?.id)
  useEffect(() => {
    const synth = window.speechSynthesis; if (!synth) return
    const find = () => setVoice(synth.getVoices().find((v) => v.lang.toLowerCase().startsWith('hi')))
    find(); synth.addEventListener?.('voiceschanged', find)
    return () => { synth.cancel(); synth.removeEventListener?.('voiceschanged', find) }
  }, [])
  const speak = () => { const u = new SpeechSynthesisUtterance(lines.join(' ')); u.lang = 'hi-IN'; u.voice = voice!; u.rate = 0.9; speechSynthesis.cancel(); speechSynthesis.speak(u) }
  return (
    <div className="hindi"><button className="pill" aria-expanded={open} onClick={() => setOpen(!open)} lang="hi">{open ? 'बंद करें' : 'हिंदी में पढ़ें'}</button>
      {open && voice && <button className="pill" onClick={speak} lang="hi">सुनें</button>}
      {open && <div lang="hi">{lines.map((l) => <p key={l}>{l}</p>)}</div>}</div>
  )
}

function Timeline({ sample, thread, playing, late }: { sample: Sample; thread: Item[]; playing: boolean; late: boolean }) {
  const mine = thread.filter((t) => t.from === 'bank').at(-1), short = (iso: string) => day(iso).replace(/ \d{4}$/, '')
  const steps = sample.messages.map((m, i) => {
    const last = m.from === 'bank' && i === sample.messages.length - 1
    if (last && late) return { date: 'Day 46', text: 'The bank never replied', state: 'here' }
    if (last && mine && mine.text !== m.text) return { date: short(m.today), text: 'You replied as the bank', state: 'here' }
    if (last && !mine && !playing) return { date: short(m.today), text: 'You decide the reply', state: 'ahead' }
    return { date: short(m.today), text: m.caption, state: i < thread.length - 1 || (late && i < sample.messages.length - 1) ? 'done' : i === thread.length - 1 ? 'here' : 'ahead' }
  })
  const at = Math.max(0, steps.findLastIndex((x) => x.state === 'here'))
  return (
    <div className="time">
      <p className="step"><b>Step {at + 1} of {steps.length}</b> {steps[at].date}: {steps[at].text}</p>
      <ol>{steps.map((x, i) => <li key={i} className={x.state} aria-current={x.state === 'here' ? 'step' : undefined}><b>{x.date}</b><span>{x.text}</span></li>)}</ol>
    </div>
  )
}

function Message({ item, c, busy, sample }: { item: Item; c: Case; busy: boolean; sample: boolean }) {
  const checks = item.from === 'bank' ? c.checks : undefined, bank = item.from === 'bank'
  return (
    <section className={`msg ${item.from}`}>
      <h2>{item.from === 'you' && !sample ? 'Your message' : FROM_NAME[item.from]}</h2>
      {bank ? <div className="sheet"><Head name={sample ? 'DemoBank' : 'Your bank'} date={day(c.facts.replyOn ?? item.today)} /><p>{item.text}</p>{c.reply?.outcome === 'rejected' && !c.facts.recovered && <span className="stamp" aria-hidden>Rejected</span>}</div>
        : <p className="bubble">{item.text}</p>}
      {busy && bank && !checks?.length && <div className="ghost rows" aria-hidden><i /><i /><i /></div>}
      {checks && checks.length > 0 && <ul className="checks">{checks.map((x) => <li key={x.id} className={x.ok === null ? 'unsure' : x.ok ? 'yes' : 'no'}>
        <b><Icon name={x.ok === null ? 'unsure' : x.ok ? 'yes' : 'no'} /></b><span>{x.label}</span><Tip about={x.label}>{RULE[x.id]}</Tip></li>)}</ul>}
      {checks?.some((x) => x.id === 'compensation' && x.ok === false) && <p className="tell">In eligible cases, RBI says the reply should include this. Your letter below asks for it. <a href={checks[0].source.url} target="_blank" rel="noreferrer">Read RBI's rules</a></p>}
    </section>
  )
}

/** If the money on hold is the only money available, that comes first. */
const ordered = (c: Case) => (c.plan?.routes.every((r) => r.id === 'held' ? r.amount > 0 : r.amount === 0) ? [...c.letters].sort((a, b) => Number(b.id === 'held') - Number(a.id === 'held')) : c.letters)

function Letters({ letters }: { letters: Letter[] }) {
  const [open, setOpen] = useState<string>(letters[0].id), [copied, setCopied] = useState('')
  const top = letters[0].id
  useEffect(() => setOpen(top), [top])
  const copy = async (l: Letter) => { try { await navigator.clipboard.writeText(l.body); setCopied(l.id); setTimeout(() => setCopied(''), 2000) } catch { setOpen(l.id) } }
  return (
    <section className="next">
      <h2>Do this next</h2>
      {letters.map((l, i) => <details key={l.id} className={`card doc ${i ? '' : 'first'}`} open={open === l.id}>
        <summary onClick={(e) => { e.preventDefault(); setOpen(open === l.id ? '' : l.id) }}><b>{l.title}</b><small>{l.hint}</small></summary>
        <div className="row">
          {l.id === 'held' && l.link && <a className="btn main" href={l.link.url} target="_blank" rel="noreferrer">{l.link.label}</a>}
          <button className={`btn ${l.id === 'held' ? '' : 'main'}`} onClick={() => copy(l)}><span aria-live="polite">{copied === l.id ? 'Copied' : l.id === 'held' ? 'Copy the steps' : 'Copy the letter'}</span></button>
          {l.id !== 'held' && l.link && <a className="btn" href={l.link.url} target="_blank" rel="noreferrer">{l.link.label}</a>}
          {!l.link && <a className="btn" href={mail(l)}>Open in email</a>}
        </div>
        <LetterText body={l.body} long={l.id !== 'held'} />
      </details>)}
    </section>
  )
}

const mail = (l: Letter) => { const [subject, ...rest] = l.body.split('\n'); return `mailto:?subject=${encodeURIComponent(subject.replace(/^Subject: /, ''))}&body=${encodeURIComponent(rest.join('\n').trim())}` }
/** Parts the user must fill in are marked, and long letters start folded. */
function LetterText({ body, long }: { body: string; long: boolean }) {
  const [full, setFull] = useState(!long), gaps = /\[[^\]]+\]/.test(body)
  return (
    <div className="text">
      {gaps && <p className="quiet">Fill in the <mark>marked parts</mark> before you send it.</p>}
      <div className={`body ${full ? '' : 'fold'}`}>{body.split(/(\[[^\]]+\])/).map((x, i) => (i % 2 ? <mark key={i}>{x}</mark> : x))}</div>
      {long && <button className="link" aria-expanded={full} onClick={() => setFull(!full)}>{full ? 'Show less' : 'Read the whole letter'}</button>}
    </div>
  )
}

const STATUS: Record<Route['status'], string> = { open: 'Open', borderline: 'Borderline', action: 'Report first', unclear: 'Unclear', closed: 'Not open' }
function Routes({ c }: { c: Case }) {
  const p = c.plan!
  const dates = [
    p.bankDecisionBy && !c.facts.replyOn && ['The bank must decide by', p.bankDecisionBy], p.ombudsmanBy && c.reply && ['Go to the RBI Ombudsman by', p.ombudsmanBy],
  ].filter(Boolean) as [string, string][]
  return (
    <details className="card why"><summary><b>Why these amounts?</b><small>3 routes, checked against official rules</small></summary>
      <ul>{p.routes.map((r) => <li key={r.id}><div><b>{r.title}</b><span className={`st ${r.status}`}>{STATUS[r.status]}</span></div><p>{r.why}</p>{r.sum && <p className="sum">{r.sum}</p>}{r.sources.map((s) => <a key={s.label} href={s.url} target="_blank" rel="noreferrer">{s.label}</a>)}</li>)}</ul>
      {dates.length > 0 && <dl>{dates.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{day(v)}</dd></div>)}</dl>}
      {onNewRules(c.facts) && <RuleCheck />}
    </details>
  )
}

function RuleCheck() {
  const [state, setState] = useState<'idle' | 'busy' | 'yes' | 'no'>('idle')
  const go = async () => { setState('busy'); try { const r = await (await fetch('/api/rule')).json(); setState(r.ok ? 'yes' : 'no') } catch { setState('no') } }
  return <p className="rule">{state === 'yes' ? "✓ Just checked: these words are still on RBI's website." : state === 'no' ? "Couldn't check RBI's website now. We last read this rule on 26 December 2026." : <button className="link" onClick={go} disabled={state === 'busy'}>{state === 'busy' ? 'Opening RBI’s website…' : "Check this rule on RBI's website now"}</button>}</p>
}

function Log({ c, busy, name }: { c: Case; busy: boolean; name?: string }) {
  const end = useRef<HTMLOListElement>(null), [open, setOpen] = useState(false)
  useEffect(() => { end.current?.scrollTo({ top: end.current.scrollHeight }) }, [c.log.length, open])
  const who = (w: string) => (w === 'You' && name ? name : w)
  const doing = c.pendingText && !c.question ? 'Reading the message' : 'Choosing the next step'
  const now = busy ? { who: 'AI', text: `${doing}…`, sure: undefined } : c.log.at(-1)
  return (
    <aside className={`log ${open ? 'open' : ''}`}>
      <p className="sr" role="status">{now?.text}</p>
      {now && <button className={`now ${now.who}`} aria-expanded={open} aria-controls="steps" onClick={() => setOpen(!open)}><b>{who(now.who)}</b><span>{now.text}</span><i>{open ? 'Hide steps' : 'All steps'}</i></button>}
      <div className="full" id="steps"><h2>What the agent did</h2>
        <p className="quiet">The AI reads and decides what to do next. Code works out every date and amount. "Sure" is the AI's own score: below 60%, it asks you.</p>
        <ol ref={end}>{c.log.map((l, i) => <li key={i} className={l.who}><b>{who(l.who)}</b><span>{l.text}{l.sure !== undefined && <small>{Math.round(l.sure * 100)}% sure</small>}</span></li>)}{busy && <li className="AI"><b>AI</b><span>{doing}…</span></li>}</ol></div>
    </aside>
  )
}
