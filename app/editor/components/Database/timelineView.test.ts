import type { DatabaseRow, DatabaseView } from "@shared/types";
import { DatabaseViewType } from "@shared/types";
import {
  barHeight,
  barPoint,
  barTop,
  draggedSpan,
  edgeScrollSpeed,
  groupHeight,
  migrateTimelineView,
  oneColor,
  rowHeight,
  timelineGroupPatch,
  timelineGrouping,
  timelineLines,
} from "./timelineView";

const view = (patch: Partial<DatabaseView>): DatabaseView => ({
  id: "v1",
  name: "Timeline",
  type: DatabaseViewType.Timeline,
  filters: [],
  sorts: [],
  hidden: [],
  ...patch,
});

const row = (id: string): DatabaseRow => ({
  id,
  title: id,
  updatedAt: "",
  createdAt: "",
  properties: {},
});

describe("timelineGrouping", () => {
  it("reads a view from before grouping as colored and not grouped", () => {
    expect(timelineGrouping({ groupBy: "status" })).toEqual({
      groupBy: undefined,
      colorBy: "status",
    });
  });

  it("groups and colors a view that names both", () => {
    expect(timelineGrouping({ groupBy: "team", colorBy: "status" })).toEqual({
      groupBy: "team",
      colorBy: "status",
    });
  });

  it("groups a view with one color without coloring it", () => {
    expect(timelineGrouping({ groupBy: "team", colorBy: oneColor })).toEqual({
      groupBy: "team",
      colorBy: undefined,
    });
  });

  it("does nothing for a view without either", () => {
    expect(timelineGrouping({})).toEqual({
      groupBy: undefined,
      colorBy: undefined,
    });
  });
});

describe("migrateTimelineView", () => {
  it("moves the property of an old view from the groups to the color", () => {
    const migrated = migrateTimelineView(view({ groupBy: "status" }));

    expect(migrated.colorBy).toBe("status");
    expect("groupBy" in migrated).toBe(false);
    expect(timelineGrouping(migrated)).toEqual(
      timelineGrouping({ groupBy: "status" })
    );
  });

  it("keeps a view that has a color as it is", () => {
    const grouped = view({ groupBy: "team", colorBy: oneColor });

    expect(migrateTimelineView(grouped)).toBe(grouped);
  });

  it("keeps views of other types as they are", () => {
    const board = view({ type: DatabaseViewType.Board, groupBy: "status" });

    expect(migrateTimelineView(board)).toBe(board);
  });

  it("gives the same view when it is migrated twice", () => {
    const once = migrateTimelineView(view({ groupBy: "status" }));

    expect(migrateTimelineView(once)).toBe(once);
  });
});

describe("timelineGroupPatch", () => {
  it("stores a color with the grouping, so that the view stays grouped", () => {
    const patch = timelineGroupPatch({}, "team", false);

    expect(patch).toEqual({ groupBy: "team", colorBy: oneColor });
    expect(timelineGrouping(patch).groupBy).toBe("team");
    expect(migrateTimelineView(view(patch)).groupBy).toBe("team");
  });

  it("colors by the property that is grouped by if it can", () => {
    expect(timelineGroupPatch({}, "status", true)).toEqual({
      groupBy: "status",
      colorBy: "status",
    });
  });

  it("keeps the color that the view has", () => {
    expect(timelineGroupPatch({ colorBy: "status" }, "team", true)).toEqual({
      groupBy: "team",
      colorBy: "status",
    });
  });

  it("stops grouping without changing the color", () => {
    expect(timelineGroupPatch({ colorBy: "status" }, undefined, false)).toEqual(
      { groupBy: undefined, colorBy: "status" }
    );
  });
});

describe("draggedSpan", () => {
  const span = { start: 10, end: 12 };

  it("moves the whole bar", () => {
    expect(
      draggedSpan(span, { rowId: "a", mode: "move", days: 3 }, "a")
    ).toEqual({ start: 13, end: 15 });
  });

  it("moves the end, not before the start", () => {
    expect(
      draggedSpan(span, { rowId: "a", mode: "end", days: 2 }, "a")
    ).toEqual({ start: 10, end: 14 });
    expect(
      draggedSpan(span, { rowId: "a", mode: "end", days: -9 }, "a")
    ).toEqual({ start: 10, end: 10 });
  });

  it("keeps the span of a row that is not dragged", () => {
    expect(draggedSpan(span, null, "a")).toBe(span);
    expect(draggedSpan(span, { rowId: "b", mode: "move", days: 3 }, "a")).toBe(
      span
    );
    expect(draggedSpan(span, { rowId: "a", mode: "move", days: 0 }, "a")).toBe(
      span
    );
  });
});

describe("timelineLines", () => {
  const spans = new Map([
    ["a", { start: 1, end: 2 }],
    ["b", { start: 3, end: 3 }],
    ["c", { start: 5, end: 8 }],
  ]);
  const groups = [
    { key: "x", rows: [row("a"), row("b")] },
    { key: "y", rows: [row("b"), row("c"), row("undated")] },
  ];

  it("puts the rows under each other without headings", () => {
    const result = timelineLines(
      [{ key: "", rows: [row("a"), row("b")] }],
      spans,
      false,
      []
    );

    expect(result.lines.map((line) => line.kind)).toEqual(["row", "row"]);
    expect(result.tops.get("b")).toBe(rowHeight);
    expect(result.height).toBe(rowHeight * 2);
  });

  it("puts every group under a heading and skips rows without a date", () => {
    const result = timelineLines(groups, spans, true, []);

    expect(result.lines.map((line) => line.key)).toEqual([
      "x",
      "x/a",
      "x/b",
      "y",
      "y/b",
      "y/c",
    ]);
    expect(result.height).toBe(groupHeight * 2 + rowHeight * 4);
  });

  it("places a row that is in two groups at the first one", () => {
    const result = timelineLines(groups, spans, true, []);

    expect(result.tops.get("b")).toBe(groupHeight + rowHeight);
    expect(result.tops.get("c")).toBe(groupHeight * 2 + rowHeight * 3);
  });

  it("leaves out the rows of a collapsed group, but keeps its heading", () => {
    const result = timelineLines(groups, spans, true, ["x"]);

    expect(result.lines.map((line) => line.key)).toEqual([
      "x",
      "y",
      "y/b",
      "y/c",
    ]);
    expect(result.lines[0]).toMatchObject({ collapsed: true, count: 2 });
    expect(result.tops.has("a")).toBe(false);
    expect(result.tops.get("b")).toBe(groupHeight * 2);
  });
});

describe("barPoint", () => {
  it("is past the last day at the end and at the first day at the start", () => {
    const span = { start: 12, end: 14 };
    const y = 100 + barTop + barHeight / 2;

    expect(barPoint(span, 100, "end", 10, 20)).toEqual({ x: 98, y });
    expect(barPoint(span, 100, "start", 10, 20)).toEqual({ x: 42, y });
  });
});

describe("edgeScrollSpeed", () => {
  it("does not scroll away from the edges", () => {
    expect(edgeScrollSpeed(300, 100, 600)).toBe(0);
  });

  it("scrolls faster the closer the pointer is to an edge", () => {
    const near = edgeScrollSpeed(590, 100, 600);
    const nearer = edgeScrollSpeed(599, 100, 600);

    expect(near).toBeGreaterThan(0);
    expect(nearer).toBeGreaterThan(near);
    expect(edgeScrollSpeed(105, 100, 600)).toBeLessThan(0);
  });

  it("is limited past the edge", () => {
    expect(edgeScrollSpeed(5000, 100, 600)).toBe(14);
    expect(edgeScrollSpeed(-5000, 100, 600)).toBe(-14);
  });

  it("does not scroll a chart that is too narrow", () => {
    expect(edgeScrollSpeed(10, 0, 60)).toBe(0);
  });
});
