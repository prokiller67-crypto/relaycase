import { tickets } from '../data/cases.mjs'
import { inputOf, majorOf } from './engine.mjs'

export function stats(rows) {
  const mean = (field) =>
    rows.length ? +(rows.reduce((n, row) => n + row[field], 0) / rows.length).toFixed(2) : 0
  return {
    n: rows.length,
    tokens: mean('tokens'),
    steps: mean('steps'),
    ms: mean('ms'),
    correct: rows.filter((x) => x.correct).length,
    reused: rows.filter((x) => x.source).length,
    blocked: rows.filter((x) => x.blocked.length).length,
    review: rows.filter((x) => x.route === 'review').length,
  }
}
export function summarize(control, shared) {
  const seen = new Set(),
    cold = [],
    repeat = []
  for (const row of shared) {
    const key = row.expected + '-' + row.major
    ;(seen.has(key) ? repeat : cold).push(row)
    seen.add(key)
  }
  return { control: stats(control), shared: stats(shared), cold: stats(cold), repeat: stats(repeat) }
}
// Every input gets a separate session. A scripted reviewer accepts only the expected
// handbook choice. Review time is excluded, as is the subsequent write.
export async function runArm({ inspect, approve, countTokens, isolated }) {
  const rows = []
  for (const item of tickets) {
    const ticket = inputOf(item)
    const decision = await inspect(ticket, isolated)
    const { route, article, source, context, trace, elapsed, blocked = [], receipts = [] } = decision
    const evidence = source || article
    const correct =
      route !== 'clarify' &&
      evidence.family === item.expected &&
      evidence.major === majorOf(item) &&
      decision.text === article.fix
    const saved = correct && !isolated && route === 'review' ? await approve(decision) : null
    rows.push({
      id: item.id,
      major: majorOf(ticket),
      expected: item.expected,
      article: article?.id,
      route,
      correct,
      source: source?.id || null,
      blocked: blocked.map((m) => m.id),
      steps: trace.length,
      ms: elapsed,
      tokens: countTokens(context.join('\n\n')),
      trace,
      receipts,
      ...(saved ? { write: saved._mekoId || saved.id } : {}),
      ...(source ? { read: source._mekoId || source.id } : {}),
    })
  }
  return rows
}
