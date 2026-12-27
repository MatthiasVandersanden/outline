import { PropertyValidation } from "../validations";

/** A value inside a property formula. */
export type FormulaValue = string | number | boolean | null;

/** The result of a property formula. */
export type PropertyFormulaResult =
  | {
      /** The formula was calculated. */
      ok: true;
      /** The calculated value, null if there is nothing to show. */
      value: FormulaValue;
    }
  | {
      /** The formula could not be calculated. */
      ok: false;
      /** Why, in a few words. */
      message: string;
      /**
       * What is wrong: the formula itself, a property that it names, or the
       * values that it was calculated with.
       */
      kind: FormulaFailureKind;
    };

/** What stopped a formula from being calculated. */
export type FormulaFailureKind = "syntax" | "reference" | "value";

type Token =
  | { type: "number"; value: number }
  | { type: "string"; value: string }
  | { type: "name"; value: string }
  | { type: "op"; value: string };

/** The most nested calls and parentheses that a formula can have. */
const maxDepth = 32;

class FormulaFailure extends Error {
  constructor(
    message: string,
    public kind: FormulaFailureKind
  ) {
    super(message);
  }
}

const fail = (message: string, kind: FormulaFailureKind = "syntax"): never => {
  throw new FormulaFailure(message, kind);
};

const tokenPattern =
  /\s*(?:(\d+\.?\d*|\.\d+)|"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|([A-Za-z_][A-Za-z0-9_]*)|(==|!=|<=|>=|&&|\|\||[-+*/^%(),<>!]))/y;

function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  let index = 0;

  while (index < source.length) {
    tokenPattern.lastIndex = index;
    const match = tokenPattern.exec(source);
    if (!match) {
      if (!source.slice(index).trim()) {
        break;
      }
      return fail("Unexpected character");
    }
    index = tokenPattern.lastIndex;

    if (match[1] !== undefined) {
      tokens.push({ type: "number", value: Number(match[1]) });
    } else if (match[2] !== undefined || match[3] !== undefined) {
      tokens.push({
        type: "string",
        value: (match[2] ?? match[3]).replace(/\\(.)/g, "$1"),
      });
    } else if (match[4] !== undefined) {
      tokens.push({ type: "name", value: match[4] });
    } else {
      tokens.push({ type: "op", value: match[5] });
    }
  }
  return tokens;
}

const toNumber = (value: FormulaValue): number => {
  if (typeof value === "number") {
    return value;
  }
  if (typeof value === "boolean") {
    return value ? 1 : 0;
  }
  if (value === null || value.trim() === "") {
    return 0;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fail("Not a number", "value");
};

const toText = (value: FormulaValue): string =>
  value === null ? "" : String(value);

const toBoolean = (value: FormulaValue): boolean =>
  value !== null && value !== false && value !== 0 && value !== "";

const toDay = (value: FormulaValue): number => {
  const time = Date.parse(toText(value));
  return Number.isNaN(time)
    ? fail("Not a date", "value")
    : Math.floor(time / 86_400_000);
};

const finite = (value: number): number =>
  Number.isFinite(value) ? value : fail("Not a number", "value");

const compare = (a: FormulaValue, b: FormulaValue): number =>
  typeof a === "number" || typeof b === "number"
    ? toNumber(a) - toNumber(b)
    : toText(a).localeCompare(toText(b));

const equal = (a: FormulaValue, b: FormulaValue): boolean =>
  typeof a === "number" || typeof b === "number"
    ? a !== null && b !== null && toNumber(a) === toNumber(b)
    : toText(a) === toText(b);

type FormulaFunction = (args: FormulaValue[]) => FormulaValue;

/** A parsed part of a formula, calculated when it is called. */
type Thunk = () => FormulaValue;

const arity =
  (min: number, max: number, fn: FormulaFunction): FormulaFunction =>
  (args) =>
    args.length < min || args.length > max
      ? fail("Wrong number of arguments")
      : fn(args);

const functions: Record<string, FormulaFunction> = {
  concat: (args) => args.map(toText).join(""),
  length: arity(1, 1, ([text]) => toText(text).length),
  lower: arity(1, 1, ([text]) => toText(text).toLowerCase()),
  upper: arity(1, 1, ([text]) => toText(text).toUpperCase()),
  contains: arity(2, 2, ([text, part]) =>
    toText(text).toLowerCase().includes(toText(part).toLowerCase())
  ),
  empty: arity(1, 1, ([value]) => value === null || value === ""),
  not: arity(1, 1, ([value]) => !toBoolean(value)),
  abs: arity(1, 1, ([value]) => Math.abs(toNumber(value))),
  floor: arity(1, 1, ([value]) => Math.floor(toNumber(value))),
  ceil: arity(1, 1, ([value]) => Math.ceil(toNumber(value))),
  round: arity(1, 2, ([value, digits]) => {
    const factor =
      10 ** Math.min(Math.max(Math.trunc(toNumber(digits ?? 0)), 0), 10);
    return Math.round(toNumber(value) * factor) / factor;
  }),
  min: arity(1, 50, (args) => Math.min(...args.map(toNumber))),
  max: arity(1, 50, (args) => Math.max(...args.map(toNumber))),
  sum: (args) => args.reduce<number>((total, arg) => total + toNumber(arg), 0),
  today: arity(0, 0, () => localDay(new Date())),
  days: arity(2, 2, ([from, to]) => toDay(to) - toDay(from)),
};

// The day of a time where the reader is, such as 2026-12-05.
function localDay(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/**
 * Calculate a formula property.
 *
 * A formula can use numbers, texts in quotes, `true` and `false`, the
 * operators `+ - * / % ^`, comparisons (`== != < <= > >=`), `&&`, `||`, `!`
 * and parentheses. `prop("Name")` reads another property of the same
 * document. The functions are `if(condition, then, else)`, `concat`,
 * `length`, `lower`, `upper`, `contains`, `empty`, `not`, `abs`, `floor`,
 * `ceil`, `round`, `min`, `max`, `sum`, `today()` and `days(from, to)`.
 * `+` joins two values when either is a text.
 *
 * The formula is parsed and calculated here, it is never run as code.
 *
 * @param formula the expression.
 * @param read returns the value of the property with a name, undefined if
 * there is no such property.
 * @returns the value, or the reason the formula could not be calculated.
 */
export function evaluatePropertyFormula(
  formula: string,
  read: (name: string) => FormulaValue | undefined
): PropertyFormulaResult {
  if (formula.length > PropertyValidation.maxFormulaLength) {
    return { ok: false, message: "Formula is too long", kind: "syntax" };
  }

  let tokens: Token[] = [];
  let position = 0;
  let depth = 0;

  const peek = () => tokens[position];
  const isOp = (...values: string[]) => {
    const token = peek();
    return token?.type === "op" && values.includes(token.value);
  };
  const takeOp = () => {
    const token = tokens[position++];
    return token.type === "op" ? token.value : fail("Syntax error");
  };
  const expect = (value: string) => {
    if (!isOp(value)) {
      fail("Syntax error");
    }
    position++;
  };

  const args = (): Thunk[] => {
    const values: Thunk[] = [];
    expect("(");
    if (isOp(")")) {
      position++;
      return values;
    }
    do {
      values.push(expression());
    } while (isOp(",") && ++position);
    expect(")");
    return values;
  };

  const call = (name: string): Thunk => {
    const key = name.toLowerCase();
    const values = args();

    if (key === "prop") {
      return () => {
        const property = values.length === 1 ? values[0]() : null;
        if (typeof property !== "string") {
          return fail("prop() takes the name of a property");
        }
        const value = read(property);
        return value === undefined
          ? fail(`No property “${property}”`, "reference")
          : value;
      };
    }
    if (key === "if") {
      if (values.length !== 3) {
        return fail("if() takes three arguments");
      }

      // Only the branch that is chosen is calculated.
      return () => (toBoolean(values[0]()) ? values[1]() : values[2]());
    }

    const fn = Object.prototype.hasOwnProperty.call(functions, key)
      ? functions[key]
      : undefined;
    return fn
      ? () => fn(values.map((value) => value()))
      : fail(`Unknown function “${name}”`);
  };

  const primary = (): Thunk => {
    const token = tokens[position++];
    if (!token) {
      return fail("Syntax error");
    }
    if (token.type === "number" || token.type === "string") {
      return () => token.value;
    }
    if (token.type === "name") {
      if (isOp("(")) {
        return call(token.value);
      }
      switch (token.value.toLowerCase()) {
        case "true":
          return () => true;
        case "false":
          return () => false;
        default:
          return fail(`Unknown name “${token.value}”`);
      }
    }
    if (token.value === "(") {
      const value = expression();
      expect(")");
      return value;
    }
    return fail("Syntax error");
  };

  const unary = (): Thunk => {
    if (isOp("-")) {
      position++;

      // The power binds tighter than the minus: -2 ^ 2 is -4.
      const operand = nested(power);
      return () => -toNumber(operand());
    }
    if (isOp("!")) {
      position++;
      const operand = nested(unary);
      return () => !toBoolean(operand());
    }
    return primary();
  };

  const power = (): Thunk => {
    const base = unary();
    if (!isOp("^")) {
      return base;
    }
    position++;
    const exponent = nested(power);
    return () => finite(toNumber(base()) ** toNumber(exponent()));
  };

  const product = (): Thunk => {
    let left = power();
    while (isOp("*", "/", "%")) {
      const op = takeOp();
      const a = left;
      const b = power();
      left = () => {
        const x = toNumber(a());
        const y = toNumber(b());
        if (op === "*") {
          return x * y;
        }
        if (y === 0) {
          return fail("Division by zero", "value");
        }
        return op === "/" ? x / y : x % y;
      };
    }
    return left;
  };

  const sum = (): Thunk => {
    let left = product();
    while (isOp("+", "-")) {
      const op = takeOp();
      const a = left;
      const b = product();
      left = () => {
        const x = a();
        const y = b();
        if (op === "-") {
          return toNumber(x) - toNumber(y);
        }
        return typeof x === "string" || typeof y === "string"
          ? toText(x) + toText(y)
          : toNumber(x) + toNumber(y);
      };
    }
    return left;
  };

  const comparison = (): Thunk => {
    const left = sum();
    if (!isOp("==", "!=", "<", "<=", ">", ">=")) {
      return left;
    }
    const op = takeOp();
    const right = sum();
    return () => {
      const x = left();
      const y = right();
      switch (op) {
        case "==":
          return equal(x, y);
        case "!=":
          return !equal(x, y);
        case "<":
          return compare(x, y) < 0;
        case "<=":
          return compare(x, y) <= 0;
        case ">":
          return compare(x, y) > 0;
        default:
          return compare(x, y) >= 0;
      }
    };
  };

  const conjunction = (): Thunk => {
    let left = comparison();
    while (isOp("&&")) {
      position++;
      const a = left;
      const b = comparison();
      left = () => toBoolean(a()) && toBoolean(b());
    }
    return left;
  };

  const disjunction = (): Thunk => {
    let left = conjunction();
    while (isOp("||")) {
      position++;
      const a = left;
      const b = conjunction();
      left = () => toBoolean(a()) || toBoolean(b());
    }
    return left;
  };

  // Parse one level deeper, so that a formula cannot nest without limit.
  function nested(parse: () => Thunk): Thunk {
    if (++depth > maxDepth) {
      return fail("Formula is nested too deep");
    }
    const value = parse();
    depth--;
    return value;
  }

  function expression(): Thunk {
    return nested(disjunction);
  }

  try {
    tokens = tokenize(formula);
    if (!tokens.length) {
      return { ok: true, value: null };
    }
    const calculate = expression();
    if (position < tokens.length) {
      return { ok: false, message: "Syntax error", kind: "syntax" };
    }
    const value = calculate();
    if (typeof value === "number" && !Number.isFinite(value)) {
      return { ok: false, message: "Not a number", kind: "value" };
    }
    return {
      ok: true,
      value:
        typeof value === "string"
          ? value.slice(0, PropertyValidation.maxTextLength)
          : value,
    };
  } catch (err) {
    if (err instanceof FormulaFailure) {
      return { ok: false, message: err.message, kind: err.kind };
    }
    throw err;
  }
}
