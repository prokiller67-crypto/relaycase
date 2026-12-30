import { existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { writeFile } from 'node:fs/promises'
import { createMekoClient } from '../server/meko.mjs'
if (existsSync('.env')) throw Error('A configuration already exists. Use npm run seed or npm start.')
const endpoint = process.env.MEKO_ENDPOINT || 'http://127.0.0.1:7777/mcp'
const url = new URL(endpoint)
if (
  url.protocol !== 'http:' ||
  url.hostname !== '127.0.0.1' ||
  url.pathname !== '/mcp' ||
  url.search ||
  url.hash ||
  url.username ||
  url.password
)
  throw Error('Expected a local Meko endpoint')
const apiKey = execFileSync(process.env.MEKO_BIN || 'meko', ['token'], { encoding: 'utf8' }).trim()
const client = createMekoClient({ apiKey, endpoint })
const name = 'Relaycase-' + crypto.randomUUID().slice(0, 8)
const result = await client.callTool('datapack_create', { name, conversation_id: crypto.randomUUID() })
if (!result.datapack_id) throw Error('Meko did not return a new datapack.')
await writeFile(
  '.env',
  'MEKO_ENDPOINT=' +
    endpoint +
    '\nMEKO_API_KEY=' +
    apiKey +
    '\nMEKO_DATAPACK=' +
    result.datapack_id +
    '\n',
  { mode: 0o600, flag: 'wx' },
)
console.log('Connected to ' + name + ' on ' + url.host)
