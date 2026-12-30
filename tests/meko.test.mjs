import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import test from 'node:test'
import { createMekoClient, createMekoStore } from '../server/meko.mjs'

const API_KEY = 'fixture-only-bearer-token'
const DATAPACK = '0c096d79-b296-46ac-ac39-a656cabb2211'
const VERSION = '2025-06-18'
const RECORD = {
  id: 'handoff-a',
  scope: 'scope-a',
  kind: 'handoff',
  text: 'The sandbox uses a synthetic purple compass.',
  evidence: [{ quoted: 'A "compass".\nSecond line.', version: 3 }],
}

function wrapped(value) {
  const text = JSON.stringify(value)
  return {
    content: [{ type: 'text', text }],
    structuredContent: { result: text },
  }
}

async function fakeMeko(t, onTool, { useSession = true, useSse = false } = {}) {
  const seen = []
  const issues = []
  const ready = new Set()
  let latestSession
  let sessionCount = 0

  const server = createServer(async (req, res) => {
    try {
      const chunks = []
      for await (const chunk of req) chunks.push(chunk)
      const body = JSON.parse(Buffer.concat(chunks))
      seen.push(body)
      assert.equal(req.method, 'POST')
      assert.equal(req.url, '/mcp')
      assert.equal(req.headers.authorization, `Bearer ${API_KEY}`)
      assert.equal(req.headers.accept, 'application/json, text/event-stream')
      assert.equal(req.headers['content-type'], 'application/json')
      assert.equal(body.jsonrpc, '2.0')
      const send = (result) => {
        const rpc = { jsonrpc: '2.0', id: body.id, result }
        if (useSse && body.method === 'tools/call') {
          res.writeHead(200, { 'Content-Type': 'text/event-stream' })
          res.write(': keepalive\r\n\r\n')
          res.write('event: message\r\ndata: {"jsonrpc":"2.0","method":"notifications/message"}\r\n\r\n')
          res.write(`event: message\r\ndata: ${JSON.stringify(rpc)}\r\n`)
          res.write('\r\n')
          return
        }
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify(rpc))
      }
      if (body.method === 'initialize') {
        assert.equal(body.params.protocolVersion, VERSION)
        assert.equal(req.headers['mcp-session-id'], undefined)
        latestSession = `session-${++sessionCount}`
        if (useSession) res.setHeader('Mcp-Session-Id', latestSession)
        send({
          protocolVersion: VERSION,
          serverInfo: { name: 'Meko', version: 'fixture' },
          capabilities: { tools: {} },
        })
        return
      }

      const session = req.headers['mcp-session-id']
      assert.equal(req.headers['mcp-protocol-version'], VERSION)
      assert.equal(useSession, session !== undefined)
      if (body.method === 'notifications/initialized') {
        assert.equal(body.id, undefined)
        ready.add(session)
        res.writeHead(202).end()
        return
      }
      assert.ok(ready.has(session))
      assert.equal(body.method, 'tools/call')
      assert.ok(Number.isSafeInteger(body.id))
      const result = await onTool(body.params.name, body.params.arguments, { req, res, session })
      if (!res.headersSent) send(result)
    } catch (error) {
      issues.push(error)
      if (!res.headersSent) res.writeHead(500).end()
      else res.destroy()
    }
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(async () => {
    server.closeAllConnections()
    await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())))
    assert.deepEqual(issues, [])
  })
  return { endpoint: `http://127.0.0.1:${server.address().port}/mcp`, seen }
}

test('round trips scoped JSON across freshly initialized agents on one datapack', async (t) => {
  const memories = []
  const { endpoint, seen } = await fakeMeko(t, (name, args) => {
    assert.equal(args.datapack_id, DATAPACK)
    assert.match(args.conversation_id, /^[a-f0-9]{32}$/)
    if (name === 'memory_add') {
      assert.equal(args.agent_id, 'relaycase:intake')
      const record = JSON.parse(args.text).record
      const metadata = JSON.parse(args.metadata)
      assert.equal(metadata.relaycase_scope, record.scope)
      assert.equal(metadata.relaycase_record_id, record.id)
      assert.equal(metadata.relaycase_kind, record.kind)
      const entry = { id: `memory-${memories.length + 1}`, event: 'ADD', memory: args.text, metadata }
      memories.push(entry)
      return wrapped({ results: [entry] })
    }
    assert.equal(name, 'context_search')
    assert.equal(args.agent_id, 'relaycase:reviewer')
    assert.equal(args.query, RECORD.text)
    assert.equal(args.force_source, 'memory')
    assert.deepEqual(JSON.parse(args.filters), { relaycase_scope: 'scope-a' })
    // A faulty provider returning mixed scopes still cannot cross the application scope check.
    return wrapped({
      results: {
        memory: [memories[1], memories[0], memories[0]],
        knowledge_base: null,
        conversation: null,
      },
    })
  })
  const config = { apiKey: API_KEY, datapack: DATAPACK, endpoint }
  const intake = createMekoStore({ ...config, agentId: 'relaycase:intake' })
  const [writeA, writeB] = await Promise.all([
    intake.put(RECORD),
    intake.put({ ...RECORD, scope: 'scope-b' }),
  ])
  const reviewer = createMekoStore({ ...config, agentId: 'relaycase:reviewer' })
  const rows = await reviewer.search({ query: RECORD.text, scope: 'scope-a', limit: 5 })

  assert.equal(writeA.tool, 'memory_add')
  assert.equal(writeA.agentId, 'relaycase:intake')
  assert.notEqual(writeA.conversationId, writeB.conversationId)
  assert.deepEqual(rows, [{ ...RECORD, _mekoId: writeA.id }])
  assert.deepEqual(rows.trace, {
    tool: 'context_search',
    datapack: DATAPACK,
    agentId: 'relaycase:reviewer',
    conversationId: writeA.conversationId,
    memoryIds: [writeA.id],
  })
  assert.equal(seen.filter(({ method }) => method === 'initialize').length, 2)
})

test('handles SSE tool replies and a stateless streamable MCP endpoint', async (t) => {
  const { endpoint } = await fakeMeko(
    t,
    (name, args) => {
      assert.equal(name, 'datapack_list')
      assert.deepEqual(args, {})
      return { content: [{ type: 'text', text: JSON.stringify([{ datapack_id: DATAPACK }]) }] }
    },
    { useSession: false, useSse: true },
  )
  const client = createMekoClient({ apiKey: API_KEY, endpoint, timeoutMs: 2_000 })
  assert.deepEqual(await client.callTool('datapack_list'), [{ datapack_id: DATAPACK }])
})

test('checks exact scope after ranking when the server does not support metadata filters', async (t) => {
  const { endpoint } = await fakeMeko(t, (name, args) => {
    assert.equal(name, 'context_search')
    assert.equal(args.filters, undefined)
    assert.equal(args.limit, 50)
    const match = { id: 'right', memory: JSON.stringify({ relaycase: 1, record: RECORD }) }
    const near = {
      id: 'wrong',
      memory: JSON.stringify({ relaycase: 1, record: { ...RECORD, scope: `${RECORD.scope}-other` } }),
    }
    return { structuredContent: { memory: [near, match] } }
  })
  const store = createMekoStore({ apiKey: API_KEY, datapack: DATAPACK, endpoint, scopeFilters: false })
  assert.deepEqual(await store.search({ query: RECORD.text, scope: RECORD.scope, limit: 1 }), [
    { ...RECORD, _mekoId: 'right' },
  ])
})

test('retries after a session-expired 404 and keeps the tool on its configured datapack', async (t) => {
  let calls = 0
  const { endpoint, seen } = await fakeMeko(t, (name, args, { res }) => {
    assert.equal(name, 'datapack_describe')
    assert.equal(args.datapack_id, DATAPACK)
    if (++calls === 1) return res.writeHead(404).end()
    return { structuredContent: { datapack_id: DATAPACK } }
  })
  const store = createMekoStore({ apiKey: API_KEY, datapack: DATAPACK, endpoint })
  assert.throws(
    () => store.callTool('datapack_describe', { datapack_id: 'elsewhere' }),
    /configured datapack/,
  )
  assert.deepEqual(await store.callTool('datapack_describe'), { datapack_id: DATAPACK })
  assert.equal(seen.filter(({ method }) => method === 'initialize').length, 2)
  assert.equal(calls, 2)
})

test('surfaces Meko errors and distinguishes an unavailable source from an empty search', async (t) => {
  const { endpoint } = await fakeMeko(t, (name, args) => {
    if (name === 'memory_add') {
      if (JSON.parse(args.text).record.id === 'legacy') {
        return { content: [{ type: 'text', text: `Error: invalid metadata ${API_KEY}` }] }
      }
      return wrapped({ error: 'datapack_access_denied', detail: API_KEY })
    }
    const memory = args.query === 'nothing' ? [] : null
    return wrapped({ results: { memory } })
  })
  const store = createMekoStore({ apiKey: API_KEY, datapack: DATAPACK, endpoint })
  await assert.rejects(store.put(RECORD), {
    code: 'datapack_access_denied',
    message: /datapack_access_denied/,
  })
  await assert.rejects(store.put({ ...RECORD, id: 'legacy' }), (error) => {
    assert.equal(error.code, 'tool_error')
    assert.ok(!error.message.includes(API_KEY))
    return true
  })
  assert.deepEqual(await store.search({ query: 'nothing', scope: RECORD.scope }), [])
  await assert.rejects(store.search({ query: 'unavailable', scope: RECORD.scope }), {
    code: 'memory_source_unavailable',
  })
})

test('requires confirmation for writes and never replays an ambiguous HTTP failure', async (t) => {
  const { endpoint, seen } = await fakeMeko(t, (name, args, { res }) => {
    assert.equal(name, 'memory_add')
    if (JSON.parse(args.text).record.id === 'unticketed') return wrapped({ results: [] })
    res.writeHead(503).end()
  })
  const store = createMekoStore({ apiKey: API_KEY, datapack: DATAPACK, endpoint })
  await assert.rejects(store.put({ ...RECORD, id: 'unticketed' }), { code: 'unconfirmed_write' })
  await assert.rejects(store.put(RECORD), { code: 'http_error', status: 503 })
  assert.equal(seen.filter(({ method }) => method === 'tools/call').length, 2)
})

test('does not follow redirects that could forward credentials', async () => {
  let received = 0
  const server = createServer((req, res) => {
    received++
    res.writeHead(307, { Location: '/tracking' }).end()
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  try {
    const endpoint = `http://127.0.0.1:${server.address().port}/mcp`
    const client = createMekoClient({ apiKey: API_KEY, endpoint })
    await assert.rejects(client.callTool('datapack_list'), { code: 'transport_error' })
    assert.equal(received, 1)
  } finally {
    server.closeAllConnections()
    await new Promise((resolve) => server.close(resolve))
  }
})
