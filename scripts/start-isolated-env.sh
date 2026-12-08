#!/usr/bin/env bash
# Sobe o ambiente local isolado do financeiro (Supabase local, sem conexão com produção).
# Seguro para rodar várias vezes: se já estiver no ar, só aplica migrations novas.
# Log: backend/.local/start-isolated-env.log
set -u
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
LOG="$ROOT/backend/.local/start-isolated-env.log"
mkdir -p "$ROOT/backend/.local"
exec >>"$LOG" 2>&1
echo "=== $(date '+%d/%m/%Y %H:%M:%S') ==="

if ! docker info >/dev/null 2>&1; then
  echo "Docker desligado; abrindo Docker Desktop..."
  open -a Docker
  for _ in $(seq 1 60); do
    docker info >/dev/null 2>&1 && break
    perl -e 'select(undef,undef,undef,3)'
  done
  docker info >/dev/null 2>&1 || { echo "ERRO: Docker não respondeu em 3 minutos."; exit 1; }
fi

if [ "$(docker inspect -f '{{.State.Running}}' supabase_db_atmos_finance_backend 2>/dev/null)" = "true" ]; then
  echo "Ambiente já estava no ar; aplicando migrations novas, se houver."
  python3 "$ROOT/backend/scripts/apply-local.py"
else
  python3 "$ROOT/backend/scripts/start-local.py"
fi
echo "Pronto: API 127.0.0.1:55321, Postgres 127.0.0.1:55322 (exit $?)"
