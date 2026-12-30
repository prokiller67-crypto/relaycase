import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { createMekoStore } from '../server/meko.mjs'

const FACT = 'The synthetic Relaycase purple compass approves a glacier ferry crossing on Tuesday.'

function config() {
  if (process.env.MEKO_LIVE_SMOKE !== '1') {
    throw new Error(
      'Set MEKO_LIVE_SMOKE=1 to write and retrieve a synthetic record in the real Meko datapack.',
    )
  }
  const apiKey = process.env.MEKO_API_KEY
  const datapack = process.env.MEKO_DATAPACK_ID || process.env.MEKO_DATAPACK
  if (!apiKey || !datapack) {
    throw new Error(
      'Set MEKO_API_KEY and MEKO_DATAPACK_ID. For local Meko, also set MEKO_ENDPOINT to its MCP URL.',
    )
  }
  return {
    apiKey,
    datapack,
    endpoint: process.env.MEKO_ENDPOINT || process.env.MEKO_MCP_URL || undefined,
  }
}

function sample(scope) {
  return {
    id: `${scope}:fact`,
    scope,
    kind: 'smoke',
    text: FACT,
    evidence: { synthetic: true, version: 1 },
  }
}

async function readFromFreshProcess(options, scope, conversationId, memoryId) {
  const reviewer = createMekoStore({ ...options, agentId: 'relaycase:smoke-reader' })
  const matches = await reviewer.search({ query: FACT, scope, conversationId, limit: 10 })
  assert.deepEqual(
    matches,
    [{ ...sample(scope), _mekoId: memoryId }],
    'Fresh process did not retrieve the exact saved record.',
  )
  const unrelated = await reviewer.search({
    query: FACT,
    scope: `${scope}-unrelated`,
    conversationId,
    limit: 10,
  })
  assert.equal(unrelated.length, 0, 'A record crossed the scenario boundary.')
  console.log(
    JSON.stringify({
      tool: matches.trace.tool,
      agentId: matches.trace.agentId,
      conversationId: matches.trace.conversationId,
      memoryIds: matches.trace.memoryIds,
      otherScopeMatches: unrelated.length,
    }),
  )
}

async function run() {
  const options = config()
  const [, , mode, ...args] = process.argv
  if (mode === '--read') return readFromFreshProcess(options, ...args)
  if (mode !== undefined) throw new Error('Run the Meko smoke script without arguments.')

  const scope = `relaycase-smoke-${randomUUID()}`
  const agentId = 'relaycase:smoke-writer'
  const writer = createMekoStore({ ...options, agentId })
  const conversation = await writer.callTool('conversation_create', {
    agent_id: agentId,
    session_id: randomUUID().replaceAll('-', ''),
    title: 'Relaycase synthetic integration smoke',
  })
  assert.equal(
    typeof conversation.id,
    'string',
    'Meko did not confirm the synthetic trace conversation.',
  )
  const write = await writer.put(sample(scope), { conversationId: conversation.id })
  const child = spawnSync(
    process.execPath,
    [fileURLToPath(import.meta.url), '--read', scope, conversation.id, write.id],
    {
      encoding: 'utf8',
      timeout: 100_000,
    },
  )
  if (child.error || child.status !== 0) {
    throw new Error(
      `Fresh Meko process check failed: ${child.error?.code || child.stderr.trim() || child.status}`,
    )
  }
  console.log(
    JSON.stringify({ scope, write, read: JSON.parse(child.stdout), freshProcess: true }, null, 2),
  )
}

try {
  await run()
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
