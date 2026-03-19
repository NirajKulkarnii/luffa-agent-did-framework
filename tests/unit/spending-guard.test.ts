/**
 * Unit Tests — SpendingGuard
 *
 * Pure in-memory tests, no I/O, no network.
 * Time is injected via the `atMs` parameter on record() so windows
 * can be fast-forwarded without real sleeps.
 */

import { SpendingGuard } from "../../src/security/spending-guard";

const ONE_HOUR_MS = 60 * 60 * 1000;
const ONE_DAY_MS  = 24 * ONE_HOUR_MS;
const ONE_WEEK_MS = 7  * ONE_DAY_MS;

// ─── No Limits ────────────────────────────────────────────────────────────────

describe("SpendingGuard with no limits configured", () => {
  it("should allow any transfer when no limits are set", () => {
    const guard = new SpendingGuard({});
    expect(guard.check(1_000_000).allowed).toBe(true);
  });

  it("should always return allowed after recording many transfers", () => {
    const guard = new SpendingGuard({});
    for (let i = 0; i < 100; i++) guard.record(10);
    expect(guard.check(999).allowed).toBe(true);
  });
});

// ─── Hourly Limit ─────────────────────────────────────────────────────────────

describe("Hourly limit", () => {
  it("should allow a transfer that fits within the hourly limit", () => {
    const guard = new SpendingGuard({ hourlyEDS: 5 });
    expect(guard.check(4.99).allowed).toBe(true);
  });

  it("should block a transfer that exceeds the hourly limit in one shot", () => {
    const guard = new SpendingGuard({ hourlyEDS: 5 });
    const result = guard.check(5.01);
    expect(result.allowed).toBe(false);
    expect(result.reason).toMatch(/hourly/i);
  });

  it("should block when accumulated spend would exceed the hourly limit", () => {
    const guard = new SpendingGuard({ hourlyEDS: 5 });
    const now = Date.now();
    guard.record(3, now - 10_000); // 3 EDS recorded 10s ago
    const result = guard.check(2.01);
    expect(result.allowed).toBe(false);
    expect(result.reason).toMatch(/hourly/i);
  });

  it("should allow once previous spend is outside the rolling hour window", () => {
    const guard = new SpendingGuard({ hourlyEDS: 5 });
    const now = Date.now();
    guard.record(4.5, now - ONE_HOUR_MS - 1); // just outside the window
    expect(guard.check(4.5).allowed).toBe(true);
  });

  it("should report correct remaining amount in the window", () => {
    const guard = new SpendingGuard({ hourlyEDS: 10 });
    guard.record(3);
    const result = guard.check(1);
    expect(result.windows.lastHour.spent).toBeCloseTo(3);
    expect(result.windows.lastHour.remaining).toBeCloseTo(7);
  });
});

// ─── Daily Limit ──────────────────────────────────────────────────────────────

describe("Daily limit", () => {
  it("should allow a transfer within the daily limit", () => {
    const guard = new SpendingGuard({ dailyEDS: 20 });
    expect(guard.check(19.99).allowed).toBe(true);
  });

  it("should block when accumulated daily spend would be exceeded", () => {
    const guard = new SpendingGuard({ dailyEDS: 20 });
    const now = Date.now();
    guard.record(15, now - ONE_HOUR_MS * 2);
    const result = guard.check(5.01);
    expect(result.allowed).toBe(false);
    expect(result.reason).toMatch(/daily/i);
  });

  it("should allow once previous spend is outside the rolling day window", () => {
    const guard = new SpendingGuard({ dailyEDS: 20 });
    const now = Date.now();
    guard.record(19, now - ONE_DAY_MS - 1); // just outside the window
    expect(guard.check(19).allowed).toBe(true);
  });
});

// ─── Weekly Limit ─────────────────────────────────────────────────────────────

describe("Weekly limit", () => {
  it("should allow a transfer within the weekly limit", () => {
    const guard = new SpendingGuard({ weeklyEDS: 50 });
    expect(guard.check(49.99).allowed).toBe(true);
  });

  it("should block when accumulated weekly spend would be exceeded", () => {
    const guard = new SpendingGuard({ weeklyEDS: 50 });
    const now = Date.now();
    guard.record(40, now - ONE_DAY_MS * 3); // 3 days ago, still in window
    const result = guard.check(10.01);
    expect(result.allowed).toBe(false);
    expect(result.reason).toMatch(/weekly/i);
  });

  it("should allow once previous spend is outside the rolling week window", () => {
    const guard = new SpendingGuard({ weeklyEDS: 50 });
    const now = Date.now();
    guard.record(49, now - ONE_WEEK_MS - 1); // just outside the window
    expect(guard.check(49).allowed).toBe(true);
  });
});

// ─── Combined Limits ──────────────────────────────────────────────────────────

describe("Combined hourly + daily + weekly limits", () => {
  it("should block on hourly limit even if daily and weekly are fine", () => {
    const guard = new SpendingGuard({ hourlyEDS: 2, dailyEDS: 20, weeklyEDS: 50 });
    guard.record(1.5);
    const result = guard.check(1);
    expect(result.allowed).toBe(false);
    expect(result.reason).toMatch(/hourly/i);
  });

  it("should block on daily limit when hourly is fine but daily is exhausted", () => {
    const guard = new SpendingGuard({ hourlyEDS: 5, dailyEDS: 10, weeklyEDS: 50 });
    const now = Date.now();
    // spread over multiple hours so hourly is always fresh
    for (let i = 0; i < 4; i++) {
      guard.record(2.4, now - ONE_HOUR_MS * (i + 1));
    }
    // daily spent = 9.6; next transfer of 0.41 would exceed 10
    const result = guard.check(0.41);
    expect(result.allowed).toBe(false);
    expect(result.reason).toMatch(/daily/i);
  });

  it("should allow a transfer that fits all windows simultaneously", () => {
    const guard = new SpendingGuard({ hourlyEDS: 5, dailyEDS: 20, weeklyEDS: 50 });
    const now = Date.now();
    guard.record(1, now - 30 * 60 * 1000);    // 1 EDS 30 min ago
    guard.record(5, now - ONE_HOUR_MS * 3);    // 5 EDS 3 hrs ago
    guard.record(10, now - ONE_DAY_MS * 2);    // 10 EDS 2 days ago
    // hourly: 1, daily: 6, weekly: 16 — all well within limits
    expect(guard.check(2).allowed).toBe(true);
  });
});

// ─── check() vs record() vs checkAndRecord() ─────────────────────────────────

describe("check() does not record; record() does; checkAndRecord() does both", () => {
  it("should not record the spend on check()", () => {
    const guard = new SpendingGuard({ hourlyEDS: 5 });
    guard.check(4);
    guard.check(4);
    // Nothing recorded — still allowed
    expect(guard.check(4).allowed).toBe(true);
  });

  it("should record on record() and affect subsequent checks", () => {
    const guard = new SpendingGuard({ hourlyEDS: 5 });
    guard.record(4);
    expect(guard.check(1.01).allowed).toBe(false);
  });

  it("should record on checkAndRecord() if allowed", () => {
    const guard = new SpendingGuard({ hourlyEDS: 5 });
    const result = guard.checkAndRecord(4);
    expect(result.allowed).toBe(true);
    // Now 4 EDS recorded — 1.01 would exceed limit
    expect(guard.check(1.01).allowed).toBe(false);
  });

  it("should NOT record on checkAndRecord() if blocked", () => {
    const guard = new SpendingGuard({ hourlyEDS: 3 });
    guard.record(3); // exhaust limit
    const result = guard.checkAndRecord(1);
    expect(result.allowed).toBe(false);
    // Ledger still at 3 EDS — nothing extra recorded
    expect(guard.getHistory()).toHaveLength(1);
  });
});

// ─── History Persistence ──────────────────────────────────────────────────────

describe("loadHistory() and getHistory()", () => {
  it("should restore history and count prior spend against limits", () => {
    const guard = new SpendingGuard({ hourlyEDS: 5 });
    guard.loadHistory([{ amount: 4, timestamp: Date.now() - 10_000 }]);
    expect(guard.check(1.01).allowed).toBe(false);
  });

  it("should discard records older than 7 days on loadHistory()", () => {
    const guard = new SpendingGuard({ weeklyEDS: 5 });
    guard.loadHistory([
      { amount: 4.9, timestamp: Date.now() - ONE_WEEK_MS - 1 }, // too old
    ]);
    expect(guard.check(4.9).allowed).toBe(true);
  });

  it("should export the current ledger via getHistory()", () => {
    const guard = new SpendingGuard({});
    guard.record(1.5);
    guard.record(2.0);
    const history = guard.getHistory();
    expect(history).toHaveLength(2);
    expect(history[0].amount).toBe(1.5);
    expect(history[1].amount).toBe(2.0);
  });

  it("should round-trip: save and restore history exactly", () => {
    const original = new SpendingGuard({ dailyEDS: 10 });
    original.record(3);
    original.record(4);

    const restored = new SpendingGuard({ dailyEDS: 10 });
    restored.loadHistory(original.getHistory());

    // restored has 7 EDS recorded — 3.01 would exceed 10? No, 7 + 3 = 10, OK.
    expect(restored.check(3).allowed).toBe(true);
    expect(restored.check(3.01).allowed).toBe(false);
  });

  it("should prune records older than 7 days from getHistory()", () => {
    const guard = new SpendingGuard({});
    guard.record(1, Date.now() - ONE_WEEK_MS - 1); // expired
    guard.record(2, Date.now() - 1000);              // active
    expect(guard.getHistory()).toHaveLength(1);
    expect(guard.getHistory()[0].amount).toBe(2);
  });
});

// ─── Window Metadata ──────────────────────────────────────────────────────────

describe("SpendCheckResult window metadata", () => {
  it("should report limit as undefined when no limit is set for a window", () => {
    const guard = new SpendingGuard({ hourlyEDS: 5 }); // no daily/weekly
    const result = guard.check(1);
    expect(result.windows.lastDay.limit).toBeUndefined();
    expect(result.windows.lastDay.remaining).toBeUndefined();
    expect(result.windows.lastWeek.limit).toBeUndefined();
  });

  it("should report zero remaining when limit is exactly exhausted", () => {
    const guard = new SpendingGuard({ hourlyEDS: 5 });
    guard.record(5);
    const result = guard.check(0.01);
    expect(result.windows.lastHour.remaining).toBe(0);
  });
});

// ─── Summary ──────────────────────────────────────────────────────────────────

describe("summary()", () => {
  it("should include spending guard status header", () => {
    const guard = new SpendingGuard({ hourlyEDS: 5, dailyEDS: 20 });
    guard.record(1.5);
    const text = guard.summary();
    expect(text).toContain("Spending Guard");
    expect(text).toContain("Last hour");
    expect(text).toContain("Last day");
    expect(text).toContain("Last week");
  });

  it("should show 'no limit' for unconfigured windows", () => {
    const guard = new SpendingGuard({});
    expect(guard.summary()).toContain("no limit");
  });

  it("should reflect recorded spend in the summary", () => {
    const guard = new SpendingGuard({ hourlyEDS: 10 });
    guard.record(3.5);
    const text = guard.summary();
    expect(text).toContain("3.5000");
    expect(text).toContain("10");
  });
});
