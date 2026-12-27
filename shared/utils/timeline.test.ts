import {
  dayNumber,
  dayOfNumber,
  timelineMonths,
  timelineRange,
  timelineSpan,
  todayNumber,
  weekdayOf,
} from "./timeline";

describe("dayNumber", () => {
  it("numbers days without a time zone", () => {
    expect(dayNumber("1970-01-01")).toBe(0);
    expect(dayNumber("1970-01-02")).toBe(1);
    expect(dayNumber("2026-12-05T23:30:00.000Z")).toBe(dayNumber("2026-12-05"));
  });

  it("refuses what is not a day", () => {
    expect(dayNumber("2026-02-30")).toBeUndefined();
    expect(dayNumber("soon")).toBeUndefined();
    expect(dayNumber(5)).toBeUndefined();
    expect(dayNumber(null)).toBeUndefined();
  });

  it("is turned back by dayOfNumber", () => {
    expect(dayOfNumber(dayNumber("2026-12-05") ?? 0)).toBe("2026-12-05");
    expect(dayOfNumber(dayNumber("2024-02-29") ?? 0)).toBe("2024-02-29");
  });
});

describe("todayNumber", () => {
  it("is the local day", () => {
    expect(dayOfNumber(todayNumber(new Date(2026, 11, 5, 23, 59)))).toBe(
      "2026-12-05"
    );
  });
});

describe("timelineSpan", () => {
  it("covers one day without an end", () => {
    const span = timelineSpan("2026-12-05");
    expect(span).toEqual({ start: span?.start, end: span?.start });
  });

  it("covers the days up to the end", () => {
    const span = timelineSpan("2026-12-05", "2026-12-09");
    expect((span?.end ?? 0) - (span?.start ?? 0)).toBe(4);
  });

  it("ignores an end before the start", () => {
    const span = timelineSpan("2026-12-05", "2026-12-01");
    expect(span?.end).toBe(span?.start);
  });

  it("is undefined without a start", () => {
    expect(timelineSpan(null, "2026-12-01")).toBeUndefined();
  });
});

describe("timelineRange", () => {
  it("shows whole months around the bars and today", () => {
    const today = dayNumber("2026-12-15") ?? 0;
    const span = timelineSpan("2026-11-20", "2027-01-10");
    const range = timelineRange(span ? [span] : [], today, 7);

    expect(dayOfNumber(range.start)).toBe("2026-11-01");
    expect(dayOfNumber(range.end)).toBe("2027-01-31");
  });

  it("shows the months around today without bars", () => {
    const range = timelineRange([], dayNumber("2026-12-15") ?? 0, 7);
    expect(dayOfNumber(range.start)).toBe("2026-12-01");
    expect(dayOfNumber(range.end)).toBe("2026-12-31");
  });
});

describe("timelineMonths", () => {
  it("lists the months with their days", () => {
    const months = timelineMonths({
      start: dayNumber("2026-12-01") ?? 0,
      end: dayNumber("2027-02-28") ?? 0,
    });

    expect(months.map((item) => [item.year, item.month, item.days])).toEqual([
      [2026, 11, 31],
      [2027, 0, 31],
      [2027, 1, 28],
    ]);
  });
});

describe("weekdayOf", () => {
  it("gives the day of the week", () => {
    expect(weekdayOf(dayNumber("2026-12-07") ?? 0)).toBe(1);
    expect(weekdayOf(dayNumber("2026-12-06") ?? 0)).toBe(0);
  });
});
