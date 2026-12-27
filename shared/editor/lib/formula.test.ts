import {
  FormulaError,
  columnIndex,
  columnName,
  evaluateFormula,
  evaluateGrid,
  formatFormulaResult,
  isCellDate,
  isCheckedText,
  isFormula,
  parseCellNumber,
} from "./formula";

const none = () => undefined;

describe("parseCellNumber", () => {
  it("reads plain, signed and decimal numbers", () => {
    expect(parseCellNumber("42")).toBe(42);
    expect(parseCellNumber("-3.5")).toBe(-3.5);
    expect(parseCellNumber(" 1e3 ")).toBe(1000);
  });

  it("reads thousands separators, a decimal comma, currency and percent", () => {
    expect(parseCellNumber("1,234,567.5")).toBe(1234567.5);
    expect(parseCellNumber("12,5")).toBe(12.5);
    expect(parseCellNumber("€ 1 200")).toBe(1200);
    expect(parseCellNumber("15%")).toBe(0.15);
  });

  it("returns null for text that is not a number", () => {
    expect(parseCellNumber("")).toBeNull();
    expect(parseCellNumber("abc")).toBeNull();
    expect(parseCellNumber("12 apples")).toBeNull();
    expect(parseCellNumber("0x10")).toBeNull();
  });
});

describe("column names", () => {
  it("converts between names and indexes", () => {
    expect(columnIndex("A")).toBe(0);
    expect(columnIndex("Z")).toBe(25);
    expect(columnIndex("AA")).toBe(26);
    expect(columnName(0)).toBe("A");
    expect(columnName(27)).toBe("AB");
  });
});

describe("cell text checks", () => {
  it("detects formulas, checked cells and dates", () => {
    expect(isFormula("=1+1")).toBe(true);
    expect(isFormula("=")).toBe(false);
    expect(isFormula("1+1")).toBe(false);
    expect(isCheckedText(" TRUE ")).toBe(true);
    expect(isCheckedText("no")).toBe(false);
    expect(isCellDate("2026-03-01")).toBe(true);
    expect(isCellDate("soon")).toBe(false);
  });
});

describe("evaluateFormula", () => {
  it("follows operator precedence", () => {
    expect(evaluateFormula("=1+2*3", none)).toBe(7);
    expect(evaluateFormula("=(1+2)*3", none)).toBe(9);
    expect(evaluateFormula("=-2^2", none)).toBe(-4);
    expect(evaluateFormula("=2^3^2", none)).toBe(512);
    expect(evaluateFormula("=10-4-3", none)).toBe(3);
    expect(evaluateFormula("=50%*8", none)).toBe(4);
  });

  it("reports errors", () => {
    expect(evaluateFormula("=1/0", none)).toBe(FormulaError.DivideByZero);
    expect(evaluateFormula("=1+", none)).toBe(FormulaError.Syntax);
    expect(evaluateFormula("=(1", none)).toBe(FormulaError.Syntax);
    expect(evaluateFormula("=1 2", none)).toBe(FormulaError.Syntax);
    expect(evaluateFormula("=NOPE(1)", none)).toBe(FormulaError.Name);
    expect(evaluateFormula("=Z99", none)).toBe(FormulaError.Reference);
    expect(evaluateFormula(`=${"1+".repeat(400)}1`, none)).toBe(
      FormulaError.Syntax
    );
  });

  it("does not run code", () => {
    expect(evaluateFormula("=constructor(1)", none)).toBe(FormulaError.Name);
    expect(evaluateFormula("=alert`1`", none)).toBe(FormulaError.Syntax);
  });
});

describe("evaluateGrid", () => {
  const grid = [
    ["Item", "Price", "Qty", "Total"],
    ["Pen", "1.50", "4", "=B2*C2"],
    ["Book", "12", "n/a", "=B3*C3"],
    ["", "=SUM(B2:B3)", "=COUNT(C2:C3)", "=SUM(D2:D3)"],
    ["=AVERAGE(B2:B3)", "=MAX(B2:B3, 20)", "=ROUND(B2/3; 2)", "=min(B2:C3)"],
  ];

  it("calculates references, ranges and functions", () => {
    const results = evaluateGrid(grid);
    expect(results.get("1:3")).toBe(6);
    expect(results.get("2:3")).toBe(0);
    expect(results.get("3:1")).toBe(13.5);
    expect(results.get("3:2")).toBe(1);
    expect(results.get("3:3")).toBe(6);
    expect(results.get("4:0")).toBe(6.75);
    expect(results.get("4:1")).toBe(20);
    expect(results.get("4:2")).toBe(0.5);
    expect(results.get("4:3")).toBe(1.5);
  });

  it("detects cycles and passes errors on", () => {
    const results = evaluateGrid([["=B1", "=A1", "=A1+1", "=1/0", "=D1+1"]]);
    expect(results.get("0:0")).toBe(FormulaError.Cycle);
    expect(results.get("0:2")).toBe(FormulaError.Cycle);
    expect(results.get("0:4")).toBe(FormulaError.DivideByZero);
  });

  it("fails an average of no numbers and a range outside the table", () => {
    const results = evaluateGrid([["a", "=AVERAGE(A1:A1)", "=SUM(A1:A9)"]]);
    expect(results.get("0:1")).toBe(FormulaError.DivideByZero);
    expect(results.get("0:2")).toBe(FormulaError.Reference);
  });
});

describe("formatFormulaResult", () => {
  it("removes floating point noise and shows errors as they are", () => {
    expect(formatFormulaResult(0.1 + 0.2)).toBe("0.3");
    expect(formatFormulaResult(FormulaError.Cycle)).toBe("#CYCLE!");
  });
});
