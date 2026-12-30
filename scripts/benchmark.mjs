import { countTokens } from 'gpt-tokenizer/encoding/o200k_base'
import { writeFile } from 'node:fs/promises'
import { asRecord, diagnose, plainStore } from '../src/engine.mjs'
import { runArm, summarize } from '../src/experiment.mjs'
import { configured, inspectLive, approveLive } from '../server/workspace.mjs'
import { tickets } from '../data/cases.mjs'

const live = process.argv.includes('--meko')
const store = live ? configured() : plainStore()
const scope = 'rc-' + crypto.randomUUID()
const inspect = (ticket, isolated) =>
  live ? inspectLive(ticket, store, { scope, isolated }) : diagnose(ticket, store, { scope, isolated })
async function approve(answer) {
  if (live) return approveLive(answer, answer.text, store, scope)
  return store.put(asRecord(answer, answer.text, scope))
}
await inspect(tickets[0], true)
const control = await runArm({ inspect, approve, countTokens, isolated: true })
const shared = await runArm({ inspect, approve, countTokens, isolated: false })
const summary = summarize(control, shared)
const data = {
  backend: live ? 'Meko Local' : 'In-process',
  run: scope,
  created: new Date().toISOString(),
  summary,
  control,
  shared,
}
console.table(summary)
const json = JSON.stringify(data, null, 2) + '\n'
if (live) {
  const receipt = await store.callTool('artifact_put', {
    filename: 'relaycase-evaluation.json',
    content_type: 'application/json',
    content_base64: Buffer.from(json).toString('base64'),
    agent_id: 'Eval',
    conversation_id: crypto.randomUUID(),
  })
  console.log('Meko report artifact', receipt.artifact_id)
}
const target = live
  ? process.argv.includes('--replace')
    ? 'evaluation/meko.json'
    : 'evaluation/latest.json'
  : 'evaluation/local.json'
await writeFile(target, json)
console.log('Saved', target)
