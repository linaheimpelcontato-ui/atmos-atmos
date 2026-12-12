# Roteiro de produção — prioridade 4 (13/12/2026)

Decisões #41 a #43: calendário de viagens e checklist, Descobrir e login de guia. Branch `feat/prioridade-4`.
Você roda tudo no seu terminal, na pasta do projeto. A ordem é a mesma de antes: **primeiro o banco, depois o site**.

## 1. Pegar a branch

```bash
cd ~/Projects/atmos && git fetch && git checkout feat/prioridade-4 && git pull
```

## 2. Banco: 3 migrations

```bash
supabase db push --dry-run
```

Tem que listar só estas 3:

- `20261213100000_trip_calendar_checklist`: lista padrão do checklist, "não se aplica" e criação do checklist na assinatura.
- `20261213110000_discover_prospects`: lista do Descobrir, "Virou lead" e a vinda das agências do Mapeado.
- `20261213120000_guide_portal_sold_trips`: portal do guia com os roteiros vendidos.

Se a lista bater:

```bash
supabase db push
```

Não precisa publicar função nem rodar carga.

## 3. Site

Abra o PR `feat/prioridade-4` → `main` pelo link do GitHub e faça o merge. A Vercel publica sozinha.

## 4. Conferir, só olhando

- **Calendário de viagens:** o menu diz "Calendário de viagens" e mostra só viagens com contrato assinado.
- **Configurações:** aparece "Checklist operacional padrão".
- **Descobrir:**
  - aparece a "Lista de prospecção";
  - se houver agências no "Mapeado", aparece o botão "Trazer N do Mapeado". **A Lina decide quando clicar:** elas saem do pipeline.

## Volta atrás

- **Site:** na Vercel, promover o deploy anterior.
- **Banco:** as migrations só acrescentam tabelas, colunas, funções e um gatilho. Nada é apagado na migração.
