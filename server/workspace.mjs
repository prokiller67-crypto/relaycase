import { randomUUID } from 'node:crypto'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { manual } from '../data/manual.mjs'
import { asRecord, diagnose } from '../src/engine.mjs'
import { createMekoStore } from './meko.mjs'

export function configured() {
  const { MEKO_API_KEY: apiKey, MEKO_DATAPACK: datapack, MEKO_ENDPOINT: endpoint } = process.env
  if (!apiKey || !datapack || !endpoint)
    throw Error('Configure MEKO_API_KEY, MEKO_DATAPACK and MEKO_ENDPOINT in .env')
  return createMekoStore({ apiKey, datapack, endpoint })
}

export function handbookPage(family) {
  return manual
    .filter((item) => item.family === family)
    .map((a) =>
      [a.id + ' | Frameflow ' + a.major + ' | ' + a.title, a.diagnosis, a.fix, a.verify].join('\n'),
    )
    .join('\n\n')
}

// Seed one short, indivisible comparison per issue. Reject stale, unverified content at read time.
export async function indexHandbook(store) {
  const directory = await mkdtemp(join(tmpdir(), 'relaycase-'))
  const actor = { agent_id: 'Iris', conversation_id: randomUUID().replaceAll('-', '') }
  try {
    for (const family of new Set(manual.map((a) => a.family))) {
      const path = join(directory, family + '.txt')
      await writeFile(path, handbookPage(family), 'utf8')
      let status = await store.callTool('knowledgebase_upload_file', { path, ...actor })
      for (let n = 0; n < 60 && status.state !== 'completed'; n++) {
        if (status.state === 'failed') throw Error('Indexing failed for ' + family)
        await wait(400)
        status = await store.callTool('knowledgebase_document_status', {
          document_key: status.document_key || status.key,
          ...actor,
        })
      }
      if (status.state !== 'completed') throw Error('Indexing timed out for ' + family)
      console.log('Indexed', family)
    }
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}

function session(store, scope, ticket) {
  const conversations = {},
    events = []
  async function actor(agent) {
    if (!conversations[agent]) {
      const result = await store.callTool('conversation_create', {
        agent_id: agent,
        session_id: randomUUID(),
        title: ticket.id + ' / ' + agent + ' / ' + ticket.subject,
        metadata: JSON.stringify({ relaycase_scope: scope, issue: ticket.id }),
      })
      if (!result.id) throw Error('Missing conversation receipt')
      conversations[agent] = result.id
      events.push({ tool: 'conversation_create', agent, id: result.id })
    }
    return conversations[agent]
  }
  const port = {
    live: true,
    async search(meta) {
      const conversationId = await actor('Finn')
      const items = await store.search({ ...meta, conversationId })
      events.push({ tool: 'context_search', agent: 'Finn', ids: items.map((m) => m._mekoId || m.id) })
      return items
    },
    async lookup({ query, article }) {
      const conversation_id = await actor('Iris')
      const result = await store.callTool('knowledgebase_search', {
        query,
        limit: 12,
        conversation_id,
        agent_id: 'Iris',
      })
      const norm = (s) => s.replace(/\s+/g, ' ').trim()
      const chunk = result.results.find((r) =>
        norm(r.chunk_text).includes(norm(handbookPage(article.family))),
      )
      if (!chunk)
        throw Error(
          'Verified handbook entry ' +
            article.id +
            ' was not retrieved. Run npm run seed and check the datapack.',
        )
      events.push({
        tool: 'knowledgebase_search',
        agent: 'Iris',
        id: chunk.document_id,
        match: chunk.match_type,
      })
      return manual.filter((a) => a.family === article.family)
    },
  }
  return {
    port,
    events,
    async finish(outcome) {
      for (const agent_id of new Set(outcome.trace.map((s) => s.agent))) {
        const conversation_id = await actor(agent_id)
        const actions = outcome.trace.filter((s) => s.agent === agent_id)
        const msg = await store.callTool('conversation_add_message', {
          conversation_id,
          agent_id,
          input: ticket.subject + '\n' + ticket.body + '\nFrameflow ' + ticket.version,
          output:
            agent_id === 'Finn' && outcome.route === 'review'
              ? 'Escalated to Iris for review'
              : outcome.text,
          metadata: JSON.stringify({
            route: outcome.route,
            steps: actions.map((s) => s.tool),
            source: outcome.source?.id,
          }),
        })
        events.push({ tool: 'conversation_add_message', agent: agent_id, id: msg.message_id })
      }
      outcome.receipts = events
      outcome.conversations = conversations
    },
  }
}

export async function inspectLive(input, store, options) {
  const start = performance.now()
  const run = session(store, options.scope, input)
  const answer = await diagnose(input, run.port, options)
  await run.finish(answer)
  answer.elapsed = +(performance.now() - start).toFixed(2)
  return answer
}

export async function approveLive(answer, text, store, scope) {
  const record = asRecord(answer, text, scope)
  const receipt = await store.put(record, { agentId: 'Iris', conversationId: answer.conversations.Iris })
  return { ...record, _mekoId: receipt.id }
}
