import { isInside, orderOf, rowsWithPreview } from "./board";

describe("rowsWithPreview", () => {
  const all = ["a", "b", "c", "d", "e"];
  const order = orderOf(all);

  it("puts the dragged row where the order of the view puts it", () => {
    expect(rowsWithPreview(["a", "d"], order, "c")).toEqual(["a", "c", "d"]);
    expect(rowsWithPreview(["b", "d"], order, "a")).toEqual(["a", "b", "d"]);
  });

  it("puts the dragged row last when no row follows it", () => {
    expect(rowsWithPreview(["a", "b"], order, "e")).toEqual(["a", "b", "e"]);
    expect(rowsWithPreview([], order, "c")).toEqual(["c"]);
  });

  it("puts a row that the view does not have last", () => {
    expect(rowsWithPreview(["a", "b"], order, "x")).toEqual(["a", "b", "x"]);
  });

  it("does not change the rows of the column", () => {
    const column = ["a", "d"];
    rowsWithPreview(column, order, "c");

    expect(column).toEqual(["a", "d"]);
  });
});

describe("isInside", () => {
  const box = { left: 10, right: 110, top: 20, bottom: 220 };

  it("is true for a point in the box", () => {
    expect(isInside(box, 50, 100)).toBe(true);
  });

  it("is false for a point on the edge or outside of the box", () => {
    expect(isInside(box, 10, 100)).toBe(false);
    expect(isInside(box, 50, 220)).toBe(false);
    expect(isInside(box, 0, 0)).toBe(false);
  });
});
