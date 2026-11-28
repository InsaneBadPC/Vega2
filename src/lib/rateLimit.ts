/**
 * Minimal in-memory sliding-window rate limiter used by the Express backend.
 * Per-process (Termux runs a single process), no external dependency.
 */

export type RateLimitRule = {
  /** Maximum number of requests inside the window. */
  limit: number;
  /** Window length in milliseconds. */
  windowMs: number;
};

export type RateLimitResult = {
  allowed: boolean;
  remaining: number;
  retryAfterSec: number;
};

export const API_RATE_LIMITS: Record<string, RateLimitRule> = {
  health: { limit: 300, windowMs: 60_000 },
  "assistant-chat": { limit: 40, windowMs: 60_000 },
  "assistant-tts": { limit: 40, windowMs: 60_000 },
  "assistant-transcribe": { limit: 20, windowMs: 60_000 },
  "assistant-test-llm": { limit: 20, windowMs: 60_000 },
  "fetch-proxy": { limit: 60, windowMs: 60_000 },
  exec: { limit: 120, windowMs: 60_000 },
  default: { limit: 300, windowMs: 60_000 },
};

/** Maps an /api path to a rate-limit bucket. */
export function classifyApiPath(apiPath: string): string {
  if (apiPath === "/health" || apiPath.startsWith("/health?")) return "health";
  if (apiPath.startsWith("/assistant/chat")) return "assistant-chat";
  if (apiPath.startsWith("/assistant/tts")) return "assistant-tts";
  if (apiPath.startsWith("/assistant/transcribe")) return "assistant-transcribe";
  if (apiPath.startsWith("/assistant/test-llm")) return "assistant-test-llm";
  if (apiPath.startsWith("/fetch-proxy")) return "fetch-proxy";
  if (apiPath.startsWith("/termux/exec")) return "exec";
  return "default";
}

type BucketEntry = { hits: number[] };

export class RateLimiter {
  private buckets = new Map<string, BucketEntry>();
  private lastSweep = 0;

  constructor(
    private rules: Record<string, RateLimitRule> = API_RATE_LIMITS,
    private now: () => number = Date.now
  ) {}

  /** Records a hit and reports whether the caller is still under the limit. */
  hit(bucket: string, key: string): RateLimitResult {
    const rule = this.rules[bucket] ?? this.rules.default ?? { limit: 300, windowMs: 60_000 };
    const now = this.now();
    const id = `${bucket}\u0000${key}`;

    this.maybeSweep(now);

    const entry = this.buckets.get(id) ?? { hits: [] };
    const cutoff = now - rule.windowMs;
    entry.hits = entry.hits.filter((t) => t > cutoff);

    if (entry.hits.length >= rule.limit) {
      const oldest = entry.hits[0] ?? now;
      const retryAfterSec = Math.max(1, Math.ceil((oldest + rule.windowMs - now) / 1000));
      this.buckets.set(id, entry);
      return { allowed: false, remaining: 0, retryAfterSec };
    }

    entry.hits.push(now);
    this.buckets.set(id, entry);
    return {
      allowed: true,
      remaining: Math.max(0, rule.limit - entry.hits.length),
      retryAfterSec: 0,
    };
  }

  reset(): void {
    this.buckets.clear();
    this.lastSweep = 0;
  }

  size(): number {
    return this.buckets.size;
  }

  /** Drops expired entries so a long-running server cannot grow without bound. */
  private maybeSweep(now: number): void {
    if (now - this.lastSweep < 60_000 && this.buckets.size < 2000) return;
    this.lastSweep = now;
    const maxWindow = Math.max(
      ...Object.values(this.rules).map((r) => r.windowMs),
      60_000
    );
    for (const [id, entry] of this.buckets) {
      const keep = entry.hits.some((t) => now - t <= maxWindow);
      if (!keep) this.buckets.delete(id);
    }
  }
}
