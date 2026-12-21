import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Meeting, Task, TimeEntry } from "../types";
import { formatFileSize,
  formatHours,
  formatRelativeDate,
  initials,
  sumHours,
  sumMeetingHours,
  sumTaskActualHours,
  sumTaskEstimatedHours,
  taskMinutesSpent,
  toDateInputValue, formatMixedCurrencyTotal } from "../format";

const HOUR = 3_600_000;
const NOW = new Date(2026, 2, 18, 12, 0).getTime();
const entry = (startedAt: number, endedAt: number | null, taskId?: string) =>
  ({ startedAt, endedAt, taskId }) as unknown as TimeEntry;
const task = (id: string, estimatedMinutes?: number, isOffHours = false) =>
  ({ id, estimatedMinutes, isOffHours }) as unknown as Task;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});
afterEach(() => vi.useRealTimers());

describe("time totals", () => {
  it("counts a running entry up to now", () => {
    expect(sumHours([entry(NOW - 2 * HOUR, NOW - HOUR), entry(NOW - 30 * 60_000, null)])).toBeCloseTo(1.5);
  });

  it("only counts completed meetings", () => {
    const meetings = [
      { status: "completed", durationMinutes: 90 },
      { status: "scheduled", durationMinutes: 60 },
      { status: "cancelled", durationMinutes: 30 },
    ] as unknown as Meeting[];
    expect(sumMeetingHours(meetings)).toBe(1.5);
  });

  it("prefers logged time over the estimate for a task", () => {
    const entries = [entry(NOW - HOUR, NOW, "t1")];
    expect(taskMinutesSpent(task("t1", 15), entries)).toBe(60);
    expect(taskMinutesSpent(task("t2", 15), entries)).toBe(15);
    expect(taskMinutesSpent(task("t3"), entries)).toBe(0);
    expect(sumTaskActualHours([task("t1", 15), task("t2", 30)], entries)).toBe(1.5);
  });

  it("only bills estimated hours for off-hours tasks", () => {
    expect(sumTaskEstimatedHours([task("a", 60, true), task("b", 120, false)])).toBe(1);
  });
});

describe("formatting", () => {
  it("formats hours to one decimal place", () => {
    expect(formatHours(1.25)).toBe("1.3h");
  });

  it("returns the local calendar date for a date input", () => {
    // Local midnight must not shift to the previous day (the UTC trap).
    expect(toDateInputValue(new Date(2026, 2, 1).getTime())).toBe("2026-03-01");
  });

  it("describes recent dates relatively", () => {
    expect(formatRelativeDate(NOW - HOUR)).toBe("Today");
    expect(formatRelativeDate(NOW - 24 * HOUR)).toBe("Yesterday");
    expect(formatRelativeDate(NOW - 3 * 24 * HOUR)).toBe("3d ago");
    expect(formatRelativeDate(null)).toBe("—");
  });

  it("formats file sizes", () => {
    expect(formatFileSize(512)).toBe("512 B");
    expect(formatFileSize(1536)).toBe("1.5 KB");
    expect(formatFileSize(20 * 1024 * 1024)).toBe("20 MB");
  });

  it("takes up to two initials", () => {
    expect(initials("ada lovelace byron")).toBe("AL");
  });
});

describe("formatMixedCurrencyTotal", () => {
  it("joins a negative subtotal with a minus sign", () => {
    const total = formatMixedCurrencyTotal([
      { amount: 100, currency: "LKR" },
      { amount: -20, currency: "USD" },
    ]);
    expect(total).toMatch(/100 − \$20$/);
  });
});
