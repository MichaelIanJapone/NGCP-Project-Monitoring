import { describe, expect, it } from "vitest";
import {
  activityClock,
  dueFrom,
  elapsedDays,
  manilaToday,
  recordedDeadline,
} from "./activity-clock";

describe("activity clocks", () => {
  const start = "2026-01-01T00:00:00.000Z";
  it("calculates elapsed days without using a deadline", () => {
    expect(elapsedDays("2026-11-17T16:00:00Z", "2026-11-22")).toBe(5);
    expect(elapsedDays("2026-11-22", "2026-11-22")).toBe(0);
    expect(elapsedDays("2026-11-23", "2026-11-22")).toBeNull();
    expect(elapsedDays(null, "2026-11-22")).toBeNull();
  });
  it("distinguishes day zero, warnings, due today, and overdue", () => {
    expect(activityClock("otca", start, null, "2026-01-01")).toMatchObject({
      days: 0,
      limit: 21,
      tone: "green",
    });
    expect(activityClock("otca", start, null, "2026-01-17")).toMatchObject({
      days: 16,
      label: "Due soon",
    });
    expect(activityClock("otca", start, null, "2026-01-22")).toMatchObject({
      days: 21,
      label: "Due today",
    });
    expect(activityClock("otca", start, null, "2026-01-23")).toMatchObject({
      days: 22,
      label: "Overdue",
    });
    expect(activityClock("sis-fs", start, null, "2026-02-20")).toMatchObject({
      days: 50,
      label: "Due today",
    });
  });
  it("uses recorded release dates and applies the Memo deadline", () => {
    expect(
      activityClock("sis-fs", start, "2026-01-05", "2026-03-01"),
    ).toMatchObject({ days: 4, label: "Released", tone: "neutral" });
    expect(
      activityClock("otca", start, null, "2026-03-01", true),
    ).toMatchObject({ days: null, label: "Closed", tone: "neutral" });
    expect(activityClock("memos", start, null, "2026-06-01")).toMatchObject({
      days: 151,
      limit: 21,
      label: "Overdue",
      tone: "red",
    });
  });
  it("deducts paused days from COTA and SIS and moves the deadline", () => {
    const stop = "2026-01-06";
    const resume = "2026-01-10";
    expect(activityClock("otca", start, null, "2026-01-09", false, stop, resume))
      .toMatchObject({ days: 5, label: "Stop Time" });
    expect(activityClock("sis-fs", start, "2026-01-12", "2026-01-25", false, stop, resume))
      .toMatchObject({ days: 7, label: "Released" });
    expect(dueFrom(start, 21, stop, resume, "2026-01-09")).toBeNull();
    expect(dueFrom(start, 21, stop, resume, "2026-01-10")).toBe("2026-01-26");
  });
  it("handles missing and future starts and rolls over at Manila midnight", () => {
    expect(activityClock("otca", null, null, "2026-01-01").days).toBeNull();
    expect(activityClock("otca", "2026-02-01", null, "2026-01-01").label).toBe(
      "Scheduled",
    );
    expect(manilaToday(new Date("2026-01-01T16:00:00Z"))).toBe("2026-01-02");
  });
  it("derives calendar deadlines and uses recorded PASS or TDP dates directly", () => {
    expect(dueFrom("2026-12-20", 21)).toBe("2027-01-10");
    expect(dueFrom("2032-02-01", 50)).toBe("2032-03-22");
    expect(dueFrom(null, 21)).toBeNull();
    expect(recordedDeadline("2026-01-23", "2026-01-23", false).label).toBe(
      "Due today",
    );
    expect(recordedDeadline("2026-01-23", "2026-01-24", false).label).toBe(
      "Overdue",
    );
  });
});
