import { normalizeLabel } from "../catalog/labels";
import type { ProductSource } from "../catalog/model";
import { parseCsv, type CsvRow, type CsvSyntaxError } from "./csv";

export const sellerCsvHeaders = ["product_id", "brand", "product_name", "option_id", "option_name", "size", "price"] as const;
export const sellerCsvMaxRows = 1000;
export const sellerCsvMaxPrice = String(Number.MAX_SAFE_INTEGER);

type SellerCsvHeader = (typeof sellerCsvHeaders)[number];

export type SellerCsvInput = Readonly<{ sellerId: string; sourceId: string; fileName: string }>;

type SellerCsvSource = SellerCsvInput & Pick<ProductSource, "permissions"> & Readonly<{
  method: "csv";
  verificationStatus: "unverified";
}>;

type RowIdentity = Readonly<{
  productId: string;
  brand: string;
  productName: string;
  optionId: string | null;
  optionName: string | null;
  size: string;
}>;

type SellerCsvRow = RowIdentity & Readonly<{ price: string }>;

export type SellerCsvRowIssueCode =
  | "column_count" | "required" | "invalid_price" | "incomplete_option"
  | "mixed_option_structure" | "product_id_conflict" | "option_id_conflict" | "duplicate_size";

type RowIssue = Readonly<{ code: SellerCsvRowIssueCode; field?: SellerCsvHeader }>;
type RowPreview = Readonly<{ raw: CsvRow; normalized: SellerCsvRow | null; issues: readonly RowIssue[] }>;

type CandidateRow = RowPreview & { identity: RowIdentity | null; issues: RowIssue[] };

type ProductPreview = Readonly<{
  productId: string;
  brand: string;
  productName: string;
  options: readonly Readonly<{
    optionId: string | null;
    optionName: string | null;
    sizes: readonly Readonly<{ size: string; price: string; line: number }>[];
  }>[];
}>;

type FileError =
  | { code: "invalid_context" | "empty_file" }
  | { code: "invalid_header" | "no_data_rows" | "row_limit"; line: number }
  | { code: "csv_syntax"; line: number; syntaxCode: CsvSyntaxError };

export type SellerCsvPreview =
  | { ok: false; error: FileError }
  | { ok: true; source: SellerCsvSource; rawHeader: CsvRow; rows: readonly RowPreview[]; products: readonly ProductPreview[] };

const decimal = /^[0-9]+(?:\.[0-9]+)?$/;

function readPrice(value: string): string | undefined {
  if (!decimal.test(value)) return undefined;
  const [integer, fraction = ""] = value.split(".");
  const whole = integer.replace(/^0+/, "") || "0";
  let fractionEnd = fraction.length;
  while (fraction[fractionEnd - 1] === "0") fractionEnd--;

  if (
    whole.length > sellerCsvMaxPrice.length ||
    (whole.length === sellerCsvMaxPrice.length && whole > sellerCsvMaxPrice) ||
    (whole === sellerCsvMaxPrice && fractionEnd > 0)
  ) {
    return undefined;
  }
  return fractionEnd > 0 ? `${whole}.${fraction.slice(0, fractionEnd)}` : whole;
}

function readRow(raw: CsvRow, columnOrder: readonly number[]): CandidateRow {
  if (raw.fields.length !== sellerCsvHeaders.length) {
    return { raw, normalized: null, identity: null, issues: [{ code: "column_count" }] };
  }

  const [productId, brand, productName, optionId, optionName, size, rawPrice] = columnOrder.map((index) => raw.fields[index].trim());
  const identity = { productId, brand, productName, optionId: optionId || null, optionName: optionName || null, size };
  const requiredColumns = [
    ["product_id", productId], ["brand", brand], ["product_name", productName], ["size", size], ["price", rawPrice],
  ] as const;
  const issues: RowIssue[] = [];
  for (const [field, value] of requiredColumns) {
    if (!value) issues.push({ code: "required", field });
  }
  if (Boolean(optionId) !== Boolean(optionName)) {
    issues.push({ code: "incomplete_option", field: optionId ? "option_name" : "option_id" });
  }
  const price = readPrice(rawPrice);
  if (rawPrice && price === undefined) issues.push({ code: "invalid_price", field: "price" });

  return { raw, identity, issues, normalized: issues.length === 0 && price !== undefined ? { ...identity, price } : null };
}

function groupBy<T, Key>(rows: readonly T[], keyOf: (row: T) => Key): Map<Key, T[]> {
  const groups = new Map<Key, T[]>();
  for (const row of rows) {
    const key = keyOf(row);
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }
  return groups;
}

function markIdentityConflicts(rows: readonly CandidateRow[]) {
  const identified = rows.flatMap((row) => {
    const identity = row.identity;
    return identity?.productId && identity.brand && identity.productName ? [{ identity, issues: row.issues }] : [];
  });
  for (const productRows of groupBy(identified, ({ identity }) => identity.productId).values()) {
    const first = productRows[0].identity;
    if (productRows.some(({ identity }) => identity.brand !== first.brand || identity.productName !== first.productName)) {
      for (const { issues } of productRows) issues.push({ code: "product_id_conflict", field: "product_id" });
      continue;
    }

    const optionRows = productRows.filter(({ identity }) => (identity.optionId === null) === (identity.optionName === null));
    const optionGroups = groupBy(optionRows, ({ identity }) => identity.optionId);
    const unnamedOptionRows = optionGroups.get(null);
    if (unnamedOptionRows && optionGroups.size > 1) {
      for (const { issues } of unnamedOptionRows) issues.push({ code: "mixed_option_structure", field: "option_id" });
      optionGroups.delete(null);
    }
    for (const group of optionGroups.values()) {
      const optionName = group[0].identity.optionName;
      if (group.some(({ identity }) => identity.optionName !== optionName)) {
        for (const { issues } of group) issues.push({ code: "option_id_conflict", field: "option_id" });
        continue;
      }
      const sizedRows = group.filter(({ identity }) => identity.size);
      for (const duplicates of groupBy(sizedRows, ({ identity }) => normalizeLabel(identity.size)).values()) {
        if (duplicates.length > 1) {
          for (const { issues } of duplicates) issues.push({ code: "duplicate_size", field: "size" });
        }
      }
    }
  }
}

function buildProducts(rows: readonly RowPreview[]): ProductPreview[] {
  const accepted = rows.flatMap((row) => row.normalized && row.issues.length === 0
    ? [{ ...row.normalized, line: row.raw.line }]
    : []);

  return Array.from(groupBy(accepted, (row) => row.productId), ([productId, productRows]) => ({
    productId,
    brand: productRows[0].brand,
    productName: productRows[0].productName,
    options: Array.from(groupBy(productRows, (row) => row.optionId), ([optionId, optionRows]) => ({
      optionId,
      optionName: optionRows[0].optionName,
      sizes: optionRows.map(({ size, price, line }) => ({ size, price, line })),
    })),
  }));
}

export function previewSellerCsv(text: string, input: SellerCsvInput): SellerCsvPreview {
  const sellerId = input.sellerId.trim();
  const sourceId = input.sourceId.trim();
  if (!sellerId || !sourceId || !input.fileName.trim()) return { ok: false, error: { code: "invalid_context" } };

  const csv = parseCsv(text, sellerCsvMaxRows + 1);
  if (!csv.ok) {
    if (csv.code === "row_limit") return { ok: false, error: { code: "row_limit", line: csv.line } };
    return { ok: false, error: { code: "csv_syntax", line: csv.line, syntaxCode: csv.code } };
  }
  const [rawHeader, ...data] = csv.rows;
  if (!rawHeader) return { ok: false, error: { code: "empty_file" } };

  const headers = rawHeader.fields.map((field) => field.trim());
  const columnOrder = sellerCsvHeaders.map((header) => headers.indexOf(header));
  if (headers.length !== sellerCsvHeaders.length || columnOrder.includes(-1)) {
    return { ok: false, error: { code: "invalid_header", line: rawHeader.line } };
  }
  if (data.length === 0) return { ok: false, error: { code: "no_data_rows", line: rawHeader.line } };

  const candidates = data.map((row) => readRow(row, columnOrder));
  markIdentityConflicts(candidates);
  const rows = candidates.map(({ raw, normalized, issues }) => ({ raw, normalized, issues }));
  return {
    ok: true,
    source: {
      sellerId,
      sourceId,
      fileName: input.fileName,
      method: "csv",
      verificationStatus: "unverified",
      permissions: { lookup: "unknown", store: "unknown", reuse: "unknown", display: "unknown" },
    },
    rawHeader,
    rows,
    products: buildProducts(rows),
  };
}
