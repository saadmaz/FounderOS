import { describe, expect, it } from "vitest";
import { MAX_RECURRENCE_INSTANCES, expandRecurrence, recurrenceSummary } from "../recurrence";

const start = new Date(2026, 0, 31, 9, 0).getTime(); // 31 Jan 2026, 09:00

describe("expandRecurrence", () => {
  it("always includes the start as the first occurrence", () => {
    expect(expandRecurrence(start, { frequency: "daily", interval: 1, endMode: "count", count: 1 })).toEqual([start]);
  });

  it("steps daily and weekly by the interval", () => {
    const daily = expandRecurrence(start, { frequency: "daily", interval: 2, endMode: "count", count: 3 });
    expect(daily.map((t) => new Date(t).getDate())).toEqual([31, 2, 4]);
    const weekly = expandRecurrence(start, { frequency: "weekly", interval: 1, endMode: "count", count: 3 });
    expect(weekly[2] - weekly[0]).toBe(14 * 86_400_000);
  });

  it("steps monthly from the previous occurrence, so month-end drift compounds", () => {
    const monthly = expandRecurrence(start, { frequency: "monthly", interval: 1, endMode: "count", count: 3 });
    // 31 Jan + 1 month rolls into March (no 31 Feb), then +1 month from there.
    expect(monthly.map((t) => [new Date(t).getMonth(), new Date(t).getDate()])).toEqual([
      [0, 31],
      [2, 3],
      [3, 3],
    ]);
  });

  it("stops at the until date, inclusive", () => {
    const until = new Date(2026, 1, 2, 9, 0).getTime();
    const dates = expandRecurrence(start, { frequency: "daily", interval: 1, endMode: "until", until });
    expect(dates).toHaveLength(3);
    expect(dates.at(-1)).toBe(until);
  });

  it("caps every series at MAX_RECURRENCE_INSTANCES", () => {
    expect(expandRecurrence(start, { frequency: "daily", interval: 1, endMode: "count", count: 1000 })).toHaveLength(
      MAX_RECURRENCE_INSTANCES
    );
    expect(expandRecurrence(start, { frequency: "daily", interval: 1, endMode: "until" })).toHaveLength(
      MAX_RECURRENCE_INSTANCES
    );
  });

  it("treats a zero, negative or fractional interval as safe values", () => {
    const zero = expandRecurrence(start, { frequency: "daily", interval: 0, endMode: "count", count: 2 });
    expect(zero[1] - zero[0]).toBe(86_400_000);
    const frac = expandRecurrence(start, { frequency: "daily", interval: 2.7, endMode: "count", count: 2 });
    expect(frac[1] - frac[0]).toBe(2 * 86_400_000);
  });
});

describe("recurrenceSummary", () => {
  it("describes single and multi-unit intervals", () => {
    expect(recurrenceSummary("weekly", 1)).toBe("Repeats weekly");
    expect(recurrenceSummary("daily", 3)).toBe("Repeats every 3 days");
    expect(recurrenceSummary("monthly", 2)).toBe("Repeats every 2 months");
  });
});
