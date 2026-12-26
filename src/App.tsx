import { useEffect, useRef, useState } from 'react'
import { add, answer, beforeReply, KINDS, moveTo, newCase, onNewRules, receive, type Brain, type Case } from './engine/agent.ts'
import { addDays, type Route } from './engine/rules.ts'
import { day, money, type Letter } from './engine/letters.ts'
import { inHindi } from './engine/hindi.ts'
import { captured, live, recorded, recording } from './brains.ts'
import { ASHA, BANK_REPLIES, FROM_NAME, MEENA, type From, type Sample } from './samples.ts'

type Item = { from: From; text: string; today: string }
type Mode = { sample?: Sample; brain: Brain; label: 'Recorded run' | 'Live AI' }
const todayInIndia = () => new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10)
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches

export function App() {
  const [c, setC] = useState<Case | null>(null)
  const [thread, setThread] = useState<Item[]>([])
  const [mode, setMode] = useState<Mode>({ brain: live, label: 'Live AI' })
  const [busy, setBusy] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [caption, setCaption] = useState('')
  const [trouble, setTrouble] = useState('')
  const runId = useRef(0)
  const latest = useRef<Case | null>(null)
  const put = (next: Case) => { latest.current = next; setC(next) }

  useEffect(() => { if (import.meta.env.DEV) Object.assign(window, { captured }) }, [])

  async function send(text: string, from: From, today: string, brain: Brain, id: number) {
    const base = from === 'bank' && latest.current ? beforeReply(latest.current) : latest.current ?? newCase(today)
    const show = (n: Case) => { if (id === runId.current) put(n) }
    setTrouble(''); setBusy(true)
    if (from === 'bank') scrollTo({ top: 0, behavior: calm() ? 'auto' : 'smooth' })
    setThread((t) => [...t, { from, text, today }])
    const start = { ...base, facts: { ...base.facts, today } }
    try { const n = await receive(start, text, brain, show, from === 'bank'); if (id === runId.current) put(n) }
    catch (e) {
      if (id !== runId.current) return
      const why = (e as Error).message
      setTrouble(why === 'blocked' ? 'The AI would not read this message.' : why === 'setup' ? 'The AI is not connected yet.' : from === 'bank' ? 'The AI is busy, so this is a simpler check without it.' : 'The AI is busy right now.')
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
  const reset = () => { runId.current++; latest.current = null; setC(null); setThread([]); setBusy(false); setPlaying(false); setTrouble(''); setCaption(''); scrollTo(0, 0) }

  async function play(sample: Sample, brain: Brain, upTo = sample.messages.length, pace = 2000) {
    reset()
    const id = runId.current
    setMode({ sample, brain, label: brain === recorded ? 'Recorded run' : 'Live AI' })
    put(newCase(sample.start)); setPlaying(true)
    try {
      for (const [i, m] of sample.messages.slice(0, upTo).entries()) {
        setCaption(`${day(m.today).replace(/ \d{4}$/, '')}: ${m.caption}`)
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
    } catch { /* the screen already shows what to do */ } finally { if (id === runId.current) { setPlaying(false); setCaption('') } }
  }
  // From here on the AI is called for real, so the log says where the recording ends.
  const goLive = (wasRecorded = mode.brain === recorded) => {
    if (wasRecorded && latest.current) put(add(latest.current, 'Code', 'The steps above are a recorded run. From here the AI is live.'))
    setMode((m) => ({ ...(latest.current ? m : {}), brain: live, label: 'Live AI' }))
  }
  const beTheBank = () => { const done = play(ASHA, recording ? recorded : live, 3, 250), id = runId.current; void done.then(() => { if (id === runId.current) goLive(Boolean(recording)) }) }
  const paste = (text: string) => { goLive(); send(text, 'you', c?.facts.today ?? todayInIndia(), live, runId.current).catch(() => {}) }

  return (
    <>
      <header className="top"><div className="wrap">
        <button className="logo" onClick={reset} aria-label="FiveDays, back to start"><b>5</b> FiveDays</button>
        <span className="free">Official recovery is free. We never ask for money, an OTP or a PIN.</span>
      </div></header>
      {!c ? <Start onWatch={() => play(ASHA, recording ? recorded : live)} onBank={beTheBank} onMeena={() => play(MEENA, recording ? recorded : live)} onPaste={paste} />
        : <CaseView {...{ c, thread, mode, busy, playing, caption, trouble, reset }} onAnswer={(v) => { if (!playing) goLive(); reply(v, playing ? mode.brain : live) }}
            onPaste={paste} onRestart={(b) => mode.sample && play(mode.sample, b)}
            onBank={(text) => { const id = runId.current; goLive(); send(text, 'bank', '2027-01-20', live, id).catch(() => {}) }}
            onSilence={async () => { goLive(); const id = runId.current, now = beforeReply(latest.current!); setThread((t) => t.filter((x) => x.from !== 'bank')); setBusy(true); const n = await moveTo(now, addDays(now.plan!.bankDecisionBy!, 1), live, put); if (id === runId.current) { put(n); setBusy(false) } }} />}
      <footer><div className="wrap">
        <p>FiveDays is a hackathon demo, not legal advice. It is not linked to RBI, any bank or the government. Banks and the police make the final decision.</p>
        <p>Messages are read by Google's Gemini AI. On the free plan, Google may use them to improve its products, so please use made-up messages.</p>
      </div></footer>
    </>
  )
}

function Start({ onWatch, onBank, onMeena, onPaste }: { onWatch(): void; onBank(): void; onMeena(): void; onPaste(t: string): void }) {
  return (
    <main className="wrap start">
      <section className="hero"><div className="pitch">
        <h1>The bank said no.<br /><em>Is that the end?</em></h1>
        <p className="lead">If you lost money to fraud, FiveDays checks the bank's reply against RBI's rules and shows what you may still get back.</p>
        <div className="row">
          <button className="btn main" onClick={onWatch}>Watch Asha's case <small>15 seconds</small></button>
          <button className="btn" onClick={onBank}>You be the bank</button>
        </div>
        <p className="quiet">Asha is made up. Her case is set in January 2027, when RBI's new rules begin.</p>
      </div>
        <figure className="proof" aria-label="Example: the bank rejected a claim for ₹20,000. Its reply came in time and gave a reason, but did not mention compensation. Asha may still get up to ₹18,200.">
          <div className="paper" aria-hidden><small>DemoBank</small><p>As the OTP was shared by you, your claim is <b>rejected</b>.</p>
            <ul><li><i>✓</i>Replied in time</li><li><i>✓</i>Gave a reason</li><li className="miss"><i>✗</i>Compensation not mentioned</li></ul></div>
          <div className="stub" aria-hidden><span>She may still get up to</span><b>₹18,200</b></div>
        </figure>
      </section>
      <section className="card">
        <h2>Try your own message</h2>
        <Paste onPaste={onPaste} label="Paste a bank SMS, a hold message or the bank's reply" button="Check this message" />
        <p className="quiet">Demo version, for adults 18+. Use made-up messages, not real bank details.</p>
      </section>
      <button className="sample" onClick={onMeena}><span><b>Meena's case works under today's rules</b>She paid a fake online shop. Part of her money is on hold.</span><i aria-hidden>→</i></button>
    </main>
  )
}

function Paste({ onPaste, label, button, disabled, rows = 4 }: { onPaste(t: string): void; label: string; button: string; disabled?: boolean; rows?: number }) {
  const [text, setText] = useState('')
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (text.trim()) { onPaste(text.trim()); setText('') } }}>
      <label>{label}<textarea rows={rows} maxLength={1500} value={text} onChange={(e) => setText(e.target.value)} /></label>
      <button className="btn main" disabled={disabled || !text.trim()}>{button}</button>
    </form>
  )
}

const KIND_FROM: Record<string, From> = { bank_alert: 'sms', story: 'you', hold_notice: 'hold', bank_reply: 'bank' }
type CaseProps = { c: Case; thread: Item[]; mode: Mode; busy: boolean; playing: boolean; caption: string; trouble: string; reset(): void; onAnswer(v: string): void; onPaste(t: string): void; onRestart(b: Brain): void; onBank(t: string): void; onSilence(): void }
function CaseView({ c, thread, mode, busy, playing, caption, trouble, reset, onAnswer, onPaste, onRestart, onBank, onSilence }: CaseProps) {
  const shown = thread.at(-1), asha = mode.sample?.id === 'asha', replied = thread.some((t) => t.from === 'bank')
  // A pasted message gets its label from what the AI found it to be.
  const last = shown && !mode.sample && c.lastKind && !c.pendingText ? { ...shown, from: KIND_FROM[c.lastKind] ?? shown.from } : shown
  const title = useRef<HTMLHeadingElement>(null)
  useEffect(() => { title.current?.focus({ preventScroll: true }) }, [])
  const canBeBank = asha && !playing && !busy && Boolean(c.plan) && !c.question
  return (
    <main className="wrap case">
      <h1 className="sr" ref={title} tabIndex={-1}>{mode.sample ? `${mode.sample.name}'s case` : 'Your case'}</h1>
      <div className="bar" role="status">
        <span className={`tag ${mode.label === 'Live AI' && !trouble ? 'live' : ''}`}>{trouble ? 'Without AI' : mode.label}</span>
        {(mode.sample?.simulated || c.testDate) && <span className="tag sim">Simulated: {day(c.facts.today)}</span>}
        <span className="cap">{caption || (busy ? 'Working…' : '')}</span>
        {mode.sample && !playing && <button className="link" onClick={() => onRestart(live)}>Run it live</button>}
        <button className="link" onClick={reset}>Start over</button>
      </div>
      <div className="cols">
        <div className="left">
          {trouble && <p className="notice" role="alert">{trouble}</p>}
          {c.warning && <section className="card stop" role="alert"><h2>Stop. Don't pay.</h2><p>{c.warning}</p></section>}
          {c.closed && <section className="card good"><h2>The bank is paying it back</h2><p>Check that the full {money(c.facts.lost ?? 0)} reaches your account. Keep the reply until it does.{c.facts.held ? ' You don’t need to ask for the money on hold as well.' : ''}</p></section>}
          {c.question && !playing && <Ask c={c} onAnswer={onAnswer} busy={busy} />}
          {c.question && playing && <section className="card ask"><h2>{c.question.text}</h2></section>}
          {c.plan?.bankIsLate && !c.closed && <section className="card late"><h2>The bank ran out of time</h2><p>It had to decide by {day(c.plan.bankDecisionBy!)}. You can now complain to the RBI Ombudsman, free of charge.</p></section>}
          {c.plan && !c.closed && <Result c={c} />}
          {last && !(c.plan && last.from !== 'bank') && <Message item={last} c={c} busy={busy} sample={Boolean(mode.sample)} />}
          {c.note && <p className="notice">{c.note}</p>}
          {!c.closed && !c.warning && c.letters.length > 0 && <Letters letters={ordered(c)} />}
          {canBeBank && <section className="card bank">
            <h2>{replied ? 'Now you be the bank' : 'You be the bank'}</h2>
            <p>Asha asked for her {money(20_000)} back. What do you say? The agent reads your reply live.</p>
            <div className="chips">{BANK_REPLIES.map((r) => <button key={r.label} className="chip" onClick={() => onBank(r.text)}>{r.label}</button>)}
              <button className="chip" onClick={onSilence}>Never reply</button></div>
            <Paste onPaste={onBank} label="Or write your own reply" button="Send to Asha" rows={3} />
          </section>}
          {!playing && !asha && !c.question && !c.closed && <section className="card"><h2>Got another message?</h2><Paste onPaste={onPaste} disabled={busy} label="Paste it here and the plan will update" button="Update my plan" rows={3} /></section>}
          {c.plan && !c.closed && <Routes c={c} />}
        </div>
        <Log c={c} busy={busy} />
      </div>
    </main>
  )
}

function Ask({ c, onAnswer, busy }: { c: Case; onAnswer(v: string): void; busy: boolean }) {
  const q = c.question!, [value, setValue] = useState('')
  useEffect(() => setValue(''), [q.id, q.why])
  return (
    <section className="card ask">
      <h2>{q.text}</h2>
      {q.input && <form onSubmit={(e) => { e.preventDefault(); if (value) onAnswer(value) }}>
        <label className="sr" htmlFor="ans">{q.text}</label>
        <input id="ans" autoFocus type={q.input === 'date' ? 'date' : 'text'} inputMode={q.input === 'amount' ? 'numeric' : undefined} max={c.facts.today} placeholder={q.input === 'amount' ? '₹' : undefined} value={value} onChange={(e) => setValue(e.target.value)} />
        <button className="btn main" disabled={!value}>Continue</button></form>}
      {q.options?.map((o) => <button key={o.id} className="btn wide" disabled={busy} onClick={() => onAnswer(o.id)}>{o.label}</button>)}
      {q.why && <p className="quiet">{q.why}</p>}
    </section>
  )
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
    <section className="result"><div>
      {rejected && <p className="said">The bank said <b>{money(c.facts.recovered ?? 0)}</b></p>}
      {p.total > 0 ? <><p className="may">{rejected ? c.facts.recovered ? 'You may get up to this much more' : 'You may still get up to' : 'You may get back up to'}</p><p className="big"><span aria-hidden>{money(n)}</span><span className="sr" role="status">{money(p.total)}</span></p><p className="of">of the {money(lost)} you lost</p></>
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

function Message({ item, c, busy, sample }: { item: Item; c: Case; busy: boolean; sample: boolean }) {
  const checks = item.from === 'bank' ? c.checks : undefined
  return (
    <section className={`card letter ${item.from}`}>
      <h2>{item.from === 'you' && !sample ? 'Your message' : FROM_NAME[item.from]}</h2>
      <blockquote>{item.text}</blockquote>
      {busy && !checks?.length && <p className="quiet">Reading…</p>}
      {checks && checks.length > 0 && <ul className="checks">{checks.map((x) => <li key={x.id} className={x.ok === null ? 'unsure' : x.ok ? 'yes' : 'no'}>
        <b aria-hidden>{x.ok === null ? '?' : x.ok ? '✓' : '✗'}</b><span>{x.label}</span><a href={x.source.url} target="_blank" rel="noreferrer">{x.source.label.replace('RBI rule ', '')}<span className="sr"> (RBI rule)</span></a></li>)}</ul>}
      {checks?.some((x) => x.id === 'compensation' && x.ok === false) && <p className="tell">In eligible cases, RBI says the reply should include this. Your letter below asks for it.</p>}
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
        <pre>{l.body}</pre>
        <div className="row"><button className="btn main" onClick={() => copy(l)}>{copied === l.id ? 'Copied' : l.id === 'held' ? 'Copy the steps' : 'Copy the letter'}</button>
          {l.link && <a className="btn" href={l.link.url} target="_blank" rel="noreferrer">{l.link.label}</a>}</div>
      </details>)}
    </section>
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

function Log({ c, busy }: { c: Case; busy: boolean }) {
  const end = useRef<HTMLOListElement>(null)
  useEffect(() => { end.current?.scrollTo({ top: end.current.scrollHeight }) }, [c.log.length])
  return (
    <aside className="log"><h2>What the agent did</h2>
      <p className="quiet">The AI reads and decides what to do next. Code works out every date and amount.</p>
      <ol ref={end}>{c.log.map((l, i) => <li key={i} className={l.who}><b>{l.who}</b><span>{l.text}{l.sure !== undefined && <small>{Math.round(l.sure * 100)}% sure</small>}</span></li>)}{busy && <li className="AI"><b>AI</b><span>Thinking…</span></li>}</ol>
    </aside>
  )
}
