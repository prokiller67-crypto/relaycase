# Meko integration

Relaycase keeps case handoffs and decisions in Meko. Each case run has a unique `scope`. The agent that writes a record and the agent that retrieves it can run in different processes while using the same Meko account and datapack.

## Configuration

Set `MEKO_ENDPOINT` to your Meko MCP endpoint, `MEKO_API_KEY` to its bearer credential, and `MEKO_DATAPACK` to the target datapack ID. For local Meko, `meko token` prints the client token, and `meko-cli datapacks --json` lists datapack IDs. Meko Cloud uses `https://mcp.mekodata.ai/mcp` with a user API key from **Settings → API Keys**. Keep the token in server-side environment configuration. [Meko quick start](https://docs.mekodata.ai/quick-start/) · [Meko MCP reference](https://docs.mekodata.ai/reference/mcp-server/)

The transport accepts HTTPS and loopback HTTP, sends the credential as a bearer header, and rejects redirects. It negotiates Streamable HTTP MCP over `initialize`, `notifications/initialized`, and `tools/call`. It accepts JSON and SSE responses and sends the negotiated MCP version and session header when applicable. Node.js provides the HTTP client. [MCP transport specification](https://modelcontextprotocol.io/specification/2025-06-18/basic/transports)

## Memory and retrieval

- `memory_add` persists the record as verbatim JSON in `text`. Relaycase writes searchable `relaycase_scope`, `relaycase_record_id`, and `relaycase_kind` metadata. It accepts a write when Meko returns an `ADD` event with the server-generated memory ID and the exact original text.
- `context_search` searches the memory source with the current agent and conversation for trace attribution. With local Meko, Relaycase passes the exact scope in the tool's `filters` metadata expression, which Meko applies before ranking. The adapter also verifies the exact scope in every returned record and deduplicates by the application record ID.
- Meko Cloud uses its documented tool arguments and Relaycase checks the exact scope after ranking up to 50 results. A busy shared datapack or a weak search query can exclude a relevant record from that window. The Local path was tested end to end. Cloud transport was tested only against a mock MCP server with Meko's response format. The one-command handbook seed requires Meko Local. The live smoke test below checks a configured deployment.
- Meko records these calls with datapack, agent, conversation, result counts, and retrieval steps. Relaycase exposes the Meko memory IDs on write confirmations and the search array's `trace.memoryIds`. Pass the ID returned by `conversation_create` to join agent calls to a stored conversation. [Meko datapack isolation](https://docs.mekodata.ai/concepts/datapacks/) · [Open-source Meko API and call log](https://github.com/yugabyte/meko/blob/main/src/meko/docs/api.md)

`createMekoStore({ apiKey, datapack, endpoint })` exposes `put(record, { agentId, conversationId })`, `search({ query, scope, limit, agentId, conversationId })`, and `callTool(name, args)`. The last method has a fixed datapack and exposes the decoded Meko response for knowledge and conversation tools. `createMekoClient({ apiKey, endpoint })` exposes `callTool` for discovery tools such as `datapack_list`.

Meko's semantic ranking can return no hits for an unrelated query. A missing memory source, tool error, transport failure, or unconfirmed write surfaces as an error. A write that loses its response may have reached Meko. The app leaves that recovery to the caller and deduplicates repeated logical IDs during retrieval.

## Verification

Run the transport tests against a loopback fixture.

```sh
node --test tests/meko.test.mjs
```

Run the live smoke test with a disposable datapack or a datapack designated for Relaycase demos.

```sh
MEKO_LIVE_SMOKE=1 npm run smoke
```

The smoke test creates a synthetic trace conversation and saves a fact in a unique scope. A new Node.js process running as the reader agent retrieves the exact record, checks that another scope returns zero matches, and prints the observed tool names, agent IDs, conversation ID, and memory ID. The synthetic conversation and record remain available for inspection in Meko.
