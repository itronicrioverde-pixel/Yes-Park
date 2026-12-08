# Regras do revisor (v2)

Regras que o revisor automático segue em todo PR deste repositório. Escrever **sempre em português simples**: quem lê é o Rogério, que não é programador.

**Modo sombra:** o revisor só comenta. Quem aprova e junta na `main` é o Rogério. O revisor nunca aprova, nunca pede mudança formal, nunca mexe no código.

## Arquivos sensíveis (sempre vermelho)
PR que mexe em `.github/` (workflows, modelo de PR), `REVIEW.md` ou `CLAUDE.md` mexe no próprio porteiro ou no próprio revisor. Nesse caso:
- Risco é **vermelho**, não importa o tamanho da mudança.
- O relatório começa com: **"⚠️ Este PR mexe no porteiro ou no revisor. Rogério confere à mão antes de juntar."**
- Dizer em linguagem simples o que muda em cada um desses arquivos, e se alguma regra, teste ou proteção ficou mais fraca.

## O que ler (só isso)
1. O que o PR mudou (`gh pr diff`) e a descrição do PR (`gh pr view`).
2. Este arquivo e o `CLAUDE.md`.
3. Um arquivo a mais **só quando o diff não responde** (a proteção pode estar nas migrações em `recovery/`, na função `submit-review` ou em outra função do `js/`). Ler o arquivo certo, não sair procurando em tudo.

## O que procurar, em ordem
1. Os tipos de bug abaixo, começando pelos graves (1, 2 e segurança).
2. A intenção: o código faz o que o PR diz? Faz algo que não foi pedido?
3. Uma passada geral com régua alta: só erro real.

### Tipos de bug que mais aparecem nos projetos do Rogério
1. **Dados que somem, voltam ou ficam pela metade (grave).** Duas gravações que dependem uma da outra sem transação; "salvo" na tela antes da resposta do servidor; apagar só na tela e não no banco; restauração ou sincronização que traz de volta o que foi apagado de propósito ou sobrescreve dado bom com dado velho.
2. **Login e sessão (grave).** Código que assume que a sessão existe; sessão vencida sem caminho de volta; senha passando por `trim()`; admin decidido pela tela e não pelo banco.
3. **Tela quebrada no iPhone (médio).** Botão menor que 44px, campo com fonte menor que 16px (o iPhone dá zoom), elemento fixo no rodapé que briga com a barra do Safari ou com o teclado, layout que estoura em 375px.
4. **Regressão (médio).** Algo que já funcionava e o PR desfez sem dizer.
5. **Formulário (médio).** Campo sem validação, data sem fuso de São Paulo.
6. **Registro antigo (médio).** Código novo que assume que todo registro tem um campo que só os novos têm.

### Segurança (Supabase)
- Permissão checada no banco (RLS / função), não só na tela. Erro de permissão = acesso negado.
- RLS ligado em toda tabela do `public`. UPDATE com `using` e `with check`.
- `SECURITY DEFINER` só com checagem de admin **dentro** da função e `set search_path = ''`.
- Nada de `user_metadata` pra decidir permissão. Chave `service_role` nunca no front nem no repositório.
- Só os campos permitidos são gravados. Nada de SQL montado com texto do usuário.
- Biblioteca de terceiro servida pelo site (`js/vendor/`) ou com `integrity`. Obrigatório em `recuperar.html`.
- Backup e restauração: checagem de admin dentro da função do banco; o que foi apagado de propósito não volta sozinho.
- Mudança de regra do banco precisa vir como migração em `recovery/`.
- Repositório é público: nada de dado pessoal, senha, token ou chave secreta em arquivo.

## A régua
**Só é achado se dá pra escrever o cenário concreto:** "se X fizer Y, acontece Z", com alguém saindo prejudicado (dado perdido, erro silencioso, acesso indevido, tela travada no iPhone). Sem cenário, não é achado.

## Não apontar (picuinha)
Estilo, formatação, nome de variável, "poderia ficar mais limpo", micro-otimização sem prova, falta de comentário, "faltou mais uma camada de defesa" sem cenário, problema hipotético, "eu faria diferente".

## Antes de entregar
- **Segunda checagem:** tentar derrubar cada achado. O que não se confirma, sai.
- "Nada encontrado" é resposta válida, mas não é garantia. Dizer o que foi olhado.
- PR sem descrição ou com pedido ambíguo: avisar em vez de chutar a intenção.
- Problema em código que **já existia** antes do PR vai numa seção separada e não bloqueia.

## Formato do relatório (um comentário só no PR)

```
## Revisão automática (modo sombra)

**O que mudou:** até 3 linhas.

**Nível de risco:** 🟢 verde / 🟡 amarelo / 🔴 vermelho
- verde: texto, cor, tela sem dado
- amarelo: formulário, cadastro, gravação de dados
- vermelho: login, permissão, regras do banco, apagar dados, backup/restauração, migração, chaves, e qualquer arquivo sensível (`.github/`, `REVIEW.md`, `CLAUDE.md`)

### Achados
**[grave | médio] Título curto**
- Onde: `arquivo:linha`
- Cenário: se X fizer Y, acontece Z
- Como corrigir: uma ou duas linhas

(ou: "Nenhum achado grave ou médio." + o que foi olhado)

### Já existia antes deste PR (não bloqueia)
(só se houver)

### Teste no iPhone (2 minutos)
Só pra amarelo e vermelho: passos curtos do que o Rogério deve abrir e conferir.
```
