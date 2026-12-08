#!/usr/bin/env bash
# Sobe a cópia do site/admin ligada SÓ ao ambiente isolado: gateway local (55290) + Vite (4319).
# Chaves locais são lidas do `supabase status` em memória; nada vai para arquivo versionado.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"; cd "$ROOT"
eval "$(supabase status --workdir backend/.local/runtime -o env 2>/dev/null | grep -E '^(API_URL|ANON_KEY)=')"
[ "${API_URL:-}" = "http://127.0.0.1:55321" ] || { echo "Ambiente isolado fora do ar: rode bash scripts/start-isolated-env.sh"; exit 1; }
export SUPABASE_URL="$API_URL" SUPABASE_ANON_KEY="$ANON_KEY"
lsof -ti tcp:55290 | xargs kill 2>/dev/null || true
deno run --config supabase/functions/finance-api/deno.json --allow-read --allow-sys=umask \
  --allow-net=127.0.0.1:55290,127.0.0.1:55321 \
  --allow-env=SUPABASE_URL,SUPABASE_ANON_KEY,READABLE_STREAM,NODE_DEBUG,GRACEFUL_FS_PLATFORM,TEST_GRACEFUL_FS_GLOBAL_PATCH,TEST_GRACEFUL_FS_DEBUG,BLUEBIRD_DEBUG,BLUEBIRD_WARNINGS,BLUEBIRD_LONG_STACK_TRACES,BLUEBIRD_W_FORGOTTEN_RETURN,NODE_ENV \
  scripts/local-gateway.ts > backend/.local/local-gateway.log 2>&1 &
GW=$!; trap 'kill $GW 2>/dev/null' EXIT
export VITE_SUPABASE_URL="http://127.0.0.1:55290" VITE_SUPABASE_PUBLISHABLE_KEY="$ANON_KEY"
npm run dev -- --host 127.0.0.1 --port 4319 --strictPort
