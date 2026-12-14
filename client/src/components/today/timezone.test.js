import { describe, expect, it } from "vitest";
import {
  FALLBACK_TIMEZONE,
  isValidIanaTimezone,
  resolveUserTimezone,
  todayDateString,
} from "./timezone";

describe("timezone", () => {
  it("accepts real IANA identifiers and rejects invalid values", () => {
    expect(isValidIanaTimezone("Africa/Lagos")).toBe(true);
    expect(isValidIanaTimezone("UTC")).toBe(true);
    expect(isValidIanaTimezone("America/New_York")).toBe(true);
    expect(isValidIanaTimezone("Not/AZone")).toBe(false);
    expect(isValidIanaTimezone("")).toBe(false);
    expect(isValidIanaTimezone(null)).toBe(false);
    expect(isValidIanaTimezone(undefined)).toBe(false);
  });

  it("resolves to the browser timezone when it is a valid IANA identifier", () => {
    const resolved = resolveUserTimezone();
    expect(isValidIanaTimezone(resolved)).toBe(true);
  });

  it("returns a calendar date string for a valid timezone", () => {
    expect(todayDateString("UTC")).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(todayDateString("Africa/Lagos")).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("falls back to UTC for invalid timezones", () => {
    expect(todayDateString("Not/AZone")).toBe(todayDateString(FALLBACK_TIMEZONE));
  });
});
