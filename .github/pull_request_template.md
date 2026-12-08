## O que muda
<!-- Em até 3 linhas, em português simples. O que o Rogério vai notar de diferente? -->

## Por quê
<!-- Qual problema ou pedido isso resolve (cartão, história ou print do problema). -->

## Nível de risco
<!-- Marque um. -->
- [ ] 🟢 Verde: texto, cor, tela sem dado
- [ ] 🟡 Amarelo: formulário, cadastro, gravação de dados
- [ ] 🔴 Vermelho: login, permissão, regras do banco, apagar dados, backup/restauração, migração, chaves

**Mexe em arquivo sensível?** (`.github/`, `REVIEW.md`, `CLAUDE.md`)
- [ ] Não
- [ ] Sim → é vermelho. Rogério: na aba *Files changed*, confira os nomes dos arquivos e leia o que o revisor disse antes de juntar.

## Como foi testado
<!-- Quais testes rodaram e passaram. Teste com dados fictícios, nunca no banco real. -->
- [ ] `node tests/auth.test.mjs`
- [ ] `node tests/backup.test.mjs`
- [ ] Tela conferida em 375px (se mexeu em tela)

## Teste no iPhone (2 minutos)
<!-- Só para amarelo e vermelho: passos curtos do que o Rogério abre e confere antes de juntar na main. -->
- [ ] 
