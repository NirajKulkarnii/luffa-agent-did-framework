/**
 * Spending Guard
 *
 * Enforces rolling time-window budgets on EDS transfers, preventing a
 * runaway LLM from draining the wallet through many micro-transfers that
 * each individually fall below the autoApproveTransferEDS threshold.
 *
 * Example: with { hourlyEDS: 5, dailyEDS: 20, weeklyEDS: 50 } configured,
 * the agent can never spend more than 5 EDS in any 60-minute window,
 * 20 EDS in any 24-hour window, or 50 EDS in any 7-day window — regardless
 * of how many individual transfers are requested.
 *
 * The guard is purely in-memory with no external dependencies. For
 * persistence across restarts call loadHistory() on startup with records
 * from your store, and persist getHistory() on shutdown.
 *
 * Usage:
 *   const guard = new SpendingGuard({ hourlyEDS: 5, dailyEDS: 20 });
 *   const result = guard.check(1.5);
 *   if (!result.allowed) { // tell user why }
 *   // after confirmed transfer:
 *   guard.record(1.5);
 */

// ─── Types ────────────────────────────────────────────────────────────────────

export interface SpendingLimits {
  /** Max EDS spendable in any rolling 60-minute window */
  hourlyEDS?: number;
  /** Max EDS spendable in any rolling 24-hour window */
  dailyEDS?: number;
  /** Max EDS spendable in any rolling 7-day window */
  weeklyEDS?: number;
}

export interface SpendRecord {
  /** Amount transferred in EDS */
  amount: number;
  /** Unix timestamp in milliseconds */
  timestamp: number;
}

export interface SpendWindow {
  /** Total EDS spent in this window */
  spent: number;
  /** Configured limit for this window (undefined = no limit) */
  limit: number | undefined;
  /** EDS remaining before the limit is hit (undefined = unlimited) */
  remaining: number | undefined;
}

export interface SpendCheckResult {
  allowed: boolean;
  /** Human-readable reason if blocked */
  reason?: string;
  windows: {
    lastHour: SpendWindow;
    lastDay: SpendWindow;
    lastWeek: SpendWindow;
  };
}

// ─── Constants ────────────────────────────────────────────────────────────────

const ONE_HOUR_MS  = 60 * 60 * 1000;
const ONE_DAY_MS   = 24 * ONE_HOUR_MS;
const ONE_WEEK_MS  = 7  * ONE_DAY_MS;

// ─── SpendingGuard ────────────────────────────────────────────────────────────

export class SpendingGuard {
  private readonly limits: SpendingLimits;
  private ledger: SpendRecord[] = [];

  constructor(limits: SpendingLimits) {
    this.limits = limits;
  }

  // ─── Public API ─────────────────────────────────────────────────────────────

  /**
   * Check whether a transfer of `amountEDS` is within all configured limits.
   * Does NOT record the spend — call record() after the transfer is confirmed.
   */
  check(amountEDS: number): SpendCheckResult {
    this.prune();
    const now = Date.now();

    const hourSpent  = this.sumSince(now - ONE_HOUR_MS);
    const daySpent   = this.sumSince(now - ONE_DAY_MS);
    const weekSpent  = this.sumSince(now - ONE_WEEK_MS);

    const windows = {
      lastHour: this.buildWindow(hourSpent,  this.limits.hourlyEDS),
      lastDay:  this.buildWindow(daySpent,   this.limits.dailyEDS),
      lastWeek: this.buildWindow(weekSpent,  this.limits.weeklyEDS),
    };

    // Check each limit from tightest to broadest so the message is specific
    if (this.limits.hourlyEDS !== undefined) {
      if (hourSpent + amountEDS > this.limits.hourlyEDS) {
        const remaining = Math.max(0, this.limits.hourlyEDS - hourSpent);
        return {
          allowed: false,
          reason: `Hourly limit reached (${hourSpent.toFixed(4)}/${this.limits.hourlyEDS} EDS used, ${remaining.toFixed(4)} remaining). Try again later.`,
          windows,
        };
      }
    }

    if (this.limits.dailyEDS !== undefined) {
      if (daySpent + amountEDS > this.limits.dailyEDS) {
        const remaining = Math.max(0, this.limits.dailyEDS - daySpent);
        return {
          allowed: false,
          reason: `Daily limit reached (${daySpent.toFixed(4)}/${this.limits.dailyEDS} EDS used, ${remaining.toFixed(4)} remaining). Try again tomorrow.`,
          windows,
        };
      }
    }

    if (this.limits.weeklyEDS !== undefined) {
      if (weekSpent + amountEDS > this.limits.weeklyEDS) {
        const remaining = Math.max(0, this.limits.weeklyEDS - weekSpent);
        return {
          allowed: false,
          reason: `Weekly limit reached (${weekSpent.toFixed(4)}/${this.limits.weeklyEDS} EDS used, ${remaining.toFixed(4)} remaining).`,
          windows,
        };
      }
    }

    return { allowed: true, windows };
  }

  /**
   * Record a confirmed transfer. Call this only after the transfer
   * has been submitted on-chain (or auto-approved).
   */
  record(amountEDS: number, atMs = Date.now()): void {
    this.ledger.push({ amount: amountEDS, timestamp: atMs });
  }

  /**
   * Atomically check and, if allowed, record the spend.
   * Equivalent to check() + record() with no time gap between them.
   */
  checkAndRecord(amountEDS: number): SpendCheckResult {
    const result = this.check(amountEDS);
    if (result.allowed) {
      this.record(amountEDS);
    }
    return result;
  }

  /**
   * Seed the ledger from persisted records (e.g. on agent startup).
   * Only records within the last 7 days are retained.
   */
  loadHistory(records: SpendRecord[]): void {
    const cutoff = Date.now() - ONE_WEEK_MS;
    this.ledger = records.filter((r) => r.timestamp >= cutoff);
  }

  /**
   * Export all records for persistence (e.g. on agent shutdown).
   */
  getHistory(): SpendRecord[] {
    this.prune();
    return [...this.ledger];
  }

  /**
   * Returns a human-readable spending summary for display in Luffa chat.
   */
  summary(): string {
    this.prune();
    const now = Date.now();
    const hourSpent = this.sumSince(now - ONE_HOUR_MS);
    const daySpent  = this.sumSince(now - ONE_DAY_MS);
    const weekSpent = this.sumSince(now - ONE_WEEK_MS);

    const lines = ["🛡️ *Spending Guard Status*", ""];

    const fmt = (spent: number, limit?: number) =>
      limit !== undefined
        ? `${spent.toFixed(4)} / ${limit} EDS (${Math.max(0, limit - spent).toFixed(4)} left)`
        : `${spent.toFixed(4)} EDS (no limit)`;

    lines.push(`⏱ Last hour:  ${fmt(hourSpent,  this.limits.hourlyEDS)}`);
    lines.push(`📅 Last day:   ${fmt(daySpent,   this.limits.dailyEDS)}`);
    lines.push(`📆 Last week:  ${fmt(weekSpent,  this.limits.weeklyEDS)}`);

    return lines.join("\n");
  }

  // ─── Private Helpers ─────────────────────────────────────────────────────────

  private sumSince(sinceMs: number): number {
    return this.ledger
      .filter((r) => r.timestamp >= sinceMs)
      .reduce((acc, r) => acc + r.amount, 0);
  }

  private prune(): void {
    const cutoff = Date.now() - ONE_WEEK_MS;
    this.ledger = this.ledger.filter((r) => r.timestamp >= cutoff);
  }

  private buildWindow(spent: number, limit: number | undefined): SpendWindow {
    return {
      spent,
      limit,
      remaining: limit !== undefined ? Math.max(0, limit - spent) : undefined,
    };
  }
}
