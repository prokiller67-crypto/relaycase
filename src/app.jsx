import React, { useState, useEffect, useMemo, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Inbox,
  Database,
  ChartNoAxesColumn,
  HelpCircle,
  Plus,
  Search,
  Mail,
  MessageCircle,
  Globe,
  ArrowRight,
  ChevronRight,
  ChevronLeft,
  Check,
  CheckCheck,
  CircleCheck,
  BookOpen,
  Copy,
  FileDown,
  History,
  GitBranch,
  SquarePen,
  UserRound,
  PanelLeft,
  ArrowUpRight,
  RotateCcw,
  X,
  Layers,
  Workflow,
  ShieldCheck,
  ShieldAlert,
  Monitor,
  LockKeyhole,
  ChevronDown,
  CodeXml,
  ExternalLink,
  PlayCircle,
} from 'lucide-react'
import '@fontsource-variable/dm-sans'
import './style.css'
import { tickets as samples } from '../data/cases.mjs'
import { plainStore, diagnose, asRecord, inputOf, majorOf } from './engine.mjs'
import experiment from '../evaluation/meko.json'

const live = document.documentElement.dataset.mode === 'meko'
const repo = 'https://github.com/prokiller67-crypto/relaycase'
const key = 'relaycase-v1-' + (live ? 'm' : 's')
const fresh = () => ({ scope: 'rc-' + crypto.randomUUID(), records: [], closed: [], extra: [] })
function restore() {
  try {
    return JSON.parse(localStorage.getItem(key)) || fresh()
  } catch {
    return fresh()
  }
}
async function rpc(payload) {
  const response = await fetch('./api/relaycase', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  const json = await response.json()
  if (!response.ok) throw Error(json.error)
  return json
}
function download(value, file) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' }))
  a.download = file + '.json'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}
const modes = { Email: Mail, Chat: MessageCircle, Web: Globe }
const nav = [
  ['Inbox', Inbox],
  ['Memory', Layers],
  ['Benchmark', ChartNoAxesColumn],
]
const palette = ['#e6ddff', '#ceeee7', '#ffdfd6', '#dce7ff', '#ffe7bb', '#e6e9f6', '#d9f2cf', '#ffdce7']
function Avatar({ person }) {
  const n = Array.from(person).reduce((s, k) => s + k.charCodeAt(0), 0)
  return (
    <span className="avatar" style={{ background: palette[n % palette.length] }}>
      {person[0]}
    </span>
  )
}
function Agent({ iris = false }) {
  return (
    <span className={'agent ' + (iris ? 'iris' : '')}>
      <svg viewBox="0 0 30 30" fill="none" aria-hidden="true">
        {iris ? (
          <g stroke="currentColor" strokeWidth="2.9" strokeLinecap="round">
            {[0, 45, 90, 135].map((d) => (
              <path key={d} transform={'rotate(' + d + ' 15 15)'} d="M15 5v6m0 8v6" />
            ))}
          </g>
        ) : (
          <g stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M5 11l9-5 10 5-10 5zM5 16l9 5 10-5M5 21l9 5 10-5" />
          </g>
        )}
      </svg>
    </span>
  )
}
function Header({ page, go, show, records }) {
  return (
    <header>
      <button className="logo" onClick={() => go('Inbox')}>
        <img alt="" src="./mark.svg" />
        Relaycase
      </button>
      <nav>
        {nav.map(([label, Icon]) => (
          <button
            key={label}
            aria-current={label === page ? 'page' : undefined}
            onClick={() => go(label)}
          >
            <Icon size={17} />
            {label}
            {label === 'Memory' && records.length > 0 && <em>{records.length}</em>}
          </button>
        ))}
      </nav>
      <div className="right">
        <a className="watch" href="./watch.html" target="_blank" rel="noreferrer">
          <PlayCircle size={16} />
          Watch demo
        </a>
        <button className={'backend ' + (live ? 'live' : '')} onClick={() => show('help')}>
          <i />
          {live ? 'Meko Local' : 'Browser demo'}
          <ChevronDown size={13} />
        </button>
        <button
          className="icon"
          title="How it works"
          aria-label="How it works"
          onClick={() => show('help')}
        >
          <HelpCircle size={19} />
        </button>
      </div>
    </header>
  )
}
function Queue({ all, selected, closed, open, show, drawer, hide }) {
  const [query, search] = useState('')
  const [filter, change] = useState('All')
  const matches = all.filter(
    (t) =>
      [t.name, t.subject, t.id, t.platform, t.version, t.body]
        .join(' ')
        .toLowerCase()
        .includes(query.toLowerCase()) &&
      (filter === 'All' || (closed.includes(t.id) ? 'Resolved' : 'Open') === filter),
  )
  return (
    <aside className={drawer ? 'drawer' : ''}>
      <div className="queueTop">
        <div className="row">
          <h2>
            Tickets <em>{all.length}</em>
          </h2>
          <div className="right">
            {!live && (
              <button
                className="icon box"
                title="New synthetic ticket"
                aria-label="New synthetic ticket"
                onClick={() => show('new')}
              >
                <Plus size={17} />
              </button>
            )}
            <button aria-label="Close tickets" className="icon mobile" onClick={hide}>
              <X />
            </button>
          </div>
        </div>
        <label className="search">
          <Search size={16} />
          <input
            aria-label="Search tickets"
            placeholder="Search tickets"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
        </label>
        <div className="filters">
          {['All', 'Open', 'Resolved'].map((f) => (
            <button key={f} className={filter === f ? 'sel' : ''} onClick={() => change(f)}>
              {f}
            </button>
          ))}
        </div>
      </div>
      <div className="list">
        {matches.map((t) => {
          const Icon = modes[t.channel] || Mail
          return (
            <button
              className={'ticket ' + (selected === t.id ? 'active' : '')}
              key={t.id}
              onClick={() => open(t.id)}
            >
              <span className="row">
                <Avatar person={t.name} />
                <b>{t.name}</b>
                <small className="right">
                  {closed.includes(t.id) ? (
                    <CircleCheck className="green" size={15} />
                  ) : (
                    <Icon size={14} />
                  )}{' '}
                  {t.id}
                </small>
              </span>
              <strong>{t.subject}</strong>
              <small>
                {t.platform} <span>·</span> v{t.version}
              </small>
            </button>
          )
        })}
        {!matches.length && <p className="empty">No matching tickets.</p>}
      </div>
      <button className="reset" onClick={() => show('reset')}>
        <RotateCcw size={15} />
        Start a fresh workspace
      </button>
    </aside>
  )
}
function RouteMap({ route, saved, guard, source }) {
  const recall = route === 'reuse'
  const path = recall
    ? 'M48 80 C83 80 84 38 135 38 S184 80 224 80'
    : 'M48 80 C83 80 84 118 135 118 S184 80 224 80'
  return (
    <div className="map">
      <svg
        viewBox="0 0 272 160"
        aria-label={recall ? 'An approved memory matched' : 'Specialist review path'}
        role="img"
      >
        <defs>
          <pattern id="dots" width="12" height="12" patternUnits="userSpaceOnUse">
            <circle cx="1" cy="1" r=".95" fill="#D6DFED" />
          </pattern>
        </defs>
        <rect width="272" height="160" fill="url(#dots)" />
        <g fill="none" stroke="#C2CFE4" strokeWidth="1.6" strokeDasharray="4 4">
          <path d="M48 80 C83 80 84 38 135 38 S184 80 224 80" />
          <path d="M48 80 C83 80 84 118 135 118 S184 80 224 80" />
        </g>
        <path d={path} fill="none" stroke={recall ? '#078160' : '#2a5fdc'} strokeWidth="2.5" />
        {(saved || guard) && (
          <path
            d={saved ? 'M135 100V58' : 'M48 80 C83 80 84 38 135 38'}
            fill="none"
            stroke={guard ? '#BD6017' : '#078160'}
            strokeWidth="2"
            strokeDasharray="4 3"
          />
        )}
        <circle r="3.6" fill={recall ? '#057C60' : '#2153DC'}>
          <animateMotion dur="3s" repeatCount="indefinite" path={path} />
        </circle>
        {[
          [32, 80],
          [135, 38],
          [135, 118],
          [240, 80],
        ].map(([cx, cy], j) => (
          <rect
            key={j}
            x={cx - 17}
            y={cy - 17}
            width="34"
            height="34"
            rx="10"
            fill={
              [
                '#2054dc',
                guard ? '#fff1da' : saved || recall ? '#067656' : '#ffffff',
                recall ? '#fff' : '#e4dbff',
                '#fff',
              ][j]
            }
            stroke={
              ['#2054dc', guard ? '#DAA253' : '#B7C8E0', recall ? '#CED8E9' : '#C6B3FE', '#C2CEE1'][j]
            }
          />
        ))}
        <Layers x="22" y="70" color="white" size={20} />
        <Database
          x="126"
          y="28"
          size={19}
          color={guard ? '#9A5115' : saved || recall ? '#fff' : '#6f8199'}
        />
        <Workflow x="125" y="108" size={20} color={recall ? '#8694ab' : '#6339B4'} />
        <Mail x="230" y="70" size={20} color="#223b62" />
        <g fill="#44536D" fontSize="11" fontWeight="650" textAnchor="middle">
          <text x="32" y="111">
            Finn
          </text>
          <text x="135" y="13">
            {guard ? 'Blocked' : recall ? source : saved ? 'Saved' : 'Memory'}
          </text>
          <text x="135" y="150">
            Iris
          </text>
          <text x="240" y="111">
            Draft
          </text>
        </g>
      </svg>
    </div>
  )
}
function Trail({ answer, record }) {
  const rows = [...answer.trace]
  if (record)
    rows.push({
      title: 'Saved by reviewer',
      agent: 'Iris',
      detail: record._mekoId || 'Stored in this browser.',
      tool: live ? 'memory_add' : 'browser.save',
    })
  return (
    <section className="trail">
      <div className="row">
        <GitBranch size={17} />
        <h3>Decision trail</h3>
        <button
          className="icon right"
          title="Download this trace"
          aria-label="Download this trace"
          onClick={() => download({ decision: answer, record }, answer.ticket.id)}
        >
          <FileDown size={17} />
        </button>
      </div>
      {answer.route !== 'clarify' && (
        <RouteMap
          route={answer.route}
          saved={record}
          guard={!record && answer.blocked?.length > 0 && answer.route !== 'reuse'}
          source={answer.source?.id}
        />
      )}
      <div className="row trailBy">
        <span>{rows.length} steps</span>
        <span>{answer.elapsed.toFixed(1)} ms to draft</span>
      </div>
      <ol>
        {rows.map((step, i) => (
          <li
            key={i}
            className={step.tool === 'policy.guard' && step.title.startsWith('Excluded') ? 'warn' : ''}
          >
            <details>
              <summary>
                {step.title}
                <ChevronRight size={13} />
              </summary>
              <div className="detail">
                {step.detail}
                <code>
                  {step.agent} / {step.tool}
                </code>
              </div>
            </details>
          </li>
        ))}
      </ol>
      {answer.receipts && (
        <details className="receipts">
          <summary>
            <CodeXml size={15} />
            Meko receipts <ChevronDown size={14} />
          </summary>
          {[...answer.receipts, ...(record ? [{ tool: 'memory_add', id: record._mekoId }] : [])].map(
            (r, i) => (
              <div key={i}>
                <b>{r.tool}</b>
                <code>{r.id || r.ids?.join(', ') || '0 hits'}</code>
              </div>
            ),
          )}
        </details>
      )}
    </section>
  )
}
function CopyReply({ value }) {
  const [copied, set] = useState(false)
  return (
    <button
      className="quiet"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value)
          set(true)
          setTimeout(() => set(false), 1500)
        } catch {
          window.prompt('Copy the draft', value)
        }
      }}
    >
      {copied ? <Check size={15} /> : <Copy size={15} />}
      {copied ? 'Copied' : 'Copy reply'}
    </button>
  )
}
function Composer({ answer, record, done, save, open, next, trap, busy }) {
  const { route, article, source, blocked = [], ticket } = answer
  const [editing, edit] = useState(false)
  const [text, setText] = useState(record?.text || answer.text)
  const review = route === 'review',
    reuse = route === 'reuse',
    stopped = blocked.length > 0 && !reuse
  return (
    <div className="composer">
      <div className="row agentBar">
        <Agent iris={review} />
        <div>
          <b>{review ? 'Iris' : 'Finn'}</b>
          <span>{review ? 'Product specialist' : 'Frontline agent'}</span>
        </div>
        <span className={'right badge ' + (done || reuse ? 'success' : stopped ? 'amber' : '')}>
          {done ? <CheckCheck size={14} /> : reuse ? <History size={14} /> : <UserRound size={14} />}
          {done ? 'Resolved' : review ? 'Needs review' : reuse ? 'Reused fix' : 'Needs info'}
        </span>
      </div>
      {stopped && (
        <div className="guard">
          <ShieldAlert size={19} />
          <div>
            <b>Version mismatch</b>
            <p>
              {blocked[0].id} applies to v{blocked[0].major}. This customer uses v{majorOf(ticket)}, so
              Finn skipped that fix.
            </p>
          </div>
        </div>
      )}
      {reuse && (
        <button className="source" onClick={() => open(source.id)}>
          <History size={17} />
          <span>
            Approved on {source.id} <small>v{source.sourceVersion}</small>
          </span>
          <ArrowUpRight className="right" size={16} />
        </button>
      )}
      {article && route !== 'clarify' && (
        <div className="diagnosis">
          <span className="book">
            <BookOpen size={14} />
            {article.id}
          </span>{' '}
          {article.diagnosis}
        </div>
      )}
      <div className="draft">
        <div className="row">
          <b>Suggested reply</b>
          {review && !done && (
            <button className="quiet right" onClick={() => edit(!editing)}>
              {editing ? <Check size={15} /> : <SquarePen size={14} />}
              {editing ? 'Done' : 'Edit'}
            </button>
          )}
        </div>
        {editing ? (
          <textarea
            autoFocus
            aria-label="Edit the fix"
            maxLength={480}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        ) : (
          <p>{text}</p>
        )}
        {answer.verify && (
          <div className="verify">
            <CircleCheck size={16} />
            <span>{answer.verify}</span>
          </div>
        )}
        <div className="row actions">
          <CopyReply value={[text, answer.verify].filter(Boolean).join('\n\n')} />
          {!done && route !== 'clarify' && (
            <button
              className="primary right"
              disabled={busy || !text.trim() || editing}
              onClick={() => save(text)}
            >
              {review ? <Database size={16} /> : <Check size={16} />}
              {busy ? 'Saving…' : review ? 'Approve & remember' : 'Mark resolved'}
            </button>
          )}
        </div>
      </div>
      {review && !done && (
        <p className="fine">
          <LockKeyhole size={13} />
          Only approved fixes enter memory. No messages are sent.
        </p>
      )}
      {done && (
        <div className="saved">
          <div className="row">
            <CircleCheck size={19} />
            <b>
              {record
                ? live
                  ? 'Saved to Meko'
                  : 'Saved to browser memory'
                : 'Resolved with a verified fix'}
            </b>
          </div>
          {next && (
            <button className="link" onClick={() => open(next.id)}>
              Open next match · {next.id}
              <ArrowRight size={16} />
            </button>
          )}
          {trap && (
            <button className="link" onClick={() => open(trap.id)}>
              Test version {trap.version} · {trap.id}
              <ArrowRight size={16} />
            </button>
          )}
        </div>
      )}
      {reuse && !done && trap && (
        <button className="link jump" onClick={() => open(trap.id)}>
          Test version {trap.version} · {trap.id}
          <ArrowRight size={16} />
        </button>
      )}
    </div>
  )
}
function Desk({ all, data, update, selected, open, show, drawer, hide, viewList }) {
  const t = all.find((x) => x.id === selected) || samples[0]
  const [answer, setAnswer] = useState(null),
    [busy, pending] = useState(false),
    [error, fail] = useState(''),
    [attempt, retry] = useState(0)
  const panel = useRef()
  const done = data.closed.includes(t.id)
  const record = data.records.find((m) => m.id === t.id)
  useEffect(() => {
    let ignore = false
    setAnswer(null)
    fail('')
    panel.current.scrollTop = 0
    const input = inputOf(t)
    const job = data.history?.[t.id]
      ? Promise.resolve(data.history[t.id])
      : live
        ? rpc({ action: 'inspect', scope: data.scope, id: t.id })
        : diagnose(input, plainStore(data.records), { scope: data.scope })
    job
      .then((r) => {
        if (!ignore) setAnswer(r)
      })
      .catch((e) => {
        if (!ignore) fail(e.message)
      })
    return () => {
      ignore = true
    }
  }, [t.id, attempt, data.scope])
  const related = answer?.article
    ? samples.filter(
        (s) => s.expected === answer.article.family && s.id !== t.id && !data.closed.includes(s.id),
      )
    : []
  const next = related.find((s) => majorOf(s) === majorOf(t)),
    trap = related.find((s) => majorOf(s) !== majorOf(t))
  async function save(text) {
    pending(true)
    fail('')
    try {
      const m =
        answer.route === 'review'
          ? live
            ? await rpc({ action: 'approve', id: t.id, scope: data.scope, nonce: answer.nonce, text })
            : asRecord(answer, text, data.scope)
          : null
      update((old) => ({
        ...old,
        records: m ? [...old.records, m] : old.records,
        closed: [...old.closed, t.id],
        history: { ...old.history, [t.id]: { ...answer, text: m?.text || answer.text } },
      }))
      requestAnimationFrame(() =>
        panel.current?.querySelector('.saved')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }),
      )
    } catch (e) {
      fail(e.message)
    } finally {
      pending(false)
    }
  }
  const i = all.indexOf(t),
    Icon = modes[t.channel] || Mail
  return (
    <main className="desk">
      {drawer && <button aria-label="Dismiss ticket list" className="scrim" onClick={hide} />}
      <Queue {...{ all, selected, open, show, drawer, hide }} closed={data.closed} />
      <div className="workspace" ref={panel}>
        <div className="crumb">
          <button className="mobile icon" aria-label="Show tickets" onClick={viewList}>
            <PanelLeft size={18} />
          </button>
          <span>Frameflow</span>
          <ChevronRight size={14} />
          <b>{t.id}</b>
          <div className="right">
            <span>
              {i + 1} of {all.length}
            </span>
            <button
              className="icon box"
              aria-label="Previous"
              disabled={!i}
              onClick={() => open(all[i - 1].id)}
            >
              <ChevronLeft size={16} />
            </button>
            <button
              className="icon box"
              aria-label="Next"
              disabled={i === all.length - 1}
              onClick={() => open(all[i + 1].id)}
            >
              <ChevronRight size={16} />
            </button>
          </div>
        </div>
        <div className="columns">
          <article>
            <h1>{t.subject}</h1>
            <div className="row client">
              <Avatar person={t.name} />
              <b>{t.name}</b>
              <span className="channel">
                <Icon size={14} />
                {t.channel}
              </span>
              <span className="right platforms">
                <Monitor size={14} />
                {t.platform} <b>v{t.version}</b>
              </span>
            </div>
            <p className="message">{t.body}</p>
            {error && (
              <div role="alert" className="guard">
                {error}
                <button className="link" onClick={() => retry((n) => n + 1)}>
                  Retry
                </button>
              </div>
            )}
            {answer?.ticket.id === t.id ? (
              <Composer key={t.id} {...{ answer, record, done, save, open, next, trap, busy }} />
            ) : (
              !error && <p className="loading">Checking shared memory…</p>
            )}
          </article>
          {answer?.ticket.id === t.id && <Trail key={t.id} {...{ answer, record }} />}
        </div>
      </div>
    </main>
  )
}
function Library({ data, open }) {
  return (
    <main className="scroll">
      <div className="inner">
        <div className="row">
          <h1>Approved fixes</h1>
          <span className="badge right">{data.records.length} saved</span>
        </div>
        <p className="lede">
          These replies passed human review in this workspace. Each one applies to a specific major
          release of Frameflow.
        </p>
        {!data.records.length && (
          <div className="blank">
            <Database size={34} />
            <h2>No reviewed fixes yet</h2>
            <p>Review the first export ticket to teach Finn a fix.</p>
            <button className="primary" onClick={() => open(samples[0].id)}>
              Review {samples[0].id}
              <ArrowRight size={16} />
            </button>
          </div>
        )}
        {data.records.map((r) => (
          <section className="memoryRow" key={r.id}>
            <div className="row">
              <span className="badge success">
                <ShieldCheck size={14} />v{r.major}.x
              </span>
              <strong>{r.family.replaceAll('-', ' ')}</strong>
              <button className="link right" onClick={() => open(r.id)}>
                {r.id}
                <ArrowUpRight size={15} />
              </button>
            </div>
            <p>{r.text}</p>
            <div className="row">
              <small>
                {r.article} · {r.author} · {new Date(r.created).toLocaleString('en-US')}
              </small>
            </div>
            {r._mekoId && <code>memory_add · {r._mekoId}</code>}
          </section>
        ))}
      </div>
    </main>
  )
}
function Bench() {
  const {
    summary: { control, shared, cold, repeat },
  } = experiment
  const [view, setView] = useState('New vs repeat')
  const [a, b] = view === 'New vs repeat' ? [cold, repeat] : [control, shared]
  const [focus, setFocus] = useState(1)
  const detail = experiment.shared[focus]
  return (
    <main className="scroll">
      <div className="inner bench">
        <div className="row">
          <h1>Memory benchmark</h1>
          <button className="outline right" onClick={() => download(experiment, 'relaycase-meko')}>
            <FileDown size={16} />
            Export run
          </button>
        </div>
        <p className="lede">
          A recorded Meko Local run on 48 synthetic tickets. Finn reused{' '}
          <b>{shared.reused} approved fixes</b> and sent {shared.review} cases to Iris. All{' '}
          {shared.correct} drafts matched the version-specific answer key.
        </p>
        <div className="row view">
          <div className="filters">
            {['New vs repeat', 'Memory off vs on'].map((v) => (
              <button key={v} className={v === view ? 'sel' : ''} onClick={() => setView(v)}>
                {v}
              </button>
            ))}
          </div>
          <small className="right">Meko Local 1.20261215.0</small>
        </div>
        <div className="chart">
          <div className="row legend">
            <i />
            {a === cold ? 'First issue' : 'Memory off'} (n = {a.n})<i />
            {a === cold ? 'Repeat' : 'Memory on'} (n = {b.n})
          </div>
          {[
            ['ms', 'Time to draft', 'ms'],
            ['tokens', 'Context size', 'tokens'],
            ['steps', 'Workflow', 'steps'],
          ].map(([k, name, u]) => (
            <div className="bars" key={k}>
              <b>{name}</b>
              <div>
                {[a, b].map((o, i) => (
                  <div className="row" key={i}>
                    <span style={{ width: (o[k] / Math.max(a[k], b[k])) * 77 + '%' }} />
                    {o[k]} {u}
                  </div>
                ))}
              </div>
              <strong>{Math.round((b[k] / a[k] - 1) * 100)}%</strong>
            </div>
          ))}
        </div>
        <details className="method">
          <summary>
            <BookOpen size={16} />
            How we measured
            <ChevronDown size={14} />
          </summary>
          <p>
            We replayed the same 48 messages in order, first without fix retrieval and then with a fresh
            memory scope. Each run used the same classifier, Meko handbook and policy. A scripted
            reviewer accepted matching specialist drafts. The inbox uses a human reviewer.
          </p>
          <p>
            Means include classification, retrieval, tool calls and conversation logging. They exclude
            reviewer time and the later memory write. Tokens count assembled context with o200k_base, not
            paid model usage. A step is one recorded policy or agent action. Synthetic results do not
            predict production performance.
          </p>
        </details>
        <h2>Trace explorer</h2>
        <div className="explorer">
          <div className="rows">
            {experiment.shared.map((r, i) => (
              <button
                key={r.id}
                onClick={() => setFocus(i)}
                className={'row ' + (focus === i ? 'selected' : '')}
              >
                {r.id}
                <small>v{r.major}</small>
                <span className="right">{r.source ? 'Reused' : 'Review'}</span>
              </button>
            ))}
          </div>
          <div className="inspect">
            <strong>{samples[focus].subject}</strong>
            <p>
              {detail.id} · {detail.article} · {detail.ms} ms
            </p>
            {detail.blocked.length > 0 && (
              <p className="orange">Skipped {detail.blocked.join(', ')} due to version mismatch.</p>
            )}
            <ol>
              {detail.trace.map((step, i) => (
                <li key={i}>
                  {step.agent} · {step.title}
                </li>
              ))}
            </ol>
            <small>{detail.source ? 'Read from ' + detail.source : 'Approved memory ID'}</small>
            <code>{detail.read || detail.write}</code>
          </div>
        </div>
      </div>
    </main>
  )
}
function Modal({ mode, close, update, open, go }) {
  const ref = useRef()
  useEffect(() => {
    ref.current.showModal()
    return () => ref.current?.close()
  }, [])
  function add(e) {
    e.preventDefault()
    const raw = Object.fromEntries(new FormData(e.currentTarget))
    if (!raw.body.trim()) return
    const t = {
      ...raw,
      name: 'Guest',
      id: 'TRY-' + crypto.randomUUID().slice(0, 5).toUpperCase(),
      channel: 'Web',
      platform: 'Web',
      subject: raw.body.trim().split(/[.!?]/)[0].slice(0, 70) || 'Custom issue',
    }
    update((old) => ({ ...old, extra: [t, ...old.extra] }))
    open(t.id)
    close()
  }
  return (
    <dialog
      ref={ref}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div className="modal">
        <button className="icon" aria-label="Close dialog" onClick={close}>
          <X size={20} />
        </button>
        {mode === 'new' ? (
          <form onSubmit={add}>
            <h2>Try a different ticket</h2>
            <p>Use a made-up Frameflow issue. This browser stores your test locally.</p>
            <label>
              Customer message
              <textarea
                name="body"
                maxLength={1000}
                required
                placeholder="My desktop render keeps getting stuck at the very end…"
              />
            </label>
            <label>
              Frameflow version
              <select name="version">
                <option>4.3</option>
                <option>5.1</option>
                <option>6.0</option>
              </select>
            </label>
            <button className="primary">
              Analyze ticket
              <ArrowRight size={16} />
            </button>
          </form>
        ) : mode === 'reset' ? (
          <>
            <h2>Start a fresh workspace?</h2>
            <p>
              The current inbox, saved fixes and custom tickets will disappear from this browser.
              Existing Meko records stay in their original scope.
            </p>
            <button
              className="primary"
              onClick={() => {
                update(fresh())
                open(samples[0].id)
                close()
              }}
            >
              Start fresh
            </button>
          </>
        ) : (
          <>
            <h2>How Relaycase works</h2>
            <p>
              {live
                ? 'You are connected to Meko Local. Each agent uses its own conversation in the same datapack.'
                : 'This interactive demo runs in your browser. The benchmark contains a real Meko Local run. To connect a live datapack, follow the repository setup.'}
            </p>
            <p>
              <a href="./watch.html" target="_blank" rel="noreferrer">
                Watch the 75-second demo <ExternalLink size={14} />
              </a>
            </p>
            <p>
              <b>1. Teach a fix.</b> Review Iris’s draft for Mara on version 4 and approve it.
            </p>
            <p>
              <b>2. Try a new conversation.</b> Open Kit’s ticket to see Finn retrieve the reviewed
              answer.
            </p>
            <p>
              <b>3. Change the version.</b> Open Adair’s ticket. Version 5 needs a different fix.
            </p>
            <div className="row">
              <button
                className="primary"
                onClick={() => {
                  open(samples[0].id)
                  close()
                }}
              >
                Open first ticket
              </button>
              <a href={repo} target="_blank" rel="noreferrer">
                View source <ExternalLink size={15} />
              </a>
            </div>
            <button
              className="link"
              onClick={() => {
                go('Benchmark')
                close()
              }}
            >
              Inspect the Meko run <ArrowRight size={16} />
            </button>
          </>
        )}
      </div>
    </dialog>
  )
}
function App() {
  const [data, update] = useState(restore),
    [selected, select] = useState(samples[0].id)
  const [page, go] = useState('Inbox'),
    [mode, show] = useState(null),
    [drawer, setDrawer] = useState(false)
  const all = useMemo(() => [...data.extra, ...samples], [data.extra])
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(data))
    } catch {
      console.warn('Browser storage unavailable')
    }
  }, [data])
  function open(id) {
    select(id)
    go('Inbox')
    setDrawer(false)
  }
  return (
    <>
      <Header {...{ page, go, show, records: data.records }} />
      {page === 'Inbox' ? (
        <Desk
          key={data.scope}
          {...{
            all,
            data,
            update,
            selected,
            open,
            show,
            drawer,
            hide: () => setDrawer(false),
            viewList: () => setDrawer(true),
          }}
        />
      ) : page === 'Memory' ? (
        <Library {...{ data, open }} />
      ) : (
        <Bench />
      )}
      {mode && <Modal {...{ mode, close: () => show(null), update, open, go }} />}
    </>
  )
}
createRoot(document.getElementById('root')).render(<App />)
