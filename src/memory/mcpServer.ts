#!/usr/bin/env node
import readline from "node:readline";
import { MemoryService } from "./memoryService.ts";

export type McpJsonRpcRequest = {
  jsonrpc: "2.0";
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
};

export type McpJsonRpcResponse = {
  jsonrpc: "2.0";
  id: string | number | null;
  result?: unknown;
  error?: { code: number; message: string };
};

export const MCP_TOOLS = [
  {
    name: "memory_search",
    description: "Vyhledá relevantní položky v dlouhodobé paměti pomocí SQLite FTS5 + BM25.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Hledaný dotaz" },
        projectId: { type: "string", description: "Volitelné ID projektu" },
        agentId: { type: "string", description: "Volitelné ID agenta (kilo, antigravity, freebuff, vega)" },
        limit: { type: "number", description: "Max počet výsledků (výchozí 5)" },
      },
      required: ["query"],
    },
  },
  {
    name: "memory_read",
    description: "Přečte konkrétní položku paměti podle ID nebo vypíše seznam položek v daném scope.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "ID paměti (nepovinné)" },
        scope: { type: "string", description: "Volitelný filtr: global | project | agent" },
      },
    },
  },
  {
    name: "memory_write",
    description: "Zapíše novou ověřenou položku do Markdown paměti (projde secret scannerem a deduplikací).",
    inputSchema: {
      type: "object",
      properties: {
        type: { type: "string", description: "fact | preference | decision | architecture | constraint | summary" },
        scope: { type: "string", description: "global | project | agent" },
        scopeKey: { type: "string", description: "Klíč projektu nebo agenta" },
        title: { type: "string", description: "Krátký nadpis" },
        text: { type: "string", description: "Text faktu/rozhodnutí" },
        tags: { type: "array", items: { type: "string" } },
        source: { type: "string", description: "Zdroj zápisu (např. kilocode, freebuff)" },
        confidence: { type: "number", description: "Jistota 0..1" },
        pinned: { type: "boolean", description: "Připnout do jádrového prefixu" },
      },
      required: ["type", "scope", "text"],
    },
  },
  {
    name: "skill_list",
    description: "Vypíše seznam dostupných skillů včetně stavu (draft/probation/active/disabled) a statistik.",
    inputSchema: {
      type: "object",
      properties: {},
    },
  },
  {
    name: "skill_load",
    description: "Načte konkrétní skill po ověření bezpečnostního gate (u skriptů ověřuje SHA-256 schválení).",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string", description: "Název skillu (slug)" },
      },
      required: ["name"],
    },
  },
  {
    name: "skill_propose",
    description: "Navrhne nový skill (textový nebo skriptovaný). Skriptované skilly se uloží jako draft a vyžadují schválení uživatele.",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string" },
        title: { type: "string" },
        description: { type: "string" },
        triggers: { type: "array", items: { type: "string" } },
        body: { type: "string" },
        scripts: { type: "object", description: "Volitelná mapa cesta -> obsah skriptu" },
      },
      required: ["name", "title", "description", "body"],
    },
  },
];

/**
 * Pure request handler for MCP JSON-RPC 2.0 protocol.
 * Reuses the exact same MemoryService instance as the GUI backend (zero duplicate logic).
 */
export function handleMcpRequest(
  service: MemoryService,
  req: McpJsonRpcRequest
): McpJsonRpcResponse {
  const id = req.id ?? null;

  if (req.method === "initialize") {
    return {
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: "2024-11-05",
        serverInfo: { name: "insane-agent-memory-mcp", version: "1.0.0" },
        capabilities: { tools: {} },
      },
    };
  }

  if (req.method === "tools/list") {
    return {
      jsonrpc: "2.0",
      id,
      result: { tools: MCP_TOOLS },
    };
  }

  if (req.method === "tools/call") {
    const params = (req.params ?? {}) as { name?: string; arguments?: Record<string, unknown> };
    const toolName = String(params.name ?? "");
    const args = params.arguments ?? {};

    try {
      let payload: unknown;
      switch (toolName) {
        case "memory_search": {
          payload = service.searchMemories(String(args.query ?? ""), {
            projectId: typeof args.projectId === "string" ? args.projectId : undefined,
            agentId: typeof args.agentId === "string" ? args.agentId : undefined,
            limit: typeof args.limit === "number" ? args.limit : 5,
          });
          break;
        }
        case "memory_read": {
          if (typeof args.id === "string" && args.id.trim()) {
            payload = service.getMemory(args.id.trim());
          } else {
            const scope =
              args.scope === "global" || args.scope === "project" || args.scope === "agent"
                ? args.scope
                : undefined;
            payload = service.listMemories(scope ? { scope } : undefined);
          }
          break;
        }
        case "memory_write": {
          payload = service.writeMemoryCandidate({
            type: args.type ?? "fact",
            scope: args.scope ?? "global",
            scopeKey: args.scopeKey,
            title: args.title,
            text: args.text,
            tags: args.tags,
            source: args.source ?? "mcp-cli-agent",
            confidence: typeof args.confidence === "number" ? args.confidence : 0.9,
            pinned: args.pinned === true,
          });
          break;
        }
        case "skill_list": {
          payload = service.listSkills().map((s) => ({
            name: s.name,
            title: s.title,
            description: s.description,
            status: s.status,
            hasScripts: s.hasScripts,
            requiresApproval: s.requiresApproval,
            successRate: s.successRate,
          }));
          break;
        }
        case "skill_load": {
          payload = service.loadSkill(String(args.name ?? ""));
          break;
        }
        case "skill_propose": {
          payload = service.proposeSkill({
            name: String(args.name ?? ""),
            title: String(args.title ?? ""),
            description: String(args.description ?? ""),
            triggers: Array.isArray(args.triggers) ? args.triggers.map(String) : [],
            body: String(args.body ?? ""),
            scripts:
              args.scripts && typeof args.scripts === "object"
                ? (args.scripts as Record<string, string>)
                : undefined,
            autoProbationIfTextOnly: true,
          });
          break;
        }
        default:
          return {
            jsonrpc: "2.0",
            id,
            error: { code: -32601, message: `Unknown MCP tool: ${toolName}` },
          };
      }

      return {
        jsonrpc: "2.0",
        id,
        result: {
          content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
          structuredContent: payload,
        },
      };
    } catch (err) {
      return {
        jsonrpc: "2.0",
        id,
        error: {
          code: -32000,
          message: err instanceof Error ? err.message : String(err),
        },
      };
    }
  }

  return {
    jsonrpc: "2.0",
    id,
    error: { code: -32601, message: `Method not found: ${req.method}` },
  };
}

// Run stdio JSON-RPC 2.0 loop only when executed directly as CLI binary
const isMain =
  typeof process !== "undefined" &&
  process.argv[1] &&
  (process.argv[1].endsWith("mcpServer.ts") || process.argv[1].endsWith("mcpServer.js"));

if (isMain) {
  const service = new MemoryService();
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on("line", (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    try {
      const req = JSON.parse(trimmed) as McpJsonRpcRequest;
      const resp = handleMcpRequest(service, req);
      process.stdout.write(`${JSON.stringify(resp)}\n`);
    } catch {
      process.stdout.write(
        `${JSON.stringify({
          jsonrpc: "2.0",
          id: null,
          error: { code: -32700, message: "Parse error" },
        })}\n`
      );
    }
  });
}
