# Run a separate Meko Local instance

If you have Meko already, use the [normal setup](../README.md#run-it). For a dedicated local build, the optional helper uses the exact source revision used in the demo. It does not install a login service, connect a coding assistant or change shell profiles.

## Prerequisites

Use a supported host (Apple Silicon on macOS 14+ or Linux x64/arm64), Node 22.13+, npm, Go 1.26, a C compiler, make, tar and curl. Keep the checkout path short for Unix domain sockets. Allow roughly 2 GB of free space and network access on the first run for source and model downloads.

~~~sh
npm ci
npm run meko:local
npm run build
npm start
~~~

The helper builds inside .local, starts Meko on 127.0.0.1 port 17836, waits for its context engine, creates a dedicated datapack on the first run, then indexes the handbook. A local .env holds the client credential and datapack ID. The browser talks to the app at http://127.0.0.1:4317/. Stop the app with Ctrl-C. Stop this dedicated Meko with npm run meko:stop. Keep .local and .env private and together. For disposable data, use a separate checkout.

## Provenance

The [Yugabyte release](https://github.com/yugabyte/meko/releases/tag/meko-v1.20261215.0) identifies commit 073f3bb88f9d5321cc33baf302eb79e0045c0c16. When the upstream release download returned 404, we built the same signed commit from the [public fork network](https://github.com/hari90/meko/commit/073f3bb88f9d5321cc33baf302eb79e0045c0c16). The helper checks the source archive digest before extracting it. If the archive becomes unavailable or its digest changes, use the [official installation](https://docs.mekodata.ai/quick-start/) instead. Building from source uses Meko’s own model download and offline validation script. No third-party model weights or database contents are bundled in the source ZIP.

Meko Local runs the context engine with SQLite and sqlite-vec. Meko Cloud has a different storage backend. The live demo uses the local product. The optional cloud transport was tested on protocol fixtures only. The local file upload helper is specific to Meko Local.
