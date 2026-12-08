# Yes! Park (Conecta Serviços)

Catálogo de empresas e serviços do Residencial Yes! Park, com avaliações dos moradores e painel administrativo. Dono: Rogério (não é programador; fala português informal e testa tudo pelo iPhone).

## Como o projeto funciona
- **Sem etapa de build:** HTML + CSS + JavaScript puro. O que está na `main` é o que vai pro ar.
- **Hospedagem:** GitHub Pages, a partir da `main` (endereço termina em `/Yes-Park/`).
- **Banco e login:** Supabase. A URL e a chave **publicável** ficam em `js/config.js` (não é segredo). A chave `service_role` **nunca** vai pro navegador nem pro repositório.
- **Arquivos principais:**
  - `index.html` + `js/app.js`: site público e painel admin
  - `js/backup.js`: backup ZIP e restauração no painel
  - `recuperar.html` + `js/recovery.js`: recuperação e troca de senha do admin
  - `recovery/`: migrações do banco (`schema-replay.sql`), função `submit-review` e roteiro de recuperação de desastre
  - `js/vendor/`: bibliotecas de terceiros servidas pelo próprio site

## Comandos de teste (Node 22)
```bash
node --check js/app.js && node --check js/backup.js && node --check js/recovery.js
node tests/auth.test.mjs      # login e recuperação de senha
node tests/backup.test.mjs    # backup ZIP e restauração
```
Os testes pesados rodam só no GitHub, quando o PR mexe nas pastas deles:
- `tests/disaster-qa.mjs`: sobe um Supabase local e reconstrói o banco do zero
- `tests/mobile-pilot.mjs`: navegadores Chromium e WebKit (iPhone)

## O que não dá pra ver no código
- **Nunca testar no banco real.** Teste usa dados fictícios ou o Supabase local. Nada de criar, apagar ou restaurar registro em produção.
- Regras de acesso (RLS), funções do banco e permissões estão nas migrações em `recovery/`. Mudança de regra do banco entra como migração nova lá, nunca só pelo painel do Supabase.
- Admin é quem está na tabela `public.admins` com `active = true`. A checagem vale no banco, não na tela.
- Avaliações entram pela função `submit-review` (com limite por aparelho em `review_throttles`).
- A restauração do backup não pode trazer de volta o que foi apagado de propósito (ex.: avaliação removida na moderação).
- Ao mudar `js/*.js` ou `css/*.css`, atualizar o `?v=` da referência no HTML pra não pegar cache antigo.

## Como entregar
- Tudo entra por PR na `main`, com os testes passando. Nunca direto na `main`.
- PR em português simples, seguindo o modelo em `.github/pull_request_template.md`.
- Tela mexida: testar em 375px de largura antes de entregar. O Rogério confere no iPhone.
- Regras da revisão automática: `REVIEW.md`.
- **Arquivos sensíveis:** `.github/` (workflows, modelo de PR), `REVIEW.md` ou `CLAUDE.md`. Mexer neles é sempre risco vermelho e precisa estar dito no PR. Não altere esses arquivos junto com outra mudança: vai num PR separado, só pra isso.
