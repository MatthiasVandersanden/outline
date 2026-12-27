import type { DatabaseRow, PropertyDefinition } from "../types";
import { ChartAggregate, PropertyType } from "../types";
import {
  chartPoints,
  emptyGroupKey,
  groupKeys,
  groupRows,
  valueAfterMove,
  valueForGroup,
} from "./grouping";

const status: PropertyDefinition = {
  id: "status",
  name: "Status",
  type: PropertyType.Select,
  options: [
    { id: "todo", name: "To do", color: "#111111" },
    { id: "doing", name: "Doing", color: "#222222" },
    { id: "done", name: "Done", color: "#333333" },
  ],
};
const labels: PropertyDefinition = {
  id: "labels",
  name: "Labels",
  type: PropertyType.MultiSelect,
  options: [
    { id: "a", name: "A", color: "#111111" },
    { id: "b", name: "B", color: "#222222" },
  ],
};
const due: PropertyDefinition = {
  id: "due",
  name: "Due",
  type: PropertyType.Date,
};
const flag: PropertyDefinition = {
  id: "flag",
  name: "Flag",
  type: PropertyType.Checkbox,
};
const formula: PropertyDefinition = {
  id: "calc",
  name: "Calc",
  type: PropertyType.Formula,
};

const row = (
  id: string,
  properties: DatabaseRow["properties"]
): DatabaseRow => ({
  id,
  title: id,
  updatedAt: "2026-01-01",
  createdAt: "2026-01-01",
  properties,
});

const rows = [
  row("1", {
    status: "done",
    labels: ["a", "b"],
    due: "2026-03-10",
    points: 3,
  }),
  row("2", { status: "todo", labels: ["b"], due: "2026-03-28", points: 5 }),
  row("3", { status: "done", due: "2026-04-02", flag: true }),
  row("4", {}),
];

describe("groupKeys", () => {
  it("groups dates by month and checkboxes by state", () => {
    expect(groupKeys(due, "2026-03-10")).toEqual(["2026-03"]);
    expect(groupKeys(flag, undefined)).toEqual(["false"]);
    expect(groupKeys(flag, true)).toEqual(["true"]);
  });

  it("puts a value with several items in each of their groups", () => {
    expect(groupKeys(labels, ["a", "b"])).toEqual(["a", "b"]);
    expect(groupKeys(labels, [])).toEqual([emptyGroupKey]);
  });
});

describe("groupRows", () => {
  it("follows the order of the options and puts no value last", () => {
    const groups = groupRows(rows, status);
    expect(groups.map((group) => group.key)).toEqual(["todo", "done", ""]);
    expect(groups[1].rows.map((item) => item.id)).toEqual(["1", "3"]);
  });

  it("includes the options that have no rows when asked", () => {
    expect(groupRows(rows, status, true).map((group) => group.key)).toEqual([
      "todo",
      "doing",
      "done",
      "",
    ]);
  });

  it("sorts other groups naturally", () => {
    expect(groupRows(rows, due).map((group) => group.key)).toEqual([
      "2026-03",
      "2026-04",
      "",
    ]);
  });
});

describe("valueForGroup", () => {
  it("gives the value that puts a row in the group", () => {
    expect(valueForGroup(status, "done")).toBe("done");
    expect(valueForGroup(status, emptyGroupKey)).toBe(null);
    expect(valueForGroup(labels, "a")).toEqual(["a"]);
    expect(valueForGroup(flag, "true")).toBe(true);
  });

  it("gives nothing for properties that cannot be set", () => {
    expect(valueForGroup(formula, "x")).toBeUndefined();
    expect(valueForGroup(due, "2026-03")).toBeUndefined();
  });
});

describe("valueAfterMove", () => {
  it("replaces the value of a single-value property", () => {
    expect(valueAfterMove(status, "todo", "todo", "done")).toBe("done");
  });

  it("keeps the other items of a list", () => {
    expect(valueAfterMove(labels, ["a", "b"], "a", "b")).toEqual(["b"]);
    expect(valueAfterMove(labels, ["a"], "a", emptyGroupKey)).toBe(null);
    expect(valueAfterMove(labels, undefined, emptyGroupKey, "a")).toEqual([
      "a",
    ]);
  });
});

describe("chartPoints", () => {
  const groups = groupRows(rows, status);

  it("counts the rows of each group", () => {
    expect(chartPoints(groups, { aggregate: ChartAggregate.Count })).toEqual([
      { key: "todo", value: 1 },
      { key: "done", value: 2 },
      { key: "", value: 1 },
    ]);
  });

  it("sums and averages a number property", () => {
    const sum = { aggregate: ChartAggregate.Sum, valueProperty: "points" };
    const average = {
      aggregate: ChartAggregate.Average,
      valueProperty: "points",
    };
    expect(chartPoints(groups, sum).map((point) => point.value)).toEqual([
      5, 3, 0,
    ]);
    expect(chartPoints(groups, average).map((point) => point.value)).toEqual([
      5, 3, 0,
    ]);
  });
});
