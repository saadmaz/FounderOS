import { describe, expect, it } from "vitest";
import { dashboardPeriodBounds, dateRangePresetBounds } from "../date-range";

const today = new Date(2026, 2, 18, 15, 30); // Wednesday 18 Mar 2026
const d = (y: number, m: number, day: number) => new Date(y, m, day).getTime();

describe("dateRangePresetBounds", () => {
  it("returns null for all time", () => {
    expect(dateRangePresetBounds("all", today)).toBeNull();
  });

  it("returns half-open calendar ranges", () => {
    expect(dateRangePresetBounds("this_month", today)).toEqual([d(2026, 2, 1), d(2026, 3, 1)]);
    expect(dateRangePresetBounds("last_month", today)).toEqual([d(2026, 1, 1), d(2026, 2, 1)]);
    expect(dateRangePresetBounds("this_year", today)).toEqual([d(2026, 0, 1), d(2027, 0, 1)]);
  });

  it("crosses the year boundary for last month in January", () => {
    expect(dateRangePresetBounds("last_month", new Date(2026, 0, 10))).toEqual([d(2025, 11, 1), d(2026, 0, 1)]);
  });
});

describe("dashboardPeriodBounds", () => {
  const none = { from: "", to: "" };

  it("runs this week from Monday to the end of today", () => {
    expect(dashboardPeriodBounds("this_week", none, today)).toEqual({
      range: [d(2026, 2, 16), d(2026, 2, 19)],
      previous: [d(2026, 2, 9), d(2026, 2, 16)],
    });
  });

  it("treats Sunday as the end of the week, not the start", () => {
    const sunday = new Date(2026, 2, 22, 12);
    expect(dashboardPeriodBounds("this_week", none, sunday)?.range[0]).toBe(d(2026, 2, 16));
  });

  it("uses whole calendar periods for last week, month and year", () => {
    expect(dashboardPeriodBounds("last_week", none, today)?.range).toEqual([d(2026, 2, 9), d(2026, 2, 16)]);
    expect(dashboardPeriodBounds("last_month", none, today)).toEqual({
      range: [d(2026, 1, 1), d(2026, 2, 1)],
      previous: [d(2026, 0, 1), d(2026, 1, 1)],
    });
    expect(dashboardPeriodBounds("last_year", none, today)?.range).toEqual([d(2025, 0, 1), d(2026, 0, 1)]);
  });

  it("makes a custom range inclusive and compares it with an equal-length window", () => {
    expect(dashboardPeriodBounds("custom", { from: "2026-03-01", to: "2026-03-10" }, today)).toEqual({
      range: [d(2026, 2, 1), d(2026, 2, 11)],
      previous: [d(2026, 1, 19), d(2026, 2, 1)],
    });
  });

  it("returns null for an incomplete or backwards custom range", () => {
    expect(dashboardPeriodBounds("custom", { from: "2026-03-01", to: "" }, today)).toBeNull();
    expect(dashboardPeriodBounds("custom", { from: "2026-03-10", to: "2026-03-01" }, today)).toBeNull();
  });
});
