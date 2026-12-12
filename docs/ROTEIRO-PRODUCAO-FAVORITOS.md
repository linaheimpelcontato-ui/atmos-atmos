# Roteiro de produção — Favoritos e roteiros prontos (decisão #44)

Rodado pelo Gustavo, no próprio terminal, na pasta do projeto.

1. **Banco (1 migration nova: `20261214100000_public_catalog_itinerary_featured`).**
   - `supabase db push --dry-run`: deve listar só ela, mais as da prioridade 4 se ainda não tiverem sido aplicadas (`20261213100000`, `20261213110000`, `20261213120000`).
   - `supabase db push`
   - Um novo `supabase db push` deve responder "Remote database is up to date".
   - A migration só deixa Destaque, etiquetas e ajuste de nível chegarem ao site; nada de dado muda.
2. **Site:** merge do PR `feat/favoritos-roteiros` na `main`; a Vercel publica.
3. **Depois, no admin (Produtos → Roteiro, aba SEO):** marcar 1 a 3 roteiros como **Destaque**. Sem nenhum Destaque, quem ainda não tem favoritos não vê sugestão. O nível e a região aparecem calculados; confira.
4. **Conferir no ar, só lendo:**
   - menu "Explore a Chapada";
   - Roteiros abre em "Todos";
   - ficha de uma cachoeira com o bloco "Roteiros com …";
   - /wishlist com "Quantos dias você tem na Chapada?".
   - Favoritar pede login: se usar a conta da Lina, desfavorite depois.

Nenhuma função da `finance-api` muda.
