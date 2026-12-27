/** The types that a table column can have. */
export enum ColumnFormat {
  Number = "number",
  Date = "date",
  Checkbox = "checkbox",
}

/** The errors that a formula can result in, as shown in the cell. */
export enum FormulaError {
  /** The formula cannot be read. */
  Syntax = "#ERROR!",
  /** The formula refers to a cell outside the table. */
  Reference = "#REF!",
  /** The formula divides by zero. */
  DivideByZero = "#DIV/0!",
  /** The formula depends on its own result. */
  Cycle = "#CYCLE!",
  /** The formula uses a function that does not exist. */
  Name = "#NAME?",
}

/** The result of a formula: a number, or the error that stopped it. */
export type FormulaResult = number | FormulaError;

/** The position of a cell in a table, both counted from zero. */
export interface CellRef {
  /** The index of the column. */
  col: number;
  /** The index of the row. */
  row: number;
}

/** The longest formula that is evaluated. */
const maxFormulaLength = 500;

/** The most cells that one formula may read. */
const maxCellsRead = 10000;

const checkedValues = new Set(["true", "x", "yes", "✓", "✔", "1"]);

type Token =
  | { type: "number"; value: number }
  | { type: "ref"; ref: CellRef }
  | { type: "name"; value: string }
  | { type: "op"; value: string };

class FormulaFailure extends Error {
  constructor(public code: FormulaError) {
    super(code);
  }
}

/**
 * Check if the text of a cell is a formula.
 *
 * @param text the text of the cell.
 * @returns true if the text starts with an equals sign and has more after it.
 */
export function isFormula(text: string): boolean {
  return text.length > 1 && text.startsWith("=");
}

/**
 * Check if a value is a format that a table column can have.
 *
 * @param value the value to check.
 * @returns true if the value is a column format, or empty for plain text.
 */
export function isValidColumnFormat(value: unknown): boolean {
  return (
    value === null ||
    value === undefined ||
    Object.values(ColumnFormat).some((format) => format === value)
  );
}

/**
 * Read a number as people write it in a table: with spaces, a currency
 * sign, a percent sign, thousands separators or a decimal comma.
 *
 * @param text the text of a cell.
 * @returns the number, or null if the text is not a number.
 */
export function parseCellNumber(text: string): number | null {
  let value = text.replace(/[\s$€£¥]/g, "");
  const isPercent = value.endsWith("%");
  if (isPercent) {
    value = value.slice(0, -1);
  }
  if (/^[+-]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(value)) {
    value = value.replace(/,/g, "");
  } else if (/^[+-]?\d+,\d+$/.test(value)) {
    value = value.replace(",", ".");
  }
  if (!/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(value)) {
    return null;
  }

  const number = Number(value);
  if (!Number.isFinite(number)) {
    return null;
  }
  return isPercent ? number / 100 : number;
}

/**
 * Check if the text of a cell in a checkbox column means checked.
 *
 * @param text the text of the cell.
 * @returns true if the cell is checked.
 */
export function isCheckedText(text: string): boolean {
  return checkedValues.has(text.trim().toLowerCase());
}

/**
 * Check if the text of a cell is a date.
 *
 * @param text the text of the cell.
 * @returns true if the text can be read as a date.
 */
export function isCellDate(text: string): boolean {
  const value = text.trim();
  return /\d/.test(value) && !Number.isNaN(Date.parse(value));
}

/**
 * Format the result of a formula for display in a cell.
 *
 * @param result the result of the formula.
 * @returns the text to show.
 */
export function formatFormulaResult(result: FormulaResult): string {
  if (typeof result !== "number") {
    return result;
  }
  return String(Math.round(result * 1e10) / 1e10);
}

/**
 * Convert the name of a column, such as `A` or `AB`, to its index.
 *
 * @param letters the letters of the column, in upper case.
 * @returns the index of the column, counted from zero.
 */
export function columnIndex(letters: string): number {
  let index = 0;
  for (const letter of letters) {
    index = index * 26 + (letter.charCodeAt(0) - 64);
  }
  return index - 1;
}

/**
 * Convert the index of a column to its name, such as `A` or `AB`.
 *
 * @param index the index of the column, counted from zero.
 * @returns the letters of the column.
 */
export function columnName(index: number): string {
  let name = "";
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) {
    name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  }
  return name;
}

function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  const pattern =
    /\s*(?:(\d+\.?\d*(?:e[+-]?\d+)?|\.\d+)|([A-Za-z]{1,3})(\d{1,5})(?![A-Za-z0-9_(])|([A-Za-z_][A-Za-z0-9_]*)|([-+*/^(),:;%]))/gy;
  let index = 0;

  while (index < source.length) {
    pattern.lastIndex = index;
    const match = pattern.exec(source);
    if (!match) {
      if (!source.slice(index).trim()) {
        break;
      }
      throw new FormulaFailure(FormulaError.Syntax);
    }
    index = pattern.lastIndex;

    if (match[1] !== undefined) {
      tokens.push({ type: "number", value: Number(match[1]) });
    } else if (match[2] !== undefined) {
      tokens.push({
        type: "ref",
        ref: {
          col: columnIndex(match[2].toUpperCase()),
          row: Number(match[3]) - 1,
        },
      });
    } else if (match[4] !== undefined) {
      tokens.push({ type: "name", value: match[4].toUpperCase() });
    } else {
      tokens.push({ type: "op", value: match[5] === ";" ? "," : match[5] });
    }
  }
  return tokens;
}

const functions: Record<string, (values: number[]) => number> = {
  SUM: (values) => values.reduce((total, value) => total + value, 0),
  AVERAGE: (values) => {
    if (!values.length) {
      throw new FormulaFailure(FormulaError.DivideByZero);
    }
    return values.reduce((total, value) => total + value, 0) / values.length;
  },
  MIN: (values) => (values.length ? Math.min(...values) : 0),
  MAX: (values) => (values.length ? Math.max(...values) : 0),
  COUNT: (values) => values.length,
  ABS: (values) => Math.abs(single(values)),
  ROUND: (values) => {
    if (values.length < 1 || values.length > 2) {
      throw new FormulaFailure(FormulaError.Syntax);
    }
    const factor = 10 ** Math.min(Math.max(Math.trunc(values[1] ?? 0), 0), 10);
    return Math.round(values[0] * factor) / factor;
  },
};
functions.AVG = functions.AVERAGE;

function single(values: number[]): number {
  if (values.length !== 1) {
    throw new FormulaFailure(FormulaError.Syntax);
  }
  return values[0];
}

/**
 * Calculate the result of a formula in a table cell.
 *
 * A formula starts with `=` and can use numbers, the operators `+ - * / ^`,
 * a percent sign, parentheses, references to cells such as `B2` (the first
 * row of the table is row 1, the first column is column A), ranges such as
 * `B2:B9` as the argument of a function, and the functions SUM, AVERAGE,
 * MIN, MAX, COUNT, ABS and ROUND. Cells that hold no number are skipped by
 * the functions, and count as zero when referred to directly.
 *
 * @param formula the text of the cell, including the equals sign.
 * @param read returns the number in a cell, null if the cell holds no
 * number, undefined if the cell is outside the table, or the error of the
 * formula in that cell.
 * @returns the result, or the error that stopped the calculation.
 */
export function evaluateFormula(
  formula: string,
  read: (ref: CellRef) => number | null | undefined | FormulaError
): FormulaResult {
  if (formula.length > maxFormulaLength) {
    return FormulaError.Syntax;
  }

  let tokens: Token[];
  let position = 0;
  let cellsRead = 0;

  const peek = () => tokens[position];
  const isOp = (value: string) => {
    const token = peek();
    return token?.type === "op" && token.value === value;
  };
  const expect = (value: string) => {
    if (!isOp(value)) {
      throw new FormulaFailure(FormulaError.Syntax);
    }
    position++;
  };

  const readCell = (ref: CellRef): number | null => {
    if (++cellsRead > maxCellsRead) {
      throw new FormulaFailure(FormulaError.Syntax);
    }
    const value = read(ref);
    if (value === undefined) {
      throw new FormulaFailure(FormulaError.Reference);
    }
    if (typeof value === "string") {
      throw new FormulaFailure(value);
    }
    return value;
  };

  // The values of one argument of a function: a range gives many.
  const argument = (): number[] => {
    const first = peek();
    const next = tokens[position + 1];
    if (first?.type === "ref" && next?.type === "op" && next.value === ":") {
      const last = tokens[position + 2];
      if (last?.type !== "ref") {
        throw new FormulaFailure(FormulaError.Syntax);
      }
      position += 3;

      const values: number[] = [];
      const fromCol = Math.min(first.ref.col, last.ref.col);
      const toCol = Math.max(first.ref.col, last.ref.col);
      const fromRow = Math.min(first.ref.row, last.ref.row);
      const toRow = Math.max(first.ref.row, last.ref.row);
      for (let row = fromRow; row <= toRow; row++) {
        for (let col = fromCol; col <= toCol; col++) {
          const value = readCell({ col, row });
          if (value !== null) {
            values.push(value);
          }
        }
      }
      return values;
    }

    if (first?.type === "ref" && (isOpAt(1, ",") || isOpAt(1, ")"))) {
      position++;
      const value = readCell(first.ref);
      return value === null ? [] : [value];
    }
    return [expression()];
  };

  const isOpAt = (offset: number, value: string) => {
    const token = tokens[position + offset];
    return token?.type === "op" && token.value === value;
  };

  const primary = (): number => {
    const token = peek();
    if (!token) {
      throw new FormulaFailure(FormulaError.Syntax);
    }
    position++;

    if (token.type === "number") {
      return token.value;
    }
    if (token.type === "ref") {
      return readCell(token.ref) ?? 0;
    }
    if (token.type === "name") {
      const fn = functions[token.value];
      if (!fn) {
        throw new FormulaFailure(FormulaError.Name);
      }
      expect("(");
      const values: number[] = [];
      if (!isOp(")")) {
        values.push(...argument());
        while (isOp(",")) {
          position++;
          values.push(...argument());
        }
      }
      expect(")");
      return fn(values);
    }
    if (token.value === "(") {
      const value = expression();
      expect(")");
      return value;
    }
    throw new FormulaFailure(FormulaError.Syntax);
  };

  const postfix = (): number => {
    let value = primary();
    while (isOp("%")) {
      position++;
      value /= 100;
    }
    return value;
  };

  const power = (): number => {
    const base = postfix();
    if (isOp("^")) {
      position++;
      return base ** unary();
    }
    return base;
  };

  const unary = (): number => {
    if (isOp("-")) {
      position++;
      return -unary();
    }
    if (isOp("+")) {
      position++;
      return unary();
    }
    return power();
  };

  const term = (): number => {
    let value = unary();
    while (isOp("*") || isOp("/")) {
      const divide = isOp("/");
      position++;
      const right = unary();
      if (divide && right === 0) {
        throw new FormulaFailure(FormulaError.DivideByZero);
      }
      value = divide ? value / right : value * right;
    }
    return value;
  };

  const expression = (): number => {
    let value = term();
    while (isOp("+") || isOp("-")) {
      const subtract = isOp("-");
      position++;
      const right = term();
      value = subtract ? value - right : value + right;
    }
    return value;
  };

  try {
    tokens = tokenize(formula.slice(1));
    const value = expression();
    if (position < tokens.length || !Number.isFinite(value)) {
      return FormulaError.Syntax;
    }
    return value;
  } catch (error) {
    return error instanceof FormulaFailure ? error.code : FormulaError.Syntax;
  }
}

/**
 * Calculate the result of every formula in a grid of cell texts.
 *
 * @param grid the text of every cell, by row and then by column.
 * @returns the result of each formula, by `row:col`.
 */
export function evaluateGrid(grid: string[][]): Map<string, FormulaResult> {
  const results = new Map<string, FormulaResult>();
  const evaluating = new Set<string>();

  const valueAt = ({
    col,
    row,
  }: CellRef): number | null | undefined | FormulaError => {
    const text = grid[row]?.[col];
    if (text === undefined) {
      return undefined;
    }
    if (!isFormula(text)) {
      return parseCellNumber(text);
    }
    return resultAt(row, col);
  };

  const resultAt = (row: number, col: number): FormulaResult => {
    const key = `${row}:${col}`;
    const known = results.get(key);
    if (known !== undefined) {
      return known;
    }
    if (evaluating.has(key)) {
      return FormulaError.Cycle;
    }

    evaluating.add(key);
    const result = evaluateFormula(grid[row][col], valueAt);
    evaluating.delete(key);
    results.set(key, result);
    return result;
  };

  grid.forEach((cells, row) =>
    cells.forEach((text, col) => {
      if (isFormula(text)) {
        resultAt(row, col);
      }
    })
  );
  return results;
}
