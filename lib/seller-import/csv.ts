export type CsvRow = Readonly<{ line: number; fields: readonly string[] }>;

export type CsvSyntaxError = "unexpected_quote" | "unexpected_character_after_quote" | "unclosed_quote";

type CsvResult =
  | { ok: true; rows: readonly CsvRow[] }
  | { ok: false; line: number; code: CsvSyntaxError | "row_limit" };

export function parseCsv(text: string, maxRows = Number.POSITIVE_INFINITY): CsvResult {
  const rows: CsvRow[] = [];
  let fields: string[] = [];
  let field = "";
  let state: "plain" | "quoted" | "after_quote" = "plain";
  let line = 1;
  let rowLine = line;
  let quoteLine = line;

  function finishField() {
    fields.push(field);
    field = "";
    state = "plain";
  }

  function finishRow(): boolean {
    // A physically empty line is not a record. Quoted empty fields and delimiters are significant.
    if (fields.length > 0 || field !== "" || state === "after_quote") {
      if (rows.length >= maxRows) return false;
      finishField();
      rows.push({ line: rowLine, fields });
      fields = [];
    }
    return true;
  }

  const firstCharacter = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  for (let index = firstCharacter; index < text.length; index++) {
    const character = text[index];
    const isLineBreak = character === "\r" || character === "\n";
    let value = character;
    if (character === "\r" && text[index + 1] === "\n") {
      value = "\r\n";
      index++;
    }

    if (state === "quoted") {
      if (character === '"') {
        if (text[index + 1] === '"') {
          field += '"';
          index++;
        } else {
          state = "after_quote";
        }
      } else {
        field += value;
        if (isLineBreak) line++;
      }
      continue;
    }

    if (isLineBreak) {
      if (!finishRow()) return { ok: false, line: rowLine, code: "row_limit" };
      line++;
      rowLine = line;
    } else if (character === ",") {
      finishField();
    } else if (state === "after_quote") {
      return { ok: false, line, code: "unexpected_character_after_quote" };
    } else if (character === '"') {
      if (field !== "") return { ok: false, line, code: "unexpected_quote" };
      state = "quoted";
      quoteLine = line;
    } else {
      field += character;
    }
  }

  if (state === "quoted") return { ok: false, line: quoteLine, code: "unclosed_quote" };
  if (!finishRow()) return { ok: false, line: rowLine, code: "row_limit" };
  return { ok: true, rows };
}
