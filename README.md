# Fluxo

Controle financeiro pessoal (lançamentos, contas, orçamento, estatísticas, recorrências) com **API REST** e **servidor MCP**, para que uma IA consulte seus dados e lance gastos por você.

Código próprio, escrito do zero. A organização das telas e as funções seguem o estilo dos apps de finanças pessoais em geral; nenhum código, texto ou imagem de outro app foi copiado.

## Rodando

Precisa de Node.js 22.13 ou mais novo.

```bash
npm run setup     # instala dependências e gera o frontend
npm start         # http://127.0.0.1:3000
```

Na primeira execução o terminal mostra o **token de administrador** (também salvo em `data/admin-token.txt`). Abra o endereço, cole o token e pronto. No celular, abra o endereço no navegador e use "Adicionar à tela inicial": ele funciona como app (PWA).

Para testar com dados fictícios: `FLUXO_TOKEN=<seu token> npm run demo`.

Com Docker: `docker compose up -d` (o banco fica no volume `fluxo-data`). Configurações em `.env.example`.

## O que tem

- **Lançamentos**: despesa e receita, lista por dia, calendário mensal, busca, vários livros (ex.: Pessoal, Viagem).
- **Favoritos**: atalhos de lançamento com um toque (ex.: Café, Ônibus), com valor fixo ou livre; dá para salvar um lançamento como favorito direto na tela de novo lançamento.
- **Contas**: saldo por conta, abas Total/Ativos/Passivos, gráfico de evolução do patrimônio (30 dias ou 12 meses), transferências (com taxa) e ajuste de saldo.
- **Reembolsos**: parcial ou total; o gasto líquido e o saldo da conta se ajustam.
- **Orçamento**: total do mês e por categoria, com barra de progresso.
- **Estatísticas**: pizza por categoria e barras por dia ou mês, com seletor de período: semana, mês, ano, tudo ou datas livres.
- **Recorrências**: assinaturas, salário, aluguel; os lançamentos vencidos são gerados sozinhos.
- **Dados**: exportar CSV, backup e restauração em JSON, importar CSV.
- **Acesso para IA**: tokens de leitura ou escrita, MCP e API.

Valores ficam em centavos inteiros no banco (sem erro de arredondamento). O banco é um arquivo SQLite (`data/fluxo.db`): para fazer backup, copie o arquivo ou use o backup JSON.

## Acesso para IA (MCP)

No app: **Ajustes → Acesso para IA** → crie um token (**Escrita** para a IA lançar, **Leitura** só para consultar). O token aparece uma vez, junto com os comandos prontos.

Claude Code (servidor rodando em `localhost`):

```bash
claude mcp add --transport http fluxo http://localhost:3000/mcp --header "Authorization: Bearer SEU_TOKEN"
```

Clientes que só aceitam servidores locais (stdio), na mesma máquina do banco:

```json
{ "mcpServers": { "fluxo": { "command": "node", "args": ["/caminho/para/fluxo/server/src/mcp-stdio.js"], "env": { "FLUXO_DB": "/caminho/para/fluxo/data/fluxo.db" } } } }
```

Para uma IA na nuvem alcançar o servidor, ele precisa estar numa URL pública com **HTTPS** (VPS, Railway, túnel etc.).

Ferramentas expostas:

| Leitura | Escrita (só token de escrita) |
|---|---|
| `get_overview`, `list_accounts`, `list_categories`, `list_ledgers` | `add_transaction`, `add_transactions` (vários, tudo ou nada) |
| `search_transactions`, `get_summary`, `get_networth_history` | `update_transaction`, `delete_transaction` |
| `get_budget_status`, `list_recurring`, `list_favorites` | `transfer_between_accounts`, `add_reimbursement`, `adjust_balance` |
| | `use_favorite`, `create_favorite` |
| | `set_budget`, `create_category`, `create_account`, `add_recurring`, `delete_recurring` |

Dá para pedir coisas como "lança 42,90 de mercado no Banco, ontem" ou "quanto gastei com lazer este mês?". Categorias e contas aceitam nome sem acento ou parcial; se não achar, a IA recebe a lista de opções válidas. Lançamentos feitos pela IA ficam marcados com a etiqueta **IA**.

## API REST

Base: `/api/v1`, com `Authorization: Bearer <token>`. `GET /api/v1` lista as rotas.

```bash
# lançar uma despesa
curl -X POST http://localhost:3000/api/v1/transactions \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"type":"expense","amount":42.90,"category":"Mercado","account":"Banco","date":"2026-12-07","note":"Feira"}'

# resumo do mês e orçamento
curl -H "Authorization: Bearer $TOKEN" "http://localhost:3000/api/v1/stats/summary?month=2026-12"
curl -H "Authorization: Bearer $TOKEN" "http://localhost:3000/api/v1/budgets?month=2026-12"
```

Principais recursos: `ledgers`, `accounts`, `categories`, `transactions` (filtros `month`, `from`, `to`, `account`, `category`, `type`, `q`, `min`, `max`; `POST /transactions/bulk`), `transfers`, `adjustments`, `budgets`, `recurrences`, `stats/{summary,categories,series,calendar,overview}`, `export/{json,csv}`, `import/{json,csv}`, `tokens`, `settings`.

Permissões: **read** só lê; **write** também cria, edita e apaga dados; **admin** ainda gerencia tokens e restaura backup.

## Trazendo dados do Meow

No Meow: Configurações → exportar contas (CSV). No Fluxo: Ajustes → Dados → **Importar CSV** (mostra uma prévia antes de gravar). O importador reconhece colunas de data, tipo, categoria, conta, valor e nota, em português ou inglês, com `,` ou `;`, e cria as categorias e contas que faltarem. Ainda não vi um CSV real do Meow: se alguma coluna não for reconhecida, me envie um exemplo e eu ajusto.

## Segurança

- Tokens são guardados só como hash. Revogue os que não usa mais em Ajustes.
- Por padrão o servidor escuta só em `127.0.0.1`. Se abrir para a rede (`HOST=0.0.0.0`), coloque HTTPS na frente.
- Dê à IA um token de **leitura** se ela só precisa consultar.

## Desenvolvimento

```bash
npm test               # testes do backend (API, saldos, CSV, backup, MCP)
npm run dev            # servidor com recarga
npm run dev:web        # frontend em http://localhost:5173 (usa o servidor na porta 3000)
```

Estrutura: `server/src/services` (regras de negócio), `server/src/app.js` (REST), `server/src/mcp.js` (MCP), `web/src` (React).
