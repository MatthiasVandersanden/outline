import { evaluatePropertyFormula } from "./propertyFormula";

const values: Record<string, string | number | boolean | null> = {
  Price: 12.5,
  Quantity: 4,
  Name: "Widget",
  Done: true,
  Empty: null,
  Due: "2026-03-10",
};

const run = (formula: string) =>
  evaluatePropertyFormula(formula, (name) =>
    Object.prototype.hasOwnProperty.call(values, name)
      ? values[name]
      : undefined
  );

const value = (formula: string) => {
  const result = run(formula);
  return result.ok ? result.value : `error: ${result.message}`;
};

describe("evaluatePropertyFormula", () => {
  it("calculates with numbers and precedence", () => {
    expect(value("1 + 2 * 3")).toBe(7);
    expect(value("(1 + 2) * 3")).toBe(9);
    expect(value("2 ^ 3 ^ 2")).toBe(512);
    expect(value("-2 ^ 2")).toBe(-4);
    expect(value("2 ^ -1")).toBe(0.5);
    expect(value("10 % 4")).toBe(2);
  });

  it("reads properties by name", () => {
    expect(value('prop("Price") * prop("Quantity")')).toBe(50);
    expect(value("prop('Name')")).toBe("Widget");
  });

  it("joins text with plus and concat", () => {
    expect(value('prop("Name") + " x" + prop("Quantity")')).toBe("Widget x4");
    expect(value('concat("a", 1, true)')).toBe("a1true");
  });

  it("compares and combines conditions", () => {
    expect(value('prop("Price") > 10 && prop("Done")')).toBe(true);
    expect(value('prop("Name") == "widget"')).toBe(false);
    expect(value("1 == 1 || 1 / 0")).toBe(true);
    expect(value("!true")).toBe(false);
  });

  it("only calculates the chosen branch of if", () => {
    expect(value('if(prop("Quantity") == 0, 0, 100 / prop("Quantity"))')).toBe(
      25
    );
    expect(value("if(true, 1, 1 / 0)")).toBe(1);
  });

  it("supports the documented functions", () => {
    expect(value("round(3.14159, 2)")).toBe(3.14);
    expect(value("max(1, 5, 3) - min(1, 5, 3)")).toBe(4);
    expect(value('length(prop("Name"))')).toBe(6);
    expect(value('upper(prop("Name"))')).toBe("WIDGET");
    expect(value('contains(prop("Name"), "DG")')).toBe(true);
    expect(value('empty(prop("Empty"))')).toBe(true);
    expect(value('days("2026-03-01", prop("Due"))')).toBe(9);
  });

  it("treats an empty property as zero in arithmetic", () => {
    expect(value('prop("Empty") + 1')).toBe(1);
  });

  it("returns nothing for an empty formula", () => {
    expect(value("  ")).toBe(null);
  });

  it("reports the kind of failure", () => {
    expect(run("1 +")).toMatchObject({ ok: false, kind: "syntax" });
    expect(run("1 2")).toMatchObject({ ok: false, kind: "syntax" });
    expect(run("nope(1)")).toMatchObject({ ok: false, kind: "syntax" });
    expect(run('prop("Missing")')).toMatchObject({
      ok: false,
      kind: "reference",
    });
    expect(run("1 / 0")).toMatchObject({ ok: false, kind: "value" });
    expect(run('prop("Name") * 2')).toMatchObject({ ok: false, kind: "value" });
  });

  it("never runs the formula as code", () => {
    expect(run("constructor")).toMatchObject({ ok: false });
    expect(run("constructor(1)")).toMatchObject({ ok: false });
    expect(run("__proto__(1)")).toMatchObject({ ok: false });
    expect(run("toString()")).toMatchObject({ ok: false });
  });

  it("limits the length and the nesting of a formula", () => {
    expect(run("1+".repeat(300) + "1")).toMatchObject({ ok: false });
    expect(run("(".repeat(60) + "1" + ")".repeat(60))).toMatchObject({
      ok: false,
    });
    expect(value("-".repeat(20) + "1")).toBe(1);
    expect(run("-".repeat(80) + "1")).toMatchObject({ ok: false });
  });
});
