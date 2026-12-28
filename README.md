# Nossos Gastos

PWA de gastos compartilhados. React, TypeScript, Tailwind e Supabase (Postgres, Auth e Realtime).

## Rodar

```sh
npm install
npm run dev       # desenvolvimento
npm run build     # gera dist/, pronto para qualquer hospedagem estática com HTTPS
npm test          # regras de dinheiro, datas, totais e fila offline
```

`.env` aponta para o projeto Supabase `nossos-gastos`. Os dois valores são públicos por natureza; quem protege os dados é o RLS.

## Publicar

- **GitHub Pages:** envie esta pasta para um repositório e, em Settings > Pages, escolha "GitHub Actions". O fluxo em `.github/workflows/deploy.yml` faz o resto.
- **Netlify, Vercel ou Cloudflare Pages:** envie `dist/`.

Depois, no painel do Supabase, em Authentication > URL Configuration, coloque o endereço publicado em **Site URL** e em **Redirect URLs**. O link de "Esqueci minha senha" depende disso.

## Como funciona

- **Banco:** `supabase/migrations/`. Valores em centavos inteiros. O autor do gasto vem da sessão e não pode ser enviado pelo aplicativo.
- **Meses:** o total de cada mês é a soma dos gastos com data naquele mês, então um mês novo começa em zero sozinho. Corrigir um gasto antigo ainda é possível e muda o mês daquele gasto; o formulário avisa.
- **Sincronização:** `src/lib/store.ts`. Toda alteração entra numa fila no aparelho e é enviada em ordem. O id nasce no aparelho, por isso reenviar não duplica. O Realtime entrega as novidades; uma verificação periódica cobre quedas silenciosas.
- **Dívidas e listas** são do grupo: qualquer integrante com permissão de escrita edita. Gastos e entradas, só o autor.
- **Faturas:** as datas são calculadas só no banco (`20261226000000_faturas_assinaturas.sql`) e gravadas em `invoices`; os aparelhos apenas leem. Um gatilho vincula cada compra à fatura e o vínculo só muda se a compra mudar de cartão ou de data. Faturas fechadas não são alteradas, exceto por `rebuild_card`, com confirmação. O `pg_cron` atualiza as próximas faturas todo dia.
- **Parcelas:** a compra é um gasto só, contado inteiro na data dela. `expenses.invoice_ids` guarda a fatura de cada parcela; os centavos que sobram da divisão ficam na primeira.
- **Feriados:** nacionais, bancários (Carnaval e Corpus Christi) e estaduais ficam em `private.holiday_rules`; os municipais são cadastrados pelo grupo.
- **Pagamento de fatura** fica em `invoice_payments` e nunca entra no total de gastos.
- **Pagamentos** (`20261229000000_pagamentos_fixos_importacao.sql`): dívidas, gastos fixos e assinaturas são confirmados na mesma tabela `payments`, cujo gatilho atualiza o saldo e cria, liga ou retira o gasto na mesma transação. Um vencimento só tem um pagamento ativo; estorno é exclusão lógica e cada mudança fica em `change_log`. O que o pagamento de dívida abate é sempre a soma dos pagamentos, nunca o número de parcelas.
- **Gastos fixos:** `fixed_expenses` é a regra e `fixed_occurrences` os vencimentos, criados pelo banco com cerca de um mês de antecedência, um por data.
- **Próximos 2 dias e indicadores:** `src/lib/plan.ts` junta faturas, dívidas, gastos fixos e assinaturas. O que é pago no cartão de crédito não soma, porque sai na fatura.
- **Importação de fatura:** `src/lib/read-file.ts` (PDF, imagem, CSV e XLSX) e `src/lib/statement.ts` (interpretação) rodam no aparelho; o arquivo não é enviado. O que não foi lido fica marcado. A gravação é uma chamada só, `import_invoice`, desfeita por `undo_import`; `import_key` impede repetir lançamentos.
- **Aparência:** vidro sobre papel de parede. Cores e materiais ficam todos em `src/index.css` (`.card`, `.glass`, `.sheet`). `CONTRAST=1` nos testes de tela mede o texto contra o fundo real; `TEMA=light` testa o tema claro.
- **Fotos** são reduzidas no aparelho para 480 px, guardadas na tabela `photos` (com o mesmo RLS) e baixadas uma única vez por aparelho.
- **Exclusão:** a linha é marcada como excluída, para que os aparelhos que estavam sem internet também fiquem sabendo.
- **Saída do grupo:** os gastos de quem saiu continuam nos totais.

## E-mail

A confirmação de e-mail no cadastro está desligada: o envio padrão do Supabase só entrega para membros da organização e tem limite baixo. Para ligar a confirmação e fazer "Esqueci minha senha" funcionar para todos, configure um SMTP próprio em Authentication > Emails.

## Testes com dois usuários

Requerem Playwright e criam contas `@example.com` no projeto apontado.

```sh
npm run build && npx vite preview --port 4173
APP_URL=http://localhost:4173 npm run test:e2e
SUPABASE_URL=... SUPABASE_KEY=... REALTIME=1 npm run test:security
for t in faturas pagamentos; do psql -v ON_ERROR_STOP=1 -f tests/db/$t.sql; done   # regras do banco, em um banco local
```
