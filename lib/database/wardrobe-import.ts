import { decodeMyFitStorage, myFitStorageKey } from "../my-fit/storage";
import { fitReferencesKey, parseReferences } from "../fit-intake/references";
import { parsePilotQuery } from "../fit-intake/lookup-pilot";

export type LegacyWardrobeRow = Readonly<{
  legacy_key: "my-fit-v1" | "confirmed-references-v1";
  legacy_id: string;
  input_kind: "name" | "url";
  input_text: string;
  purchased_size_label: string;
}>;
type Skipped = Readonly<{ legacyKey: LegacyWardrobeRow["legacy_key"]; index: number; reason: "unsafe_input" | "invalid_metadata" }>;
export type WardrobeImportPreview =
  | { status: "blocked"; reason: "read_failed" | "invalid_data" | "limit_exceeded" }
  | { status: "ready"; rows: readonly LegacyWardrobeRow[]; skipped: readonly Skipped[] };

const maxRawLength = 250_000;
const maxRows = 200;
const idFormat = /^[A-Za-z0-9_-]{1,128}$/;
const hasControl = (text: string) => [...text].some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127);

function metadata(legacyKey: LegacyWardrobeRow["legacy_key"], id: string, text: string, size: string): LegacyWardrobeRow | Skipped["reason"] {
  if (!idFormat.test(id) || typeof text !== "string" || typeof size !== "string" ||
      !size.trim() || size.trim().length > 100 || hasControl(size)) return "invalid_metadata";
  if (hasControl(text) || !text.trim() || text.trim().length > 1000) return "invalid_metadata";
  const query = parsePilotQuery(text);
  if (!query) return "unsafe_input";
  if (query.kind === "url") {
    // Never silently strip tokens or change option identity on legacy URLs.
    // Existing raw strings remain in the browser for manual correction.
    const url = new URL(query.url);
    if (url.search || text.includes("#") || url.hostname.endsWith(".") ||
        /[?@#]/.test(query.url) || !url.hostname.includes(".") ||
        /^\d+\.\d+\.\d+\.\d+$/.test(url.hostname)) return "unsafe_input";
  } else if (/[:][/][/]|^www\./i.test(query.text)) return "unsafe_input";
  return {
    legacy_key: legacyKey, legacy_id: id, input_kind: query.kind,
    input_text: query.kind === "url" ? query.url : query.text, purchased_size_label: size.trim(),
  };
}

/** Read-only preview. Neither stored catalog links nor old measurements,
 * profiles, source URLs on confirmed references, or feedback are uploaded.
 */
export function previewWardrobeImport(storage: Pick<Storage, "getItem">): WardrobeImportPreview {
  let localRaw: string | null, refsRaw: string | null;
  try {
    localRaw = storage.getItem(myFitStorageKey);
    refsRaw = storage.getItem(fitReferencesKey);
  } catch { return { status: "blocked", reason: "read_failed" }; }
  if ((localRaw?.length ?? 0) > maxRawLength || (refsRaw?.length ?? 0) > maxRawLength)
    return { status: "blocked", reason: "limit_exceeded" };
  const local = decodeMyFitStorage(localRaw);
  const refs = parseReferences(refsRaw);
  if (!local || !refs || new Set(refs.map((row) => row.id)).size !== refs.length)
    return { status: "blocked", reason: "invalid_data" };
  if (local.entries.length + refs.length > maxRows) return { status: "blocked", reason: "limit_exceeded" };

  const rows: LegacyWardrobeRow[] = [];
  const skipped: Skipped[] = [];
  function collect(legacyKey: LegacyWardrobeRow["legacy_key"], index: number, id: string, text: string, size: string) {
    const result = metadata(legacyKey, id, text, size);
    if (typeof result === "string") skipped.push({ legacyKey, index, reason: result });
    else rows.push(result);
  }
  local.entries.forEach((entry, index) => {
    // The original query is retained as unverified input, not a linked
    // catalog identity. Explicit selected model metadata can be previewed as
    // a name instead of an ambiguous search term; old IDs are never copied.
    const text = entry.selection && parsePilotQuery(entry.query)?.kind === "name"
      ? [entry.selection.brand, entry.selection.modelName, entry.selection.variantLabel].join(" ")
      : entry.query;
    collect("my-fit-v1", index, entry.id, text, entry.purchasedSizeLabel);
  });
  refs.forEach((entry, index) => {
    collect("confirmed-references-v1", index, entry.id, entry.name, entry.sizeLabel);
  });
  return { status: "ready", rows, skipped };
}

export const wardrobeImportKey = (row: LegacyWardrobeRow) => JSON.stringify([row.legacy_key, row.legacy_id]);

/** Build the RPC payload only after the user selects exactly which preview
 * entries to import. The account ID must come from the authenticated session
 * independently of this payload.
 */
export function selectWardrobeImport(
  preview: WardrobeImportPreview, selectedKeys: readonly string[], confirmed: boolean,
): { ok: true; args: { p_items: LegacyWardrobeRow[]; p_confirmed: true } } |
   { ok: false; reason: "confirmation_required" | "invalid_selection" } {
  if (confirmed !== true) return { ok: false, reason: "confirmation_required" };
  if (preview.status !== "ready" || !selectedKeys.length || selectedKeys.length > maxRows ||
      new Set(selectedKeys).size !== selectedKeys.length) return { ok: false, reason: "invalid_selection" };
  const keys = new Set(selectedKeys);
  const rows = preview.rows.filter((row) => keys.has(wardrobeImportKey(row)));
  if (rows.length !== keys.size) return { ok: false, reason: "invalid_selection" };
  // Pick fields explicitly; a mutated preview cannot smuggle owner, links or
  // measurements. SQL validates these metadata fields again.
  const items = rows.map(({ legacy_key, legacy_id, input_kind, input_text, purchased_size_label }) =>
    ({ legacy_key, legacy_id, input_kind, input_text, purchased_size_label }));
  return { ok: true, args: { p_items: items, p_confirmed: true } };
}
