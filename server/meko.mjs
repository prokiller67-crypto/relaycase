import { createHash } from 'node:crypto'

export const MEKO_CLOUD_ENDPOINT = 'https://mcp.mekodata.ai/mcp'

const PROTOCOL_VERSION = '2025-06-18'
const SUPPORTED_VERSIONS = new Set(['2025-03-26', PROTOCOL_VERSION, '2025-11-25'])
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])
const MAX_RESPONSE_BYTES = 8 * 1024 * 1024
const MAX_RECORD_BYTES = 8 * 1024
const MAX_SEARCH_LIMIT = 50
const ADD_TOOL = 'memory_add'
const SEARCH_TOOL = 'context_search'

export class MekoError extends Error {
  constructor(message, { code, status } = {}) {
    super(message)
    this.name = 'MekoError'
    this.code = code
    this.status = status
  }
}

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function hasText(value) {
  return typeof value === 'string' && value.trim().length > 0
}

function endpointUrl(endpoint) {
  const url = new URL(endpoint)
  const secure =
    url.protocol === 'https:' || (url.protocol === 'http:' && LOOPBACK_HOSTS.has(url.hostname))
  if (!secure || url.username || url.password || url.search || url.hash) {
    throw new TypeError(
      'Meko endpoint must be an HTTPS URL or a loopback HTTP URL without credentials, a query, or a fragment.',
    )
  }
  return url
}

function parseJson(text) {
  try {
    return JSON.parse(text)
  } catch {
    throw new MekoError('Meko returned invalid JSON.', { code: 'invalid_json' })
  }
}

async function readRpc(response, id) {
  const mime = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
  const streaming = mime === 'text/event-stream'
  if ((!streaming && mime !== 'application/json') || !response.body) {
    await response.body?.cancel()
    throw new MekoError('Meko returned an unsupported MCP response.', { code: 'invalid_response' })
  }

  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffered = ''
  let bytes = 0
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      bytes += value.byteLength
      if (bytes > MAX_RESPONSE_BYTES) {
        throw new MekoError('Meko response exceeded the size limit.', { code: 'response_too_large' })
      }
      buffered += decoder.decode(value, { stream: true })
      if (!streaming) continue

      // An SSE response may keep the connection open after delivering this RPC result.
      let boundary
      while ((boundary = /\r?\n\r?\n/.exec(buffered))) {
        const event = buffered.slice(0, boundary.index)
        buffered = buffered.slice(boundary.index + boundary[0].length)
        const data = event
          .split(/\r?\n/)
          .filter((line) => line.startsWith('data:'))
          .map((line) => line.slice(5).replace(/^ /, ''))
          .join('\n')
        if (!data) continue
        const rpc = parseJson(data)
        if (rpc?.id === id) return rpc
      }
    }
    if (streaming) {
      throw new MekoError('Meko closed the event stream before returning the MCP result.', {
        code: 'missing_result',
      })
    }
    return parseJson(buffered + decoder.decode())
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}

function unpackToolResult(result, name, apiKey) {
  const contentText = result?.content?.find?.((part) => part?.type === 'text')?.text
  const structured = result?.structuredContent
  let data
  if (isObject(structured) && Object.hasOwn(structured, 'result')) {
    data = structured.result
  } else {
    data = structured ?? contentText
  }

  if (typeof data === 'string') {
    if (result?.isError || /^\s*(?:error|failed)\b/i.test(data)) {
      // Legacy Meko replies and SDK errors can contain raw request data.
      throw new MekoError(`Meko ${name} failed.`, { code: 'tool_error' })
    }
    data = parseJson(data)
  }

  const error = data?.error ?? data?.detail?.error ?? data?.detail?.code
  if (
    result?.isError ||
    error ||
    (data?.detail && (data.status >= 400 || !Object.hasOwn(data, 'status')))
  ) {
    const code =
      typeof error === 'string' && /^[a-zA-Z][a-zA-Z0-9_]{1,63}$/.test(error) && !error.includes(apiKey)
        ? error
        : 'tool_error'
    throw new MekoError(`Meko ${name} failed (${code}).`, { code })
  }
  if (!isObject(data) && !Array.isArray(data)) {
    throw new MekoError(`Meko ${name} returned an unexpected payload.`, { code: 'invalid_tool_result' })
  }
  return data
}

// Use the unscoped client for administrative discovery, such as datapack_list.
export function createMekoClient({
  apiKey,
  endpoint = MEKO_CLOUD_ENDPOINT,
  timeoutMs = 30_000,
  fetchImpl = globalThis.fetch,
} = {}) {
  const url = endpointUrl(endpoint)
  if (typeof apiKey !== 'string' || !/^[A-Za-z0-9._~+/-]+=*$/.test(apiKey)) {
    throw new TypeError('A valid Meko bearer API key or local client token is required.')
  }
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 300_000) {
    throw new TypeError('Meko timeoutMs must be an integer between 1 and 300000.')
  }
  let nextId = 0
  let initialization

  async function post(method, params, session, { notification = false } = {}) {
    const id = notification ? undefined : ++nextId
    const headers = {
      Authorization: `Bearer ${apiKey}`,
      Accept: 'application/json, text/event-stream',
      'Content-Type': 'application/json',
    }
    if (session?.version) headers['MCP-Protocol-Version'] = session.version
    if (session?.id) headers['Mcp-Session-Id'] = session.id
    const signal = AbortSignal.timeout(timeoutMs)
    try {
      const response = await fetchImpl(url, {
        method: 'POST',
        headers,
        body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
        redirect: 'error',
        signal,
      })
      if (!response.ok) {
        await response.body?.cancel()
        throw new MekoError(`Meko MCP ${method} returned HTTP ${response.status}.`, {
          code: 'http_error',
          status: response.status,
        })
      }
      if (notification) {
        await response.body?.cancel()
        return
      }
      const rpc = await readRpc(response, id)
      if (rpc?.jsonrpc !== '2.0' || rpc.id !== id) {
        throw new MekoError(`Meko MCP ${method} returned an invalid JSON-RPC envelope.`, {
          code: 'invalid_rpc',
        })
      }
      if (rpc.error) {
        const code = Number.isSafeInteger(rpc.error.code) ? rpc.error.code : 'rpc_error'
        throw new MekoError(`Meko MCP ${method} failed (${code}).`, { code })
      }
      if (!Object.hasOwn(rpc, 'result')) {
        throw new MekoError(`Meko MCP ${method} omitted the result.`, { code: 'missing_result' })
      }
      return { result: rpc.result, sessionId: response.headers.get('mcp-session-id') }
    } catch (error) {
      if (error instanceof MekoError) throw error
      if (signal.aborted) {
        throw new MekoError(`Meko MCP ${method} timed out.`, { code: 'timeout' })
      }
      throw new MekoError(`Meko MCP ${method} could not complete its HTTP request.`, {
        code: 'transport_error',
      })
    }
  }

  async function initialize() {
    const { result, sessionId } = await post('initialize', {
      protocolVersion: PROTOCOL_VERSION,
      capabilities: {},
      clientInfo: { name: 'relaycase', version: '1.0.0' },
    })
    if (!SUPPORTED_VERSIONS.has(result?.protocolVersion) || !isObject(result?.capabilities?.tools)) {
      throw new MekoError('Meko MCP negotiation did not return a supported tools protocol.', {
        code: 'invalid_initialize',
      })
    }
    if (sessionId !== null && !/^[\x21-\x7e]+$/.test(sessionId)) {
      throw new MekoError('Meko MCP returned an invalid session ID.', { code: 'invalid_session' })
    }
    const session = { id: sessionId, version: result.protocolVersion }
    await post('notifications/initialized', undefined, session, { notification: true })
    return session
  }

  function getSession() {
    initialization ??= initialize().catch((error) => {
      initialization = undefined
      throw error
    })
    return initialization
  }

  async function callTool(name, args = {}) {
    if (typeof name !== 'string' || !/^[a-z][a-z0-9_]*$/.test(name) || !isObject(args)) {
      throw new TypeError('Provide a valid Meko tool name and arguments object.')
    }
    const params = { name, arguments: args }
    const pending = getSession()
    const session = await pending
    let reply
    try {
      reply = await post('tools/call', params, session)
    } catch (error) {
      if (!session.id || error.status !== 404) throw error
      // A session-expired 404 precedes tool execution. Other failures may have committed a write.
      if (initialization === pending) initialization = undefined
      reply = await post('tools/call', params, await getSession())
    }
    return unpackToolResult(reply.result, name, apiKey)
  }

  return { callTool }
}

function isRecord(value) {
  return isObject(value) && ['id', 'scope', 'kind', 'text'].every((key) => hasText(value[key]))
}

function decodeRecord(memory, scope) {
  if (typeof memory?.memory !== 'string' || !hasText(memory.id)) return
  let envelope
  try {
    envelope = JSON.parse(memory.memory)
  } catch {
    return
  }
  if (envelope?.relaycase === 1 && isRecord(envelope.record) && envelope.record.scope === scope) {
    return { ...envelope.record, _mekoId: memory.id }
  }
}

function conversationForScope(scope) {
  return createHash('sha256').update('relaycase:').update(scope).digest('hex').slice(0, 32)
}

export function createMekoStore({
  apiKey,
  datapack,
  endpoint = MEKO_CLOUD_ENDPOINT,
  agentId = 'relaycase',
  scopeFilters = LOOPBACK_HOSTS.has(endpointUrl(endpoint).hostname),
  timeoutMs,
  fetchImpl,
} = {}) {
  if (!hasText(datapack) || datapack !== datapack.trim() || !hasText(agentId)) {
    throw new TypeError('A Meko datapack ID and agent ID are required.')
  }
  const client = createMekoClient({ apiKey, endpoint, timeoutMs, fetchImpl })

  function callTool(name, args = {}) {
    if (!isObject(args) || (Object.hasOwn(args, 'datapack_id') && args.datapack_id !== datapack)) {
      throw new TypeError('Meko store calls must use the configured datapack.')
    }
    return client.callTool(name, { ...args, datapack_id: datapack })
  }

  function attribution(
    scope,
    { agentId: actor = agentId, conversationId = conversationForScope(scope) } = {},
  ) {
    if (!hasText(actor) || !hasText(conversationId)) {
      throw new TypeError('Meko agent ID and conversation ID must be nonempty strings.')
    }
    return { agent_id: actor, conversation_id: conversationId }
  }

  async function put(record, options) {
    if (!isRecord(record)) {
      throw new TypeError('Meko records require nonempty id, scope, kind, and text strings.')
    }
    const text = JSON.stringify({ relaycase: 1, record })
    if (Buffer.byteLength(text) > MAX_RECORD_BYTES) {
      throw new RangeError(`Meko record exceeds ${MAX_RECORD_BYTES} bytes.`)
    }
    const actor = attribution(record.scope, options)
    const response = await callTool(ADD_TOOL, {
      ...actor,
      text,
      metadata: JSON.stringify({
        relaycase_scope: record.scope,
        relaycase_record_id: record.id,
        relaycase_kind: record.kind,
      }),
    })
    const memory =
      Array.isArray(response.results) && response.results.length === 1 && response.results[0]
    if (!hasText(memory?.id) || memory.event !== 'ADD' || memory.memory !== text) {
      throw new MekoError('Meko memory_add did not confirm the exact record.', {
        code: 'unconfirmed_write',
      })
    }
    return {
      id: memory.id,
      tool: ADD_TOOL,
      datapack,
      agentId: actor.agent_id,
      conversationId: actor.conversation_id,
    }
  }

  async function search({ query, scope, limit = 10, agentId: actor, conversationId } = {}) {
    if (!hasText(query) || !hasText(scope)) {
      throw new TypeError('Meko search requires a query and exact scope.')
    }
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > MAX_SEARCH_LIMIT) {
      throw new RangeError(`Meko search limit must be an integer between 1 and ${MAX_SEARCH_LIMIT}.`)
    }
    const identity = attribution(scope, { agentId: actor, conversationId })
    const params = {
      ...identity,
      query,
      force_source: 'memory',
      limit: scopeFilters ? limit : MAX_SEARCH_LIMIT,
    }
    if (scopeFilters) params.filters = JSON.stringify({ relaycase_scope: scope })
    const response = await callTool(SEARCH_TOOL, params)
    const memories = response.results?.memory ?? response.memory
    if (!Array.isArray(memories)) {
      throw new MekoError('Meko context_search did not return a usable memory source.', {
        code: 'memory_source_unavailable',
      })
    }
    const matches = []
    const recordIds = new Set()
    for (const memory of memories) {
      const record = decodeRecord(memory, scope)
      if (!record || recordIds.has(record.id)) continue
      matches.push(record)
      recordIds.add(record.id)
      if (matches.length === limit) break
    }
    Object.defineProperty(matches, 'trace', {
      value: {
        tool: SEARCH_TOOL,
        datapack,
        agentId: identity.agent_id,
        conversationId: identity.conversation_id,
        memoryIds: matches.map((record) => record._mekoId),
      },
    })
    return matches
  }

  return { put, search, callTool }
}
