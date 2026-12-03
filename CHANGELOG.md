# Mudanças do Yes! Park

## 2026-12-03 — Restauração seletiva e banco versionado

### Corrigido
- **Restauração do backup trazia de volta o que foi apagado de propósito.** Agora o botão "Revisar e restaurar" mostra a lista do que está no backup e não existe hoje no site, separada por tipo (empresas, propagandas, banners, avaliações, categorias...). O administrador desmarca o que não deve voltar e clica em "Restaurar selecionados".
  - Avaliações começam **desmarcadas**, para não trazer de volta as removidas na moderação.
  - Propagandas, avaliações e banners de uma empresa desmarcada ficam de fora automaticamente (antes, isso faria a restauração inteira falhar).
  - Só sobem as imagens usadas pelo que foi restaurado ou pelo que já existe.
  - "Verificar backup" continua só conferindo, sem gravar nada.

### Segurança
- A biblioteca do Supabase (`@supabase/supabase-js` 2.57.0) passou a ser servida pelo próprio site (`js/vendor/`), em vez de vir do CDN jsDelivr. O arquivo é o mesmo publicado no npm (pacote conferido com o hash oficial do registro). Assim, a página de login e de senha não dependem mais de um servidor de terceiros.

### Organização
- As 14 migrações do banco (`recovery/schema-replay.sql`), a função `submit-review` e o roteiro de recuperação de desastre, que só existiam no branch `qa/disaster-recovery-20261127`, agora ficam na versão principal. Quem revisar o código consegue ver as regras de segurança do banco (RLS e checagem de administrador).

### Testes
- 5 testes novos em `tests/backup.test.mjs` (16 no total): lista só o que falta, avaliação desmarcada não volta, itens de empresa desmarcada ficam de fora, imagens certas, biblioteca local.
- Testado no navegador em 375px com dados fictícios: a avaliação oculta (apagada) ficou de fora e a apagada por engano voltou.
