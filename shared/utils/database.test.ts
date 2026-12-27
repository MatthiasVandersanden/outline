import { ChartAggregate, ChartType, DatabaseViewType } from "../types";
import { DatabaseScope, sanitizeDatabaseAttrs } from "./database";

const sourceId = "0f8fad5b-d9cb-469f-a165-70867728950e";

describe("sanitizeDatabaseAttrs", () => {
  it("keeps the options of the new layouts", () => {
    const { views } = sanitizeDatabaseAttrs({
      views: [
        {
          id: "v1",
          name: "Board",
          type: "board",
          groupBy: "status",
          subGroupBy: "owner",
          showSubItems: true,
          templateId: sourceId,
        },
        {
          id: "v2",
          name: "Chart",
          type: "chart",
          chart: { type: "donut", aggregate: "sum", valueProperty: "points" },
        },
        { id: "v3", name: "Map", type: "map", locationProperty: "place" },
        { id: "v4", name: "Calendar", type: "calendar", dateProperty: "due" },
      ],
    });

    expect(views[0]).toMatchObject({
      type: DatabaseViewType.Board,
      groupBy: "status",
      subGroupBy: "owner",
      showSubItems: true,
      templateId: sourceId,
    });
    expect(views[1].chart).toEqual({
      type: ChartType.Donut,
      aggregate: ChartAggregate.Sum,
      valueProperty: "points",
    });
    expect(views[2].locationProperty).toBe("place");
    expect(views[3].dateProperty).toBe("due");
  });

  it("drops options that are not valid", () => {
    const { views } = sanitizeDatabaseAttrs({
      views: [
        {
          id: "v1",
          name: "Chart",
          type: "chart",
          groupBy: "<script>",
          dateProperty: 5,
          showSubItems: "yes",
          templateId: "not-a-uuid",
          chart: { type: "pie", aggregate: "median", valueProperty: "a b" },
        },
      ],
    });

    expect(views[0]).not.toHaveProperty("groupBy");
    expect(views[0]).not.toHaveProperty("dateProperty");
    expect(views[0]).not.toHaveProperty("showSubItems");
    expect(views[0]).not.toHaveProperty("templateId");
    expect(views[0].chart).toEqual({
      type: ChartType.Bar,
      aggregate: ChartAggregate.Count,
    });
  });

  it("keeps the options of a timeline and drops a scale that does not exist", () => {
    const { views } = sanitizeDatabaseAttrs({
      views: [
        {
          id: "v1",
          name: "Plan",
          type: "timeline",
          endDateProperty: "end",
          colorBy: "status",
          dependencyProperty: "blocked",
          scale: "week",
        },
        { id: "v2", name: "Other", type: "timeline", scale: "year" },
      ],
    });

    expect(views[0]).toMatchObject({
      endDateProperty: "end",
      colorBy: "status",
      dependencyProperty: "blocked",
      scale: "week",
    });
    expect(views[1]).not.toHaveProperty("scale");
  });

  it("keeps a linked view only with a valid source", () => {
    expect(
      sanitizeDatabaseAttrs({ scope: "document", sourceId })
    ).toMatchObject({ scope: DatabaseScope.Document, sourceId });
    expect(
      sanitizeDatabaseAttrs({ scope: "document", sourceId: "x" }).scope
    ).toBe(DatabaseScope.Children);
    expect(
      sanitizeDatabaseAttrs({ scope: "collection", sourceId })
    ).not.toHaveProperty("sourceId");
  });
});
