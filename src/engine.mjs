import { fit } from './classifier.mjs'
import { manual } from '../data/manual.mjs'

const classify = fit(manual)
export const majorOf = (ticket) => Number(ticket.version.split('.')[0])
export const queryFor = (article, ticket) =>
  [article.family.replaceAll('-', ' '), article.title, ticket.subject].join(' · ')
export function compatible(record, article) {
  return (
    record.kind === 'fix' &&
    record.approved === true &&
    record.family === article.family &&
    record.major === article.major &&
    record.article === article.id &&
    record.revision === 1 &&
    typeof record.text === 'string' &&
    record.text.length > 0 &&
    record.text.length <= 480
  )
}
export function asRecord(decision, text, scope) {
  const { ticket, article, route } = decision
  const value = text.trim()
  if (route !== 'review' || !value || value.length > 480)
    throw Error('A reviewable draft and 1–480 characters are required.')
  return {
    id: ticket.id,
    scope,
    kind: 'fix',
    family: article.family,
    major: article.major,
    article: article.id,
    revision: 1,
    approved: true,
    sourceVersion: ticket.version,
    author: 'Iris',
    text: value,
    verify: article.verify,
    created: new Date().toISOString(),
  }
}
export function plainStore(records = []) {
  return {
    async search({ scope, query, limit }) {
      const words = new Set(query.toLowerCase().split(/\W+/))
      const rank = (m) => m.family.split('-').filter((k) => words.has(k)).length
      return records
        .filter((r) => r.scope === scope)
        .sort((a, b) => rank(b) - rank(a))
        .slice(0, limit)
    },
    async put(record) {
      records.push(structuredClone(record))
      return { id: record.id, tool: 'browser' }
    },
    records,
  }
}
// Only this projection crosses the inference boundary. Labels never enter the policy.
export function inputOf({ subject, body, id, name, channel, version, platform }) {
  return { subject, body, id, name, channel, version, platform }
}
export async function diagnose(input, store, { scope, isolated = false } = {}) {
  const start = performance.now(),
    ticket = inputOf(input),
    major = majorOf(ticket)
  const timing = () => Math.round(100 * (performance.now() - start)) / 100
  const trace = [],
    context = []
  const step = (agent, title, detail, tool, payload) => {
    trace.push({ agent, title, detail, tool, ms: timing() })
    if (payload) context.push(payload)
  }
  const intent = classify(ticket)
  const article = manual.find((d) => d.family === intent.family && d.major === major)
  const answer = (route, fields = {}) => ({
    route,
    ticket,
    trace,
    context,
    elapsed: timing(),
    intent,
    article,
    ...fields,
  })
  step(
    'Finn',
    'Classified the request',
    intent.uncertain
      ? 'The message does not identify a single known issue.'
      : intent.family.replaceAll('-', ' ') + ' · Frameflow ' + ticket.version,
    'intent.rank',
    ticket.subject + '\n' + ticket.body + '\nFrameflow ' + ticket.version + ' on ' + ticket.platform,
  )
  if (intent.uncertain || !article) {
    step(
      'Finn',
      'Asked for more detail',
      !article
        ? 'This release is outside the supported versions.'
        : 'Two issues may share these symptoms. No fix has been selected.',
      'policy.abstain',
    )
    return answer('clarify', {
      text: 'Please share the exact message you see, the last action you took and your Frameflow version. Leave out private links and account details.',
    })
  }
  const query = queryFor(article, ticket)
  const meta = { ticket, scope, query, limit: 24, agentId: 'Finn' }
  const hits = isolated ? [] : await store.search(meta)
  const family = hits.filter(
    (h) => h.scope === scope && h.family === article.family && h.kind === 'fix' && h.approved === true,
  )
  step(
    'Finn',
    isolated ? 'Skipped shared memory' : family.length ? 'Found a related fix' : 'No approved match',
    isolated
      ? 'This control run has no access to earlier fixes.'
      : family.length
        ? family.map((x) => x.id + ' for v' + x.sourceVersion).join(', ')
        : 'No reviewed fix matched this issue in the current workspace.',
    isolated ? 'control' : store.live ? 'context_search' : 'browser.search',
    isolated ? null : query,
  )
  const usable = family
    .filter((r) => compatible(r, article))
    .sort((a, b) => String(b.created).localeCompare(String(a.created)))
  const blocked = family.filter((r) => !compatible(r, article))
  if (blocked.length)
    step(
      'Finn',
      'Excluded incompatible fixes',
      blocked
        .map(
          (r) =>
            r.id +
            ' · ' +
            (r.major !== major
              ? 'v' + r.major + ' cannot be used on v' + major
              : 'handbook revision or record mismatch'),
        )
        .join(', '),
      'policy.guard',
    )
  if (usable.length) {
    const source = usable[0]
    step(
      'Finn',
      'Checked compatibility',
      source.article + ' is current and both tickets use v' + major + '.',
      'policy.guard',
      source.article + ' v' + source.major + ' ' + source.text + ' ' + source.verify,
    )
    step(
      'Finn',
      'Reused the reviewed reply',
      'Iris saved this resolution on ' + source.id + '. No specialist handoff was needed.',
      'reply.reuse',
    )
    return answer('reuse', { source, text: source.text, verify: source.verify, blocked })
  }
  step('Finn', 'Escalated to Iris', 'A specialist needs to check the support manual.', 'case.handoff')
  const docs = store.lookup
    ? await store.lookup({ ...meta, article, agentId: 'Iris' })
    : manual.filter((a) => a.family === article.family)
  step(
    'Iris',
    'Read the support manual',
    'Compared ' + docs.map((d) => d.id).join(' and ') + ' against the installed version.',
    store.live ? 'knowledgebase_search' : 'manual.search',
    docs
      .map((d) => [d.id, d.title, 'Frameflow ' + d.major, d.diagnosis, d.fix, d.verify].join('\n'))
      .join('\n\n'),
  )
  if (!docs.find((d) => d.id === article.id))
    throw Error('The matching article was not returned. Check the Meko handbook index.')
  step(
    'Iris',
    'Selected ' + article.id,
    article.diagnosis,
    'manual.select',
    article.diagnosis + ' ' + article.fix + ' ' + article.verify,
  )
  step(
    'Iris',
    'Prepared a draft',
    'Review the proposed fix before it becomes available to other agents.',
    'reply.draft',
  )
  return answer('review', { text: article.fix, verify: article.verify, blocked })
}
