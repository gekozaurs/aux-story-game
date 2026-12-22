import "server-only";

/**
 * Per-tier stopwatch for /api/music/resolve. Every tier records how long it
 * took and how it ended, so one request yields:
 *   - a `Server-Timing` header (visible in DevTools → Network → Timing)
 *   - one log line: `[music/resolve] artist::title cache=312ms(miss) ytmusic=480ms(hit) … total=801ms → ytmusic`
 */

export type TierOutcome = "hit" | "miss" | "timeout" | "error" | "skipped" | "aborted" | "shared";

interface Mark {
  name: string;
  ms: number;
  outcome: TierOutcome;
  note?: string;
}

export class TierTimings {
  private readonly t0 = performance.now();
  private readonly marks: Mark[] = [];

  /** ms since the request started */
  elapsed() {
    return Math.round(performance.now() - this.t0);
  }

  record(name: string, ms: number, outcome: TierOutcome, note?: string) {
    this.marks.push({ name, ms: Math.round(ms), outcome, note });
  }

  skip(name: string, note?: string) {
    this.record(name, 0, "skipped", note);
  }

  /**
   * Time one tier. `classify` maps its value to hit/miss (default: truthy = hit).
   * A thrown error is recorded and rethrown.
   */
  async time<T>(name: string, run: () => Promise<T>, classify?: (v: T) => TierOutcome): Promise<T> {
    const start = performance.now();
    try {
      const v = await run();
      this.record(name, performance.now() - start, classify ? classify(v) : v ? "hit" : "miss");
      return v;
    } catch (e) {
      const outcome: TierOutcome =
        (e as Error)?.name === "TimeoutError" || /timed out/i.test(String((e as Error)?.message))
          ? "timeout"
          : (e as Error)?.name === "AbortError"
          ? "aborted"
          : "error";
      this.record(name, performance.now() - start, outcome, String((e as Error)?.message ?? e).slice(0, 120));
      throw e;
    }
  }

  /** `Server-Timing` header value (metric names must be tokens; desc is quoted) */
  header(): string {
    const parts = this.marks.map((m) => `${m.name};dur=${m.ms};desc="${m.outcome}"`);
    parts.push(`total;dur=${this.elapsed()}`);
    return parts.join(", ");
  }

  log(key: string, resolver: string) {
    const tiers = this.marks.map((m) => `${m.name}=${m.ms}ms(${m.outcome}${m.note ? `: ${m.note}` : ""})`).join(" ");
    console.info(`[music/resolve] ${key} ${tiers} total=${this.elapsed()}ms → ${resolver}`);
  }
}

/** Reject with a TimeoutError after `ms` (for work that can't take an AbortSignal) */
export function withTimeout<T>(p: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const e = new Error(`${label} timed out after ${ms}ms`);
      e.name = "TimeoutError";
      reject(e);
    }, ms);
  });
  return Promise.race([p, timeout]).finally(() => clearTimeout(timer));
}
