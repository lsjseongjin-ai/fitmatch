import type { ProductWriteLocks } from "../product-storage";
import { createMyFitDraft, type MyFitDraft } from "./catalog";

export const myFitStorageKey = "fitmatch-my-fit:v1";
const writeLockName = `${myFitStorageKey}:write`;

export type MyFitEntry = Readonly<MyFitDraft & { id: string }>;

type LoadedSnapshot =
  | { status: "ready"; entries: readonly MyFitEntry[] }
  | {
      status: "blocked";
      reason: "invalid_data" | "read_failed";
      entries: readonly MyFitEntry[];
    };

type MyFitSnapshot = { status: "loading"; entries: readonly MyFitEntry[] } | LoadedSnapshot;
type StorageAccess = Pick<Storage, "getItem" | "setItem">;
type StorageDocument = { version: 1; entries: MyFitEntry[] };
type LockedResult = "saved" | "duplicate" | "blocked" | "write_failed";
type SaveResult = LockedResult | "lock_unavailable" | "lock_failed" | "invalid_entry";

const initialSnapshot: MyFitSnapshot = { status: "loading", entries: [] };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonBlank(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "";
}

function isDraft(value: unknown): value is MyFitDraft {
  if (!isRecord(value) || !isNonBlank(value.query) || !isNonBlank(value.purchasedSizeLabel)) return false;
  const { selection } = value;
  return selection === undefined || (
    isRecord(selection) && isNonBlank(selection.variantId) && isNonBlank(selection.sizeId) &&
    isNonBlank(selection.brand) && isNonBlank(selection.modelName) && isNonBlank(selection.variantLabel)
  );
}

function isEntry(value: unknown): value is MyFitEntry {
  return isRecord(value) && isNonBlank(value.id) && isDraft(value);
}

export function decodeMyFitStorage(raw: string | null): StorageDocument | undefined {
  if (raw === null) return { version: 1, entries: [] };

  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return undefined;
  }
  if (!isRecord(value) || value.version !== 1 || !Array.isArray(value.entries) || !value.entries.every(isEntry)) {
    return undefined;
  }
  const ids = new Set(value.entries.map((entry) => entry.id));
  if (ids.size !== value.entries.length) return undefined;
  return { ...value, version: 1, entries: value.entries };
}

function normalizeText(text: string): string {
  return text.normalize("NFKC").trim().replace(/\s+/g, " ").toUpperCase();
}

function normalizeQuery(query: string): string {
  const trimmed = query.trim();
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      return new URL(trimmed).href;
    } catch {
      // Keep the original URL text for comparisons when it cannot be parsed.
      return trimmed;
    }
  }
  return normalizeText(trimmed);
}

function isDuplicate(entry: MyFitEntry, draft: MyFitDraft): boolean {
  if (draft.selection && entry.selection) {
    return entry.selection.variantId === draft.selection.variantId && entry.selection.sizeId === draft.selection.sizeId;
  }
  return !draft.selection && !entry.selection && normalizeQuery(entry.query) === normalizeQuery(draft.query) &&
    normalizeText(entry.purchasedSizeLabel) === normalizeText(draft.purchasedSizeLabel);
}

function nextId(entries: readonly MyFitEntry[]): string {
  const ids = new Set(entries.map((entry) => entry.id));
  const base = Date.now().toString(36);
  let id = base;
  let suffix = 1;
  while (ids.has(id)) {
    id = `${base}-${suffix++}`;
  }
  return id;
}

export function createMyFitStore(
  getStorage: () => StorageAccess,
  getLocks: () => ProductWriteLocks | undefined,
) {
  let snapshot: MyFitSnapshot = initialSnapshot;
  const listeners = new Set<() => void>();

  function notify() {
    for (const listener of listeners) listener();
  }

  function read(): { storage: StorageAccess; document: StorageDocument } | { reason: "invalid_data" | "read_failed" } {
    try {
      const storage = getStorage();
      const document = decodeMyFitStorage(storage.getItem(myFitStorageKey));
      return document ? { storage, document } : { reason: "invalid_data" };
    } catch {
      return { reason: "read_failed" };
    }
  }

  function reload() {
    const latest = read();
    snapshot = "reason" in latest
      ? { status: "blocked", reason: latest.reason, entries: snapshot.entries }
      : { status: "ready", entries: latest.document.entries };
    notify();
  }

  function saveUnderLock(draft: MyFitDraft): LockedResult {
    const latest = read();
    if ("reason" in latest) {
      snapshot = { status: "blocked", reason: latest.reason, entries: snapshot.entries };
      return "blocked";
    }

    const { storage, document } = latest;
    snapshot = { status: "ready", entries: document.entries };
    if (document.entries.some((entry) => isDuplicate(entry, draft))) return "duplicate";
    const entries = [...document.entries, { ...draft, id: nextId(document.entries) }];
    try {
      storage.setItem(myFitStorageKey, JSON.stringify({ ...document, entries }));
    } catch {
      return "write_failed";
    }
    snapshot = { status: "ready", entries };
    return "saved";
  }

  return {
    getSnapshot: () => snapshot,
    getServerSnapshot: () => initialSnapshot,
    subscribe(listener: () => void) {
      listeners.add(listener);
      if (snapshot.status === "loading") reload();
      return () => { listeners.delete(listener); };
    },
    reload,
    async add(draft: MyFitDraft): Promise<SaveResult> {
      if (snapshot.status !== "ready") return "blocked";
      if (!isDraft(draft)) return "invalid_entry";
      const { query, purchasedSizeLabel, selection } = draft;
      const validated = createMyFitDraft(selection
        ? { query, variantId: selection.variantId, sizeId: selection.sizeId }
        : { query, purchasedSizeLabel });
      if (!validated.ok || validated.draft.purchasedSizeLabel !== purchasedSizeLabel) return "invalid_entry";

      let result: LockedResult;
      try {
        const locks = getLocks();
        if (typeof locks?.request !== "function") return "lock_unavailable";
        result = await locks.request(writeLockName, { mode: "exclusive" }, () => saveUnderLock(validated.draft));
      } catch {
        return "lock_failed";
      }
      notify();
      return result;
    },
  };
}

