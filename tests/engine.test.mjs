import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { countTokens } from 'gpt-tokenizer/encoding/o200k_base'
import { tickets } from '../data/cases.mjs'
import { diagnose, plainStore, asRecord, inputOf } from '../src/engine.mjs'
import { runArm, summarize } from '../src/experiment.mjs'
const scope = 'workspace'
const run = (t, store, extra = {}) => diagnose(inputOf(t), store, { scope, ...extra })

test('approval is a write boundary, with human edits and two distinct agents', async () => {
  const store = plainStore(),
    first = await run(tickets[0], store)
  assert.equal(first.route, 'review')
  assert.equal((await run(tickets[1], store)).route, 'review')
  assert.equal(store.records.length, 0)
  assert.throws(() => asRecord(first, '   ', scope))
  await store.put(asRecord(first, 'Reviewed steps for the operator', scope))
  const next = await run(tickets[1], store)
  assert.equal(next.route, 'reuse')
  assert.equal(next.text, 'Reviewed steps for the operator')
  assert.equal(next.source.author, 'Iris')
  assert.equal(next.source.id, tickets[0].id)
  assert.ok(next.trace.every((s) => s.agent === 'Finn'))
  assert.throws(() => asRecord(next, 'loop', scope))
  assert.equal((await run(tickets[1], store, { scope: 'another' })).route, 'review')
  assert.equal((await run(tickets[1], store, { isolated: true })).route, 'review')
})
test('an obsolete, unapproved, incompatible or unrelated fix must never be used', async () => {
  const a = await run(tickets[0], plainStore())
  const valid = asRecord(a, 'approved', scope)
  for (const change of [
    { revision: 0 },
    { approved: false },
    { article: 'KB-02' },
    { family: 'another' },
    { scope: 'bad' },
    { major: 5 },
    { kind: 'note' },
  ]) {
    const store = { search: async () => [{ ...valid, ...change }] }
    assert.equal((await run(tickets[1], store)).route, 'review')
  }
  const store = plainStore([valid])
  const v5 = await run(tickets[4], store)
  assert.equal(v5.route, 'review')
  assert.equal(v5.blocked[0].id, tickets[0].id)
  assert.equal(v5.article.id, 'KB-02')
  assert.match(v5.text, /Software/)
  await store.put(asRecord(v5, v5.text, scope))
  assert.equal((await run(tickets[5], store)).source.id, tickets[4].id)
  assert.equal((await run(tickets[2], store)).source.id, tickets[0].id)
})
test('hold back unsupported versions and unclear requests before storage', async () => {
  const store = { search: async () => assert.fail('unexpected search') }
  for (const edit of [{ version: '6.0' }, { subject: 'Question', body: 'Hi, can I get help?' }]) {
    assert.equal((await run({ ...tickets[0], ...edit }, store)).route, 'clarify')
  }
})
test('diagnosis does not consume ground truth or ticket identity', async () => {
  for (const t of tickets) {
    const result = await diagnose({ ...t, expected: 'wrong', id: 'arbitrary' }, plainStore(), { scope })
    assert.equal(result.intent.family, t.expected)
    assert.equal(result.route, 'review')
    assert.equal('expected' in result.ticket, false)
  }
})
test('zero KB hits and tool failures surface instead of using a hidden fallback', async () => {
  await assert.rejects(
    run(tickets[0], { search: async () => [], lookup: async () => [] }),
    /not returned/,
  )
  await assert.rejects(
    run(tickets[0], {
      search: async () => {
        throw Error('offline')
      },
    }),
    /offline/,
  )
})
test('paired local replay matches the recorded Meko decisions, tokens and step counts', async () => {
  const recorded = JSON.parse(readFileSync(new URL('../evaluation/meko.json', import.meta.url)))
  const memory = plainStore()
  const inspect = (t, isolated) => run(t, memory, { isolated })
  const approve = (d) => memory.put(asRecord(d, d.text, scope))
  for (const isolated of [true, false]) {
    const rows = await runArm({ inspect, approve, isolated, countTokens })
    const project = ({ id, route, source, steps, tokens, correct, article, blocked }) => ({
      id,
      route,
      source,
      steps,
      tokens,
      correct,
      article,
      blocked,
    })
    assert.deepEqual(rows.map(project), recorded[isolated ? 'control' : 'shared'].map(project))
  }
  const { control, shared } = recorded
  assert.deepEqual(summarize(control, shared), recorded.summary)
  const ids = new Map(shared.map((row) => [row.id, row.write]))
  for (const row of shared.filter((row) => row.source)) {
    assert.ok(row.read)
    assert.equal(row.read, ids.get(row.source))
    assert.ok(row.receipts.find((x) => x.tool === 'context_search').ids.includes(row.read))
  }
  assert.equal(recorded.summary.shared.correct, 48)
  assert.equal(recorded.summary.shared.reused, 32)
})
