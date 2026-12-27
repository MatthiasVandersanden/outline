import { DatabaseViewType } from "@shared/types";
import {
  defaultHiddenProperties,
  isLimitedView,
  limitRows,
} from "./viewDefaults";

describe("limitRows", () => {
  it("returns the same list when it fits", () => {
    const rows = [1, 2, 3];
    const result = limitRows(rows, 10);
    expect(result.rows).toBe(rows);
    expect(result.hiddenCount).toBe(0);
  });

  it("cuts the list and counts the rest", () => {
    const result = limitRows([1, 2, 3, 4, 5], 2);
    expect(result.rows).toEqual([1, 2]);
    expect(result.hiddenCount).toBe(3);
  });

  it("treats a negative or fractional limit safely", () => {
    expect(limitRows([1, 2], -1)).toEqual({ rows: [], hiddenCount: 2 });
    expect(limitRows([1, 2, 3], 1.9).rows).toEqual([1]);
  });
});

describe("isLimitedView", () => {
  it("limits the layouts that list rows", () => {
    expect(isLimitedView(DatabaseViewType.Table)).toBe(true);
    expect(isLimitedView(DatabaseViewType.List)).toBe(true);
    expect(isLimitedView(DatabaseViewType.Gallery)).toBe(true);
    expect(isLimitedView(DatabaseViewType.Feed)).toBe(true);
  });

  it("does not limit the layouts that need every row", () => {
    expect(isLimitedView(DatabaseViewType.Board)).toBe(false);
    expect(isLimitedView(DatabaseViewType.Calendar)).toBe(false);
    expect(isLimitedView(DatabaseViewType.Timeline)).toBe(false);
    expect(isLimitedView(DatabaseViewType.Chart)).toBe(false);
    expect(isLimitedView(DatabaseViewType.Map)).toBe(false);
  });
});

describe("defaultHiddenProperties", () => {
  it("hides nothing when there are few properties", () => {
    expect(defaultHiddenProperties(["a", "b"])).toEqual([]);
  });

  it("hides all but the first four", () => {
    expect(defaultHiddenProperties(["a", "b", "c", "d", "e", "f"])).toEqual([
      "e",
      "f",
    ]);
  });

  it("accepts another number of visible properties", () => {
    expect(defaultHiddenProperties(["a", "b", "c"], 1)).toEqual(["b", "c"]);
    expect(defaultHiddenProperties(["a"], -2)).toEqual(["a"]);
  });
});
