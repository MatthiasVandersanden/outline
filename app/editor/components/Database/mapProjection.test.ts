import { axisTicks } from "./ChartLayout";
import { monthDays } from "./CalendarLayout";
import { fitPlaces, project, unproject } from "./mapProjection";

describe("project", () => {
  it("puts the origin in the middle of the world", () => {
    expect(project({ lat: 0, lng: 0 }, 0)).toEqual({ x: 128, y: 128 });
  });

  it("is reversed by unproject", () => {
    const place = { lat: 52.3676, lng: 4.9041 };
    const back = unproject(project(place, 12), 12);
    expect(back.lat).toBeCloseTo(place.lat, 5);
    expect(back.lng).toBeCloseTo(place.lng, 5);
  });

  it("keeps the poles on the map", () => {
    expect(project({ lat: 90, lng: 0 }, 0).y).toBeCloseTo(0, 1);
    expect(project({ lat: -90, lng: 0 }, 0).y).toBeCloseTo(256, 1);
  });
});

describe("fitPlaces", () => {
  it("shows the world when there are no places", () => {
    expect(fitPlaces([], 600, 380).zoom).toBe(1);
  });

  it("centers on a single place", () => {
    const { center, zoom } = fitPlaces([{ lat: 10, lng: 20 }], 600, 380);
    expect(center.lat).toBeCloseTo(10, 5);
    expect(center.lng).toBeCloseTo(20, 5);
    expect(zoom).toBe(12);
  });

  it("zooms out until all places fit", () => {
    const places = [
      { lat: 52.37, lng: 4.9 },
      { lat: 40.71, lng: -74.0 },
    ];
    const { center, zoom } = fitPlaces(places, 600, 380);
    const a = project(places[0], zoom);
    const b = project(places[1], zoom);
    expect(Math.abs(a.x - b.x)).toBeLessThanOrEqual(600);
    expect(center.lng).toBeLessThan(4.9);
    expect(center.lng).toBeGreaterThan(-74);
  });
});

describe("axisTicks", () => {
  it("ends on a round number at or above the maximum", () => {
    expect(axisTicks(7)).toEqual([0, 2, 4, 6, 8]);
    expect(axisTicks(100)).toEqual([0, 50, 100]);
    expect(axisTicks(0)).toEqual([0, 1]);
  });

  it("never has more than five grid lines", () => {
    for (const max of [1, 3, 9, 11, 47, 99, 101, 12345, 0.4]) {
      const ticks = axisTicks(max);
      expect(ticks.length).toBeLessThanOrEqual(6);
      expect(ticks[ticks.length - 1]).toBeGreaterThanOrEqual(max);
    }
  });
});

describe("monthDays", () => {
  it("covers the month in whole weeks that start on Monday", () => {
    const days = monthDays(2026, 2);
    expect(days.length % 7).toBe(0);
    expect(days[0].getDay()).toBe(1);
    expect(
      days.some((day) => day.getMonth() === 2 && day.getDate() === 1)
    ).toBe(true);
    expect(
      days.some((day) => day.getMonth() === 2 && day.getDate() === 31)
    ).toBe(true);
  });
});
