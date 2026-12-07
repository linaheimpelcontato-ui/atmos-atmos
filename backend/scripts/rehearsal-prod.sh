#!/usr/bin/env bash
# Ensaio da ida para produção (decisão #21), só no ambiente local isolado.
#   prepare  guarda os volumes atuais do banco local (uma vez), sobe um banco vazio, aplica só as migrations
#            que a produção já tem (até 20260922160000), carrega dados fictícios no formato da produção
#            (rehearsal-seed.sql) e cria o admin de teste local.
#   upgrade  aplica as migrations que faltam em produção (as do financeiro), como na Fase 4.
#   restore  devolve o banco local guardado no prepare (dados do teste de aceitação) e apaga a cópia.
# Nunca conecta em produção: só no contêiner supabase_db_atmos_finance_backend.
set -euo pipefail
cd "$(dirname "$0")/../.."
RUNTIME=backend/.local/runtime
DB=supabase_db_atmos_finance_backend
IMAGE=public.ecr.aws/supabase/postgres:17.6.1.104
PROD_LAST=20260922160000
EXCLUDE=realtime,imgproxy,mailpit,postgres-meta,studio,edge-runtime,logflare,vector,supavisor
grep -q 'project_id = "atmos_finance_backend"' supabase/config.toml || { echo "Projeto local inesperado."; exit 1; }

copy_volume() { docker run --rm --entrypoint sh -v "$1":/from -v "$2":/to "$IMAGE" -c 'rm -rf /to/* /to/.[!.]* 2>/dev/null; cp -a /from/. /to/'; }
psql_local() { docker exec -i "$DB" psql -X -U postgres -d postgres -v ON_ERROR_STOP=1 -At "$@"; }

case "${1:-}" in
prepare)
  supabase stop --workdir "$RUNTIME" >/dev/null 2>&1 || true
  for v in db storage; do
    if ! docker volume inspect "atmos_aceite_backup_$v" >/dev/null 2>&1; then
      docker volume create "atmos_aceite_backup_$v" >/dev/null
      copy_volume "supabase_${v}_atmos_finance_backend" "atmos_aceite_backup_$v"
      echo "Guardado: supabase_${v}_atmos_finance_backend → atmos_aceite_backup_$v"
    fi
    docker volume rm "supabase_${v}_atmos_finance_backend" >/dev/null 2>&1 || true
  done
  supabase start --workdir "$RUNTIME" --exclude "$EXCLUDE" >/dev/null
  PROD_LAST="$PROD_LAST" python3 - <<'PY'
import hashlib, os, pathlib, subprocess, sys
C = "supabase_db_atmos_finance_backend"
def sql(s): return subprocess.run(["docker","exec","-i",C,"psql","-X","-U","postgres","-d","postgres","-v","ON_ERROR_STOP=1","-At"], input=s, text=True, capture_output=True)
assert sql("CREATE TABLE IF NOT EXISTS public.atmos_local_migration_checksums(version text PRIMARY KEY, checksum text NOT NULL);").returncode == 0
n = 0
for m in sorted(pathlib.Path("supabase/migrations").glob("*.sql")):
    if m.name[:14] > os.environ["PROD_LAST"]: break
    c = m.read_text(); r = sql(c)
    if r.returncode: print("FAIL", m.name, r.stderr[-2000:]); sys.exit(1)
    sql(f"INSERT INTO public.atmos_local_migration_checksums VALUES('{m.name}','{hashlib.sha256(c.encode()).hexdigest()}');"); n += 1
print(f"Migrations já em produção aplicadas: {n}")
PY
  psql_local < backend/scripts/rehearsal-seed.sql
  # Admin de teste local (mesmo login do ambiente isolado; nada é impresso).
  set -a; . backend/.local/test-admin.env; set +a
  KEY="$(supabase status --workdir "$RUNTIME" -o env 2>/dev/null | sed -n 's/^SERVICE_ROLE_KEY="\(.*\)"$/\1/p')"
  [ -n "$KEY" ] || { echo "Sem chave local de serviço."; exit 1; }
  UID_NEW="$(curl -sf http://127.0.0.1:55321/auth/v1/admin/users -H "apikey: $KEY" -H "Authorization: Bearer $KEY" -H 'Content-Type: application/json' \
    -d "$(python3 -c 'import json,os;print(json.dumps({"email":os.environ["TEST_ADMIN_EMAIL"],"password":os.environ["TEST_ADMIN_PASSWORD"],"email_confirm":True}))')" \
    | python3 -c 'import json,sys;print(json.load(sys.stdin)["id"])')"
  psql_local -c "INSERT INTO public.user_roles(user_id, role) VALUES ('$UID_NEW','admin') ON CONFLICT DO NOTHING;" >/dev/null
  echo "Pronto: banco no estado de produção, com dados fictícios e admin de teste."
  ;;
upgrade)
  python3 backend/scripts/apply-local.py
  ;;
restore)
  docker volume inspect atmos_aceite_backup_db >/dev/null 2>&1 || { echo "Não há cópia guardada."; exit 1; }
  supabase stop --workdir "$RUNTIME" >/dev/null 2>&1 || true
  for v in db storage; do copy_volume "atmos_aceite_backup_$v" "supabase_${v}_atmos_finance_backend"; done
  supabase start --workdir "$RUNTIME" --exclude "$EXCLUDE" >/dev/null
  python3 backend/scripts/apply-local.py
  for v in db storage; do docker volume rm "atmos_aceite_backup_$v" >/dev/null; done
  echo "Banco local do aceite devolvido."
  ;;
*) echo "Uso: $0 prepare | upgrade | restore"; exit 1 ;;
esac
