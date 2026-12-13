import { describe, expect, it } from "vitest";
import { buildIcsEvent } from "../ics";

const meeting = {
  id: "m1",
  title: "Board review; Q1, plan",
  scheduledAt: Date.UTC(2026, 2, 18, 4, 30),
  durationMinutes: 45,
  location: "Office, Colombo",
  agenda: "Line one\nLine two",
};

describe("buildIcsEvent", () => {
  const ics = buildIcsEvent(meeting, [{ displayName: "Ada", email: "ada@example.com" }, { displayName: "", email: "bo@example.com" }]);
  const lines = ics.split("\r\n");

  it("produces a CRLF-separated VCALENDAR with one VEVENT", () => {
    expect(lines[0]).toBe("BEGIN:VCALENDAR");
    expect(lines.at(-1)).toBe("END:VCALENDAR");
    expect(lines.filter((l) => l === "BEGIN:VEVENT")).toHaveLength(1);
    expect(lines).toContain("UID:m1@founderos");
  });

  it("writes start and end in UTC basic format", () => {
    expect(lines).toContain("DTSTART:20260318T043000Z");
    expect(lines).toContain("DTEND:20260318T051500Z");
  });

  it("escapes RFC 5545 special characters", () => {
    expect(lines).toContain("SUMMARY:Board review\\; Q1\\, plan");
    expect(lines).toContain("LOCATION:Office\\, Colombo");
    expect(lines).toContain("DESCRIPTION:Line one\\nLine two\\n\\nAttendees: Ada\\, bo@example.com");
  });

  it("omits empty optional fields", () => {
    const bare = buildIcsEvent({ ...meeting, location: "", agenda: "" }, []);
    expect(bare).not.toContain("LOCATION:");
    expect(bare).not.toContain("DESCRIPTION:");
  });
});
