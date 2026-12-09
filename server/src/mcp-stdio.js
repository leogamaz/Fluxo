#!/usr/bin/env node
// MCP via stdio (para Claude Desktop / Claude Code rodando na mesma máquina do banco).
// Escopo pelo env FLUXO_MCP_SCOPE (read | write; padrão write). Nunca escreva em stdout aqui.
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio';
import { openDb } from './db.js';
import { buildMcpServer } from './mcp.js';
import { runDueRecurrences } from './services/budgets.js';

const db = openDb();
runDueRecurrences(db);
const scope = process.env.FLUXO_MCP_SCOPE === 'read' ? 'read' : 'write';
const server = buildMcpServer(db, { id: 0, name: 'stdio', scope });
await server.connect(new StdioServerTransport());
console.error(`[fluxo-mcp] pronto (escopo: ${scope})`);
