#!/usr/bin/env bash
# Optional, isolated Meko Local build for Apple Silicon or Linux.
# The pinned source archive lives in the public fork network of yugabyte/meko.
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
mkdir -p .local
base="$PWD/.local"
backend="$base/backend"
export MEKO_HOME="$base/data"
export MEKO_PORT=17836
export MEKO_CALL_HOME=false
export MEKO_ENDPOINT="http://127.0.0.1:$MEKO_PORT/mcp"
export MEKO_BIN="$backend/bin/meko"
if [[ ${1:-} == stop ]]; then
  if [[ -x "$MEKO_BIN" ]]; then "$MEKO_BIN" stop; fi
  exit
fi
if [[ -f .env ]] && ! grep -Fxq "MEKO_ENDPOINT=$MEKO_ENDPOINT" .env; then
  echo 'A different Meko endpoint is already configured. Use npm run seed for that instance.' >&2
  exit 1
fi
if [[ -x "$base/node/bin/node" ]]; then
  export PATH="$base/node/bin:$PATH"
fi
node -e 'const [major,minor]=process.versions.node.split(".").map(Number); if(major<22||(major===22&&minor<13))throw Error("Meko requires Node 22.13 or later")'
export MEKO_NODE="$(command -v node)"
if [[ ! -x "$MEKO_BIN" || ! -f "$backend/context_engine/dist/main.js" ]]; then
  for tool in curl go make cc tar; do command -v "$tool" >/dev/null || { echo "Missing $tool"; exit 1; }; done
  src="$base/src"
  archive="$base/meko.tar.gz"
  pin=073f3bb88f9d5321cc33baf302eb79e0045c0c16
  curl -fLsS --retry 2 "https://api.github.com/repos/hari90/meko/tarball/$pin" -o "$archive"
  node -e 'if(require("node:crypto").createHash("sha256").update(require("node:fs").readFileSync(process.argv[1])).digest("hex")!=="c003eedaa2162aebbb67fa3dfecde3a736282318ee8bd0ab2f3f96f5b9ad80fe")throw Error("Archive changed. Use official Meko Local installation instead.")' "$archive"
  mkdir -p "$src"
  tar xzf "$archive" --strip-components=1 -C "$src"
  if [[ ! -e "$backend" ]]; then ln -s "$src/src/meko" "$backend"; fi
  # On hosts where SDK 27 headers are newer than the installed linker, use the compatible SDK for this build only.
  if [[ -z "${SDKROOT:-}" && -d /Library/Developer/CommandLineTools/SDKs/MacOSX26.5.sdk ]]; then
    export SDKROOT=/Library/Developer/CommandLineTools/SDKs/MacOSX26.5.sdk
    export MACOSX_DEPLOYMENT_TARGET=14.0
  fi
  (cd "$backend" && make build context_engine VERSION=1.20261215.0 COMMIT=073f3bb)
fi
if [[ ! -f "$backend/models/.ready" ]]; then
  (cd "$backend/context_engine" && node scripts/fetch-model.mjs ../models && touch ../models/.ready)
fi
"$MEKO_BIN" start
for i in {1..90}; do
  # Read the full status so a closed pipe cannot turn a ready service into a failed check.
  if "$MEKO_BIN" status | grep 'Context engine.*ready' >/dev/null; then
    if [[ ! -f .env ]];then npm run connect; fi
    npm run seed
    echo 'Ready. Run npm run build && npm start'
    exit
  fi
  sleep 1
done
echo 'Meko did not report ready within 90 seconds.' >&2
exit 1
