import type { DatabaseRow, PropertyDefinition, PropertyValues } from "../types";
import { FilterOperator, PropertyType, RollupAggregate } from "../types";
import {
  applyView,
  computeRollup,
  matchesFilter,
  normalizePropertyValue,
} from "./properties";

const status: PropertyDefinition = {
  id: "status",
  name: "Status",
  type: PropertyType.Select,
  options: [
    { id: "todo", name: "To do", color: "#FF5C80" },
    { id: "done", name: "Done", color: "#00D084" },
  ],
};
const score: PropertyDefinition = {
  id: "score",
  name: "Score",
  type: PropertyType.Number,
};
const userId = "1b671a64-40d5-491e-99b0-da01ff1f3341";

describe("normalizePropertyValue", () => {
  it("accepts values of the right type", () => {
    expect(normalizePropertyValue(score, 4.5)).toEqual({
      ok: true,
      value: 4.5,
    });
    expect(normalizePropertyValue(status, "done")).toEqual({
      ok: true,
      value: "done",
    });
    expect(
      normalizePropertyValue(
        { id: "d", name: "Due", type: PropertyType.Date },
        "2026-02-28"
      )
    ).toEqual({ ok: true, value: "2026-02-28" });
    expect(
      normalizePropertyValue(
        { id: "u", name: "Owner", type: PropertyType.User },
        userId
      )
    ).toEqual({ ok: true, value: userId });
    expect(
      normalizePropertyValue(
        { id: "r", name: "Related", type: PropertyType.Relation },
        [userId, userId]
      )
    ).toEqual({ ok: true, value: [userId] });
  });

  it("clears with empty values", () => {
    expect(normalizePropertyValue(score, null)).toEqual({
      ok: true,
      value: null,
    });
    expect(
      normalizePropertyValue(
        { id: "t", name: "Note", type: PropertyType.Text },
        "   "
      )
    ).toEqual({ ok: true, value: null });
  });

  it("rejects values of the wrong type", () => {
    expect(normalizePropertyValue(score, "4").ok).toBe(false);
    expect(normalizePropertyValue(status, "unknown").ok).toBe(false);
    expect(
      normalizePropertyValue(
        { id: "d", name: "Due", type: PropertyType.Date },
        "2026-02-31"
      ).ok
    ).toBe(false);
    expect(
      normalizePropertyValue(
        { id: "l", name: "Link", type: PropertyType.Url },
        "javascript:alert(1)"
      ).ok
    ).toBe(false);
    expect(
      normalizePropertyValue(
        { id: "x", name: "Total", type: PropertyType.Rollup },
        1
      ).ok
    ).toBe(false);
  });
});

describe("matchesFilter", () => {
  it("compares text without case", () => {
    expect(
      matchesFilter("Hello World", {
        propertyId: "t",
        operator: FilterOperator.Contains,
        value: "world",
      })
    ).toBe(true);
  });

  it("compares numbers and dates", () => {
    const gt = { propertyId: "score", operator: FilterOperator.GreaterThan };
    expect(matchesFilter(5, { ...gt, value: "3" })).toBe(true);
    expect(matchesFilter(2, { ...gt, value: "3" })).toBe(false);
    expect(
      matchesFilter("2026-01-10", {
        propertyId: "d",
        operator: FilterOperator.Before,
        value: "2026-02-01",
      })
    ).toBe(true);
  });

  it("checks lists, emptiness and checkboxes", () => {
    expect(
      matchesFilter(["a", "b"], {
        propertyId: "m",
        operator: FilterOperator.Contains,
        value: "b",
      })
    ).toBe(true);
    expect(
      matchesFilter([], { propertyId: "m", operator: FilterOperator.IsEmpty })
    ).toBe(true);
    expect(
      matchesFilter(undefined, {
        propertyId: "c",
        operator: FilterOperator.Unchecked,
      })
    ).toBe(true);
  });

  it("passes every row while the value is missing", () => {
    expect(
      matchesFilter("x", { propertyId: "t", operator: FilterOperator.Is })
    ).toBe(true);
  });
});

describe("applyView", () => {
  const rows: DatabaseRow[] = [
    {
      id: "1",
      title: "Beta",
      updatedAt: "2026-01-02",
      createdAt: "2026-01-02",
      properties: { status: "done", score: 2 },
    },
    {
      id: "2",
      title: "alpha",
      updatedAt: "2026-01-03",
      createdAt: "2026-01-03",
      properties: { status: "todo", score: 10 },
    },
    {
      id: "3",
      title: "Gamma",
      updatedAt: "2026-01-01",
      createdAt: "2026-01-01",
      properties: {},
    },
  ];
  const definitions = [status, score];

  it("filters rows that match every condition", () => {
    const result = applyView(rows, definitions, {
      filters: [
        { propertyId: "status", operator: FilterOperator.IsNotEmpty },
        {
          propertyId: "score",
          operator: FilterOperator.GreaterThan,
          value: "5",
        },
      ],
      sorts: [],
    });
    expect(result.map((row) => row.id)).toEqual(["2"]);
  });

  it("sorts by option order, with empty values last in both directions", () => {
    const asc = applyView(rows, definitions, {
      filters: [],
      sorts: [{ propertyId: "status", direction: "asc" }],
    });
    expect(asc.map((row) => row.id)).toEqual(["2", "1", "3"]);

    const desc = applyView(rows, definitions, {
      filters: [],
      sorts: [{ propertyId: "status", direction: "desc" }],
    });
    expect(desc.map((row) => row.id)).toEqual(["1", "2", "3"]);
  });

  it("sorts titles without case and ignores removed properties", () => {
    const result = applyView(rows, definitions, {
      filters: [{ propertyId: "gone", operator: FilterOperator.IsNotEmpty }],
      sorts: [{ propertyId: "title", direction: "asc" }],
    });
    expect(result.map((row) => row.title)).toEqual(["alpha", "Beta", "Gamma"]);
  });
});

describe("computeRollup", () => {
  const related: PropertyValues[] = [{ score: 2 }, { score: 4 }, {}];

  it("combines the values of the related documents", () => {
    const config = { relationId: "r", propertyId: "score" };
    expect(
      computeRollup({ ...config, aggregate: RollupAggregate.Count }, related)
    ).toBe(3);
    expect(
      computeRollup(
        { ...config, aggregate: RollupAggregate.CountValues },
        related
      )
    ).toBe(2);
    expect(
      computeRollup({ ...config, aggregate: RollupAggregate.Sum }, related)
    ).toBe(6);
    expect(
      computeRollup({ ...config, aggregate: RollupAggregate.Average }, related)
    ).toBe(3);
    expect(
      computeRollup({ ...config, aggregate: RollupAggregate.Max }, related)
    ).toBe(4);
    expect(
      computeRollup({ ...config, aggregate: RollupAggregate.List }, related)
    ).toBe("2, 4");
    expect(
      computeRollup({ ...config, aggregate: RollupAggregate.Min }, [])
    ).toBeNull();
  });
});
