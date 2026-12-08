# Atmos

Leia e siga o System Prompt do projeto antes de qualquer trabalho:

@docs/SYSTEM-PROMPT-FINANCEIRO.md

## Ambiente isolado (Supabase local, sem tocar produção)

- Sobe sozinho a cada sessão do Claude Code (hook `SessionStart` em `.claude/settings.local.json`).
- Para subir à mão: `bash scripts/start-isolated-env.sh` — abre o Docker se precisar; se já estiver no ar, só aplica migrations novas.
- Log: `backend/.local/start-isolated-env.log`. API `127.0.0.1:55321`, Postgres `127.0.0.1:55322`.
- Parar: `supabase stop --workdir backend/.local/runtime` (não apaga os dados locais).
- Ver o site/admin contra o ambiente isolado (nunca o real): config `atmos-isolated` em `.claude/launch.json` (porta 4319). Login de admin de teste local em `backend/.local/test-admin.env` (não versionado). Essa config roda `scripts/start-isolated-frontend.sh`, que sobe o gateway local `scripts/local-gateway.ts` (porta 55290: serve a `finance-api` no próprio processo, porque o Supabase local não tem edge functions, e repassa o resto para 55321) e o Vite apontando para ele. Gravações pela tela funcionam nessa cópia. O aviso de WebSocket/HMR na 4319 é esperado (`vite.config.ts` fixa HMR na 8084) e não afeta o teste.
