import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { MarkdownMemoryStore } from "./markdownStore.ts";
import type {
  EpisodeRecord,
  MemoryItem,
  MemoryScope,
  MemoryType,
  SkillRecord,
  SkillStats,
  SkillStatus,
} from "./types.ts";

const SCHEMA_VERSION = 1;

function sanitizeFtsQuery(raw: string): string {
  const tokens = raw
    .normalize("NFKC")
    .replace(/[^\p{L}\p{N}_-]+/gu, " ")
    .trim()
    .split(/\s+/)
    .filter((t) => t.length >= 2)
    .slice(0, 12);
  if (tokens.length === 0) return "";
  return tokens.map((t) => `"${t.replace(/"/g, "")}"*`).join(" OR ");
}

export class SqliteMemoryIndex {
  readonly dbPath: string;
  private db: DatabaseSync;

  constructor(agentHome: string) {
    this.dbPath = path.join(agentHome, "index.db");
    this.db = this.openAndMigrate();
  }

  private openAndMigrate(): DatabaseSync {
    const db = new DatabaseSync(this.dbPath);
    db.exec("PRAGMA busy_timeout = 5000;");
    db.exec("PRAGMA journal_mode = WAL;");
    db.exec("PRAGMA synchronous = NORMAL;");

    db.exec(`
      CREATE TABLE IF NOT EXISTS meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS memory_items (
        id TEXT PRIMARY KEY,
        type TEXT NOT NULL,
        scope TEXT NOT NULL,
        scope_key TEXT NOT NULL,
        title TEXT NOT NULL,
        text TEXT NOT NULL,
        tags_json TEXT NOT NULL,
        source TEXT NOT NULL,
        confidence REAL NOT NULL,
        pinned INTEGER NOT NULL DEFAULT 0,
        decay_score REAL NOT NULL DEFAULT 1.0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        last_used_at TEXT NOT NULL,
        file_path TEXT NOT NULL,
        content_hash TEXT NOT NULL
      );

      CREATE VIRTUAL TABLE IF NOT EXISTS memory_items_fts USING fts5(
        id UNINDEXED,
        title,
        text,
        tags
      );

      CREATE TABLE IF NOT EXISTS episodes (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL,
        project_id TEXT NOT NULL,
        agent_id TEXT NOT NULL,
        summary TEXT NOT NULL,
        user_prompt TEXT NOT NULL,
        assistant_reply TEXT NOT NULL,
        tools_json TEXT NOT NULL,
        outcome TEXT NOT NULL,
        decay_score REAL NOT NULL DEFAULT 1.0,
        summarized INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );

      CREATE VIRTUAL TABLE IF NOT EXISTS episodes_fts USING fts5(
        id UNINDEXED,
        summary,
        user_prompt,
        tools
      );

      CREATE TABLE IF NOT EXISTS skills (
        name TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        description TEXT NOT NULL,
        triggers_json TEXT NOT NULL,
        status TEXT NOT NULL,
        has_scripts INTEGER NOT NULL DEFAULT 0,
        script_paths_json TEXT NOT NULL,
        script_hash TEXT,
        approved_script_hash TEXT,
        approved_at TEXT,
        permissions_json TEXT NOT NULL,
        body TEXT NOT NULL,
        file_path TEXT NOT NULL,
        content_hash TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE VIRTUAL TABLE IF NOT EXISTS skills_fts USING fts5(
        name UNINDEXED,
        title,
        description,
        triggers,
        body
      );

      CREATE TABLE IF NOT EXISTS skill_stats (
        skill_name TEXT NOT NULL,
        model_id TEXT NOT NULL,
        success_count INTEGER NOT NULL DEFAULT 0,
        failure_count INTEGER NOT NULL DEFAULT 0,
        last_used_at TEXT,
        PRIMARY KEY (skill_name, model_id)
      );
    `);

    db.prepare(
      "INSERT INTO meta (key, value) VALUES ('schema_version', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
    ).run(String(SCHEMA_VERSION));

    return db;
  }

  close(): void {
    try {
      this.db.close();
    } catch {
      /* ignore */
    }
  }

  /**
   * Completely deletes index.db and recreates all tables + indexes from Markdown source of truth.
   * Preserves episode log rows if caller passes existing episodes, or starts cleanly from Markdown files.
   */
  rebuildFromMarkdown(store: MarkdownMemoryStore): { memoriesIndexed: number; skillsIndexed: number } {
    const existingEpisodes = this.listEpisodes(500);
    const existingStats = this.listAllSkillStats();

    this.close();
    for (const suffix of ["", "-wal", "-shm"]) {
      const f = `${this.dbPath}${suffix}`;
      if (fs.existsSync(f)) {
        try {
          fs.unlinkSync(f);
        } catch {
          /* ignore */
        }
      }
    }

    this.db = this.openAndMigrate();
    const res = this.syncFromMarkdown(store);

    for (const ep of existingEpisodes) {
      this.insertEpisode(ep);
    }
    for (const st of existingStats) {
      this.db
        .prepare(
          `INSERT INTO skill_stats (skill_name, model_id, success_count, failure_count, last_used_at)
           VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(skill_name, model_id) DO UPDATE SET
             success_count = excluded.success_count,
             failure_count = excluded.failure_count,
             last_used_at = excluded.last_used_at`
        )
        .run(st.skillName, st.modelId, st.successCount, st.failureCount, st.lastUsedAt);
    }

    return res;
  }

  /**
   * Synchronizes Markdown memory files and SKILL.md files into the derived SQLite FTS5 index using content hashes.
   */
  syncFromMarkdown(store: MarkdownMemoryStore): { memoriesIndexed: number; skillsIndexed: number } {
    const memories = store.readAllMemories();
    const skills = store.readAllSkills();

    const memIds = new Set(memories.map((m) => m.id));
    const existingMemRows = this.db
      .prepare("SELECT id, content_hash FROM memory_items")
      .all() as Array<{ id: string; content_hash: string }>;
    const existingMemHash = new Map(existingMemRows.map((r) => [r.id, r.content_hash]));

    // Delete stale memories removed from disk
    for (const r of existingMemRows) {
      if (!memIds.has(r.id)) {
        this.db.prepare("DELETE FROM memory_items WHERE id = ?").run(r.id);
        this.db.prepare("DELETE FROM memory_items_fts WHERE id = ?").run(r.id);
      }
    }

    for (const item of memories) {
      if (existingMemHash.get(item.id) === item.contentHash) continue;
      this.upsertMemoryItem(item);
    }

    const skillNames = new Set(skills.map((s) => s.name));
    const existingSkillRows = this.db
      .prepare("SELECT name, content_hash FROM skills")
      .all() as Array<{ name: string; content_hash: string }>;
    const existingSkillHash = new Map(existingSkillRows.map((r) => [r.name, r.content_hash]));

    for (const r of existingSkillRows) {
      if (!skillNames.has(r.name)) {
        this.db.prepare("DELETE FROM skills WHERE name = ?").run(r.name);
        this.db.prepare("DELETE FROM skills_fts WHERE name = ?").run(r.name);
      }
    }

    for (const skill of skills) {
      if (existingSkillHash.get(skill.name) === skill.contentHash) continue;
      this.upsertSkill(skill);
    }

    this.db
      .prepare(
        "INSERT INTO meta (key, value) VALUES ('last_sync_at', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
      )
      .run(new Date().toISOString());

    return { memoriesIndexed: memories.length, skillsIndexed: skills.length };
  }

  upsertMemoryItem(item: MemoryItem): void {
    this.db
      .prepare(
        `INSERT INTO memory_items (
          id, type, scope, scope_key, title, text, tags_json, source,
          confidence, pinned, decay_score, created_at, updated_at, last_used_at,
          file_path, content_hash
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          type = excluded.type,
          scope = excluded.scope,
          scope_key = excluded.scope_key,
          title = excluded.title,
          text = excluded.text,
          tags_json = excluded.tags_json,
          source = excluded.source,
          confidence = excluded.confidence,
          pinned = excluded.pinned,
          decay_score = excluded.decay_score,
          updated_at = excluded.updated_at,
          last_used_at = excluded.last_used_at,
          file_path = excluded.file_path,
          content_hash = excluded.content_hash`
      )
      .run(
        item.id,
        item.type,
        item.scope,
        item.scopeKey,
        item.title,
        item.text,
        JSON.stringify(item.tags),
        item.source,
        item.confidence,
        item.pinned ? 1 : 0,
        item.decayScore,
        item.createdAt,
        item.updatedAt,
        item.lastUsedAt,
        item.filePath,
        item.contentHash
      );

    this.db.prepare("DELETE FROM memory_items_fts WHERE id = ?").run(item.id);
    this.db
      .prepare("INSERT INTO memory_items_fts (id, title, text, tags) VALUES (?, ?, ?, ?)")
      .run(item.id, item.title, item.text, item.tags.join(" "));
  }

  deleteMemoryItem(id: string): void {
    this.db.prepare("DELETE FROM memory_items WHERE id = ?").run(id);
    this.db.prepare("DELETE FROM memory_items_fts WHERE id = ?").run(id);
  }

  hasMemoryHash(contentHash: string): boolean {
    const row = this.db
      .prepare("SELECT id FROM memory_items WHERE content_hash = ? LIMIT 1")
      .get(contentHash) as { id: string } | undefined;
    return Boolean(row);
  }

  getMemoryById(id: string): MemoryItem | null {
    const row = this.db.prepare("SELECT * FROM memory_items WHERE id = ?").get(id) as
      | Record<string, unknown>
      | undefined;
    return row ? this.mapMemoryRow(row) : null;
  }

  listMemories(filters?: { scope?: MemoryScope; scopeKey?: string; pinnedOnly?: boolean }): MemoryItem[] {
    const clauses: string[] = [];
    const params: Array<string | number> = [];
    if (filters?.scope) {
      clauses.push("scope = ?");
      params.push(filters.scope);
    }
    if (filters?.scopeKey) {
      clauses.push("scope_key = ?");
      params.push(filters.scopeKey);
    }
    if (filters?.pinnedOnly) {
      clauses.push("pinned = 1");
    }
    const where = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
    const rows = this.db
      .prepare(`SELECT * FROM memory_items ${where} ORDER BY pinned DESC, updated_at DESC`)
      .all(...params) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapMemoryRow(r));
  }

  /**
   * Deterministic FTS5 + BM25 search with scope precedence (agent > project > global),
   * decay score, and recency weighting.
   */
  searchMemories(
    query: string,
    opts?: { projectId?: string; agentId?: string; limit?: number; excludePinned?: boolean }
  ): Array<MemoryItem & { score: number }> {
    const limit = opts?.limit ?? 5;
    const ftsQuery = sanitizeFtsQuery(query);
    if (!ftsQuery) {
      return this.listMemories()
        .filter((m) => (opts?.excludePinned ? !m.pinned : true))
        .slice(0, limit)
        .map((m) => ({ ...m, score: 0.5 }));
    }

    const rows = this.db
      .prepare(
        `SELECT m.*, bm25(memory_items_fts) AS bm25_rank
         FROM memory_items_fts
         JOIN memory_items m ON m.id = memory_items_fts.id
         WHERE memory_items_fts MATCH ?
         LIMIT 30`
      )
      .all(ftsQuery) as Array<Record<string, unknown>>;

    const scored: Array<MemoryItem & { score: number }> = [];
    for (const r of rows) {
      const item = this.mapMemoryRow(r);
      if (opts?.excludePinned && item.pinned) continue;
      // Scope filter: include global + matching project + matching agent
      if (item.scope === "project" && opts?.projectId && item.scopeKey !== opts.projectId) {
        continue;
      }
      if (item.scope === "agent" && opts?.agentId && item.scopeKey !== opts.agentId) {
        continue;
      }

      const rawBm25 = Number(r.bm25_rank ?? 0);
      // In SQLite FTS5, more negative bm25 = better match
      const textRelevance = 1 / (1 + Math.exp(rawBm25));
      const scopeBoost =
        item.scope === "agent" ? 1.45 : item.scope === "project" ? 1.2 : 1.0;
      const pinnedBoost = item.pinned ? 1.15 : 1.0;
      const score = textRelevance * scopeBoost * pinnedBoost * Math.max(0.25, item.decayScore) * item.confidence;
      scored.push({ ...item, score });
    }

    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, limit);
  }

  touchMemoryUsage(ids: string[]): void {
    if (ids.length === 0) return;
    const now = new Date().toISOString();
    const stmt = this.db.prepare(
      "UPDATE memory_items SET last_used_at = ?, decay_score = MIN(1.0, decay_score + 0.05) WHERE id = ?"
    );
    this.db.exec("BEGIN");
    try {
      for (const id of ids) {
        stmt.run(now, id);
      }
      this.db.exec("COMMIT");
    } catch {
      try {
        this.db.exec("ROLLBACK");
      } catch {
        /* ignore */
      }
    }
  }

  insertEpisode(ep: EpisodeRecord): void {
    this.db
      .prepare(
        `INSERT INTO episodes (
          id, session_id, project_id, agent_id, summary, user_prompt, assistant_reply,
          tools_json, outcome, decay_score, summarized, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          summary = excluded.summary,
          decay_score = excluded.decay_score,
          summarized = excluded.summarized`
      )
      .run(
        ep.id,
        ep.sessionId,
        ep.projectId,
        ep.agentId,
        ep.summary,
        ep.userPrompt,
        ep.assistantReply,
        JSON.stringify(ep.toolsUsed),
        ep.outcome,
        ep.decayScore,
        ep.summarized ? 1 : 0,
        ep.createdAt
      );

    this.db.prepare("DELETE FROM episodes_fts WHERE id = ?").run(ep.id);
    this.db
      .prepare("INSERT INTO episodes_fts (id, summary, user_prompt, tools) VALUES (?, ?, ?, ?)")
      .run(ep.id, ep.summary, ep.userPrompt, ep.toolsUsed.join(" "));
  }

  listEpisodes(limit = 40): EpisodeRecord[] {
    const rows = this.db
      .prepare("SELECT * FROM episodes ORDER BY created_at DESC LIMIT ?")
      .all(limit) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapEpisodeRow(r));
  }

  searchEpisodes(query: string, limit = 5): EpisodeRecord[] {
    const ftsQuery = sanitizeFtsQuery(query);
    if (!ftsQuery) return this.listEpisodes(limit);
    const rows = this.db
      .prepare(
        `SELECT e.* FROM episodes_fts
         JOIN episodes e ON e.id = episodes_fts.id
         WHERE episodes_fts MATCH ?
         ORDER BY bm25(episodes_fts) ASC
         LIMIT ?`
      )
      .all(ftsQuery, limit) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapEpisodeRow(r));
  }

  deleteEpisode(id: string): void {
    this.db.prepare("DELETE FROM episodes WHERE id = ?").run(id);
    this.db.prepare("DELETE FROM episodes_fts WHERE id = ?").run(id);
  }

  upsertSkill(skill: SkillRecord): void {
    this.db
      .prepare(
        `INSERT INTO skills (
          name, title, description, triggers_json, status, has_scripts,
          script_paths_json, script_hash, approved_script_hash, approved_at,
          permissions_json, body, file_path, content_hash, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(name) DO UPDATE SET
          title = excluded.title,
          description = excluded.description,
          triggers_json = excluded.triggers_json,
          status = excluded.status,
          has_scripts = excluded.has_scripts,
          script_paths_json = excluded.script_paths_json,
          script_hash = excluded.script_hash,
          approved_script_hash = excluded.approved_script_hash,
          approved_at = excluded.approved_at,
          permissions_json = excluded.permissions_json,
          body = excluded.body,
          file_path = excluded.file_path,
          content_hash = excluded.content_hash,
          updated_at = excluded.updated_at`
      )
      .run(
        skill.name,
        skill.title,
        skill.description,
        JSON.stringify(skill.triggers),
        skill.status,
        skill.hasScripts ? 1 : 0,
        JSON.stringify(skill.scriptPaths),
        skill.scriptHash,
        skill.approvedScriptHash,
        skill.approvedAt,
        JSON.stringify(skill.permissions ?? {}),
        skill.body,
        skill.filePath,
        skill.contentHash,
        skill.createdAt,
        skill.updatedAt
      );

    this.db.prepare("DELETE FROM skills_fts WHERE name = ?").run(skill.name);
    this.db
      .prepare(
        "INSERT INTO skills_fts (name, title, description, triggers, body) VALUES (?, ?, ?, ?, ?)"
      )
      .run(
        skill.name,
        skill.title,
        skill.description,
        skill.triggers.join(" "),
        skill.body.slice(0, 800)
      );
  }

  listSkills(): SkillRecord[] {
    const rows = this.db
      .prepare("SELECT * FROM skills ORDER BY status ASC, updated_at DESC")
      .all() as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapSkillRow(r));
  }

  getSkill(name: string): SkillRecord | null {
    const row = this.db.prepare("SELECT * FROM skills WHERE name = ?").get(name) as
      | Record<string, unknown>
      | undefined;
    return row ? this.mapSkillRow(row) : null;
  }

  /**
   * Deterministic FTS5 skill router: returns AT MOST ONE relevant active/probation skill
   * (never dumps the full list of skills into the prompt!).
   */
  routeTopSkill(query: string): SkillRecord | null {
    const ftsQuery = sanitizeFtsQuery(query);
    if (!ftsQuery) return null;
    const rows = this.db
      .prepare(
        `SELECT s.*, bm25(skills_fts) AS rank
         FROM skills_fts
         JOIN skills s ON s.name = skills_fts.name
         WHERE skills_fts MATCH ?
           AND s.status IN ('active', 'probation')
         ORDER BY bm25(skills_fts) ASC
         LIMIT 5`
      )
      .all(ftsQuery) as Array<Record<string, unknown>>;

    for (const r of rows) {
      const skill = this.mapSkillRow(r);
      // Scripted skills must NEVER be routed as runnable unless approved hash matches current hash
      if (skill.hasScripts && skill.approvedScriptHash !== skill.scriptHash) {
        continue;
      }
      return skill;
    }
    return null;
  }

  recordSkillOutcome(skillName: string, modelId: string, success: boolean): void {
    const now = new Date().toISOString();
    const incSuccess = success ? 1 : 0;
    const incFailure = success ? 0 : 1;
    this.db
      .prepare(
        `INSERT INTO skill_stats (skill_name, model_id, success_count, failure_count, last_used_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(skill_name, model_id) DO UPDATE SET
           success_count = success_count + ?,
           failure_count = failure_count + ?,
           last_used_at = excluded.last_used_at`
      )
      .run(skillName, modelId, incSuccess, incFailure, now, incSuccess, incFailure);
  }

  listAllSkillStats(): SkillStats[] {
    const rows = this.db.prepare("SELECT * FROM skill_stats").all() as Array<
      Record<string, unknown>
    >;
    return rows.map((r) => ({
      skillName: String(r.skill_name),
      modelId: String(r.model_id),
      successCount: Number(r.success_count ?? 0),
      failureCount: Number(r.failure_count ?? 0),
      lastUsedAt: r.last_used_at ? String(r.last_used_at) : null,
    }));
  }

  checkIntegrity(): boolean {
    try {
      const row = this.db.prepare("PRAGMA integrity_check").get() as
        | { integrity_check?: string }
        | undefined;
      return row?.integrity_check === "ok";
    } catch {
      return false;
    }
  }

  private mapMemoryRow(r: Record<string, unknown>): MemoryItem {
    return {
      id: String(r.id),
      type: String(r.type) as MemoryType,
      scope: String(r.scope) as MemoryScope,
      scopeKey: String(r.scope_key),
      title: String(r.title),
      text: String(r.text),
      tags: JSON.parse(String(r.tags_json || "[]")),
      source: String(r.source),
      confidence: Number(r.confidence ?? 0.9),
      pinned: Number(r.pinned) === 1,
      decayScore: Number(r.decay_score ?? 1.0),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
      lastUsedAt: String(r.last_used_at),
      filePath: String(r.file_path),
      contentHash: String(r.content_hash),
    };
  }

  private mapEpisodeRow(r: Record<string, unknown>): EpisodeRecord {
    return {
      id: String(r.id),
      sessionId: String(r.session_id),
      projectId: String(r.project_id),
      agentId: String(r.agent_id),
      summary: String(r.summary),
      userPrompt: String(r.user_prompt),
      assistantReply: String(r.assistant_reply),
      toolsUsed: JSON.parse(String(r.tools_json || "[]")),
      outcome: (String(r.outcome) as EpisodeRecord["outcome"]) || "success",
      decayScore: Number(r.decay_score ?? 1.0),
      summarized: Number(r.summarized) === 1,
      createdAt: String(r.created_at),
    };
  }

  private mapSkillRow(r: Record<string, unknown>): SkillRecord {
    return {
      name: String(r.name),
      title: String(r.title),
      description: String(r.description),
      triggers: JSON.parse(String(r.triggers_json || "[]")),
      status: String(r.status) as SkillStatus,
      hasScripts: Number(r.has_scripts) === 1,
      scriptPaths: JSON.parse(String(r.script_paths_json || "[]")),
      scriptHash: r.script_hash ? String(r.script_hash) : null,
      approvedScriptHash: r.approved_script_hash ? String(r.approved_script_hash) : null,
      approvedAt: r.approved_at ? String(r.approved_at) : null,
      permissions: JSON.parse(String(r.permissions_json || "{}")),
      body: String(r.body),
      filePath: String(r.file_path),
      contentHash: String(r.content_hash),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  }
}
