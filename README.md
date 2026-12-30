# Relaycase

**Can the next support agent use yesterday’s fix?** On Frameflow 4, a stalled export can mean a stale render index. On version 5 the same symptom calls for a different encoder. Relaycase lets an agent reuse an approved answer across conversations and shows exactly when to stop and escalate.

[Try the inbox](https://prokiller67-crypto.github.io/relaycase/) · [Watch the 75-second walkthrough](https://prokiller67-crypto.github.io/relaycase/watch.html) · [Pitch deck](public/Relaycase-pitch.pptx) · [Recorded Meko run](evaluation/meko.json)

Built for **ContextCon · Challenge 2 · Never Solve It Twice**. Frameflow, the support manual and all 48 tickets are fictional. No customer messages are sent.

![A Frameflow ticket, Iris’s proposed answer, and the agent decision trail](public/desk.jpg)

## Try the handoff

1. Open **FF-1042**. Finn searches memory. Iris retrieves the support guide when no approved answer fits. Edit the suggested fix if you like, then choose **Approve & remember**.
2. Choose **Open next match** for **FF-1043**. Kit uses different words. Finn retrieves the reviewed fix from Mara’s ticket and checks the major version, handbook article and revision. Follow the green link to the source.
3. Open **FF-1046**. The version guard rejects the earlier fix. Expand **Excluded incompatible fixes** to see why. Approve the new remedy and open **FF-1047** to see version 5 reuse.
4. In **Benchmark**, compare both groups or switch between memory off and on. Open any row, then export the full run. In **Inbox**, the download icon exports an individual decision. In live mode, compare the specialist’s memory ID with Finn’s retrieval receipt.

**Browser demo.** GitHub Pages runs the trained text classifier and decision policy locally with a browser memory store. Use **+** to try another synthetic message, or start a fresh workspace to repeat the walkthrough. The benchmark displays a recorded run on Meko Local. The public page has no connection to a private server or credentials.

**Live app.** The video and reference evaluation use real Meko Local through MCP. Each agent has a separate conversation. The server only accepts the included synthetic tickets, and uses Meko for retrieval, knowledge, approved fixes, conversation turns and an evaluation artifact. A failed MCP request surfaces as an error.

## Run it

Use Node.js 22.13 or later and npm. The browser-only app also runs on Node 20.19+.

~~~sh
npm ci
npm test
npm run dev
~~~

For live mode, start [Meko Local](https://docs.mekodata.ai/quick-start/) and wait for the context engine to report ready. Run the following from the project root. The initial connect creates a dedicated datapack and a gitignored, owner-only .env using the local CLI token. Never commit that file. Seeding indexes eight version comparisons.

~~~sh
meko status
npm run connect
npm run seed
npm run build
npm start
~~~

Open **http://127.0.0.1:4317/**. For a custom port, set MEKO_ENDPOINT to the local MCP URL before connecting. Subsequent runs need only Meko running and npm start. For a clean install without a system Meko binary, see the [isolated build instructions](docs/run.md).

~~~sh
MEKO_LIVE_SMOKE=1 npm run smoke
npm run bench -- --meko
~~~

The smoke test reads a synthetic record from a new Node process and checks scope isolation. The benchmark writes a fresh report to evaluation/latest.json and stores it as a Meko artifact. The committed run remains unchanged. Run npm run bench for the in-process control without Meko.

## What changed with memory?

The same 48 tickets ran in two modes. There are eight issue families and two major releases per family. A first occurrence means the first example of an issue and major version. A repeat is a later example of that combination.

| Mean per ticket | First 16, off | First 16, on | Repeat 32, off | Repeat 32, on |
|---|---:|---:|---:|---:|
| Decision time (ms) | 79.90 | 91.72 | 77.91 | 18.29 |
| Context tokens | 257.81 | 279.50 | 249.09 | 114.81 |
| Workflow steps | 6.00 | 6.50 | 6.00 | 4.25 |

On the 32 repeat tickets, memory reduced mean decision time by **76.5%** and mean context size by **53.9%**. The initial lookup added 11.82 ms on average for new cases. Both modes matched all 48 expected handbook answers. There were 16 specialist reviews with memory and 48 without it. The compatibility guard excluded at least one incompatible candidate on 16 tickets. Eight of those also had a valid match.

This is a small synthetic replay. It excludes human waiting and subsequent writes, uses a scripted reviewer, and measures context with the o200k_base tokenizer. There is no paid LLM call. The numbers describe software work on one machine. They do not estimate human resolution times, production accuracy or cost savings. See [method and limitations](docs/evaluation.md).

## Implementation

| Component | Job |
|---|---|
| [Finn](src/classifier.mjs) | Learns issue centroids and example vectors from 80 training phrasings plus handbook terms. Low-evidence and unsupported inputs request clarification. |
| [Decision policy](src/engine.mjs) | Checks the exact scope, approval, issue, version, KB ID and revision. A miss routes the request to Iris, the handbook specialist. |
| [Meko workspace](server/workspace.mjs) | Opens agent conversations, runs context_search and knowledgebase_search, checks retrieved evidence, logs decisions and persists review edits with memory_add. |
| [MCP transport](server/meko.mjs) | Negotiates HTTP sessions, handles JSON and SSE, checks write receipts and filters scope before and after retrieval on Meko Local. |
| [Paired replay](scripts/benchmark.mjs) | Scores each draft against the expected answer and saves the report through artifact_put. |

The responders use a fitted text classifier, Meko’s local neural retrieval and explicit policies. Replies draw from verified instructions or a human edit. This keeps the decision reproducible without an external generative model. Approval is a local demo action, not a production identity or permission system.

[Integration details](docs/meko.md) · [Synthetic tickets](data/cases.mjs) · [Manual and training phrases](data/manual.mjs)

Development, synthetic data, presentation and narration were created with AI assistance. The demo uses screen captures of the running local app with zooms, highlights and captions.
