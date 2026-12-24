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
```
