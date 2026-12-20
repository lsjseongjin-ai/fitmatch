import assert from "node:assert/strict";
import { test } from "node:test";
import type { ProductSource } from "../catalog/model";
import { lookupWithPilot, parsePilotQuery, permitsSourceOperation, type PilotProvider, type LookupCandidate } from "./lookup-pilot";

const url = "https://seller.example.invalid/products/denim-1";
const denim: LookupCandidate = {
  id: "denim-1", brand: "Example", name: "Straight Denim", category: "pants",
  url, sizeLabels: ["26", "27"], variantLabel: "Blue 2026",
};
const source: ProductSource = {
  id: "fixture-seller", provider: "Synthetic test", method: "api", kind: "external_lookup",
  externalId: "fixture", verificationStatus: "unverified",
  checkedAt: "2026-12-20T00:00:00Z", permissionEvidence: "synthetic fixture only",
  permissions: { lookup: "allowed", display: "allowed", store: "unknown", reuse: "denied" },
};
const empty = () => [];
function provider(search: PilotProvider["search"], override: Partial<PilotProvider> = {}): PilotProvider {
  return { source, origins: ["https://seller.example.invalid"], supportsNameSearch: true, search, ...override };
}

test("valid query normalizes HTTPS URL fragments and rejects malformed URLs and unsafe schemes", () => {
  assert.deepEqual(parsePilotQuery(url + "#size"), { kind: "url", url });
  assert.deepEqual(parsePilotQuery("  Example Denim  "), { kind: "name", text: "Example Denim" });
  for (const query of ["", "http://example.com", "https://", "https://user:pass@example.com", "https://example.com:8080", "file:///etc/passwd", "//example.com", "x".repeat(1001)]) {
    assert.equal(parsePilotQuery(query), null);
  }
});

test("internal catalog wins and multiple matches remain separate", async () => {
  let calls = 0;
  const external = provider(async () => { calls++; return [denim]; });
  const result = await lookupWithPilot("Example Denim", () => [{ ...denim, dataKind: "demo" }, { ...denim, id: "denim-2", dataKind: "demo" }], [external]);
  assert.equal(calls, 0);
  assert.equal(result.status, "confirmation_required");
  assert.equal(result.candidates.length, 2);
  assert.ok(result.candidates.every((item) => item.origin === "internal" && !item.comparisonEligible));
});

test("lookup, display, storage and reuse approvals remain independent", () => {
  assert.equal(permitsSourceOperation(source, "lookup"), true);
  assert.equal(permitsSourceOperation(source, "display"), true);
  assert.equal(permitsSourceOperation(source, "store"), false);
  assert.equal(permitsSourceOperation(source, "reuse"), false);
  assert.equal(permitsSourceOperation({ ...source, permissionEvidence: "" }, "lookup"), false);
  assert.equal(permitsSourceOperation({ ...source, checkedAt: "2026-02-30T00:00:00Z" }, "lookup"), false);
});

test("unknown lookup or denied display prevents provider invocation", async () => {
  let calls = 0;
  for (const permissions of [{ ...source.permissions, lookup: "unknown" as const }, { ...source.permissions, display: "denied" as const }]) {
    const response = await lookupWithPilot(url, empty, [provider(async () => { calls++; return [denim]; }, { source: { ...source, permissions } })]);
    assert.equal(response.status, "permission_required");
  }
  assert.equal(calls, 0);
});

test("non-approved origins and URL queries are not forwarded", async () => {
  let calls = 0;
  for (const request of ["https://other.example.invalid/products/denim-1", url + "?token=private", "https://127.0.0.1/"]) {
    const response = await lookupWithPilot(request, empty, [provider(async () => { calls++; return [denim]; })]);
    assert.equal(response.status, "not_found");
  }
  assert.equal(calls, 0);
});

test("approved discovery returns metadata only, requiring user confirmation even with one match", async () => {
  const result = await lookupWithPilot(url, empty, [provider(async () => [
    { ...denim, comparisonEligible: true, permissions: { reuse: "allowed" }, measurements: [35, 46] },
  ])]);
  assert.equal(result.status, "confirmation_required");
  assert.deepEqual(result.candidates, [{ ...denim, origin: "external", sourceId: source.id, dataKind: "external_unverified", comparisonEligible: false }]);
});

test("name search keeps different model or variant IDs and size labels distinct", async () => {
  const second = { ...denim, id: "denim-2", variantLabel: "Blue 2025" };
  const result = await lookupWithPilot("Example Denim", empty, [provider(async () => [denim, second])]);
  assert.equal(result.status, "confirmation_required");
  assert.equal(result.candidates.length, 2);
  assert.equal(result.candidates[1].variantLabel, "Blue 2025");
});

test("provider responses with conflicting URL, duplicate ID, duplicate size or invalid category fail closed", async () => {
  for (const data of [[{ ...denim, url: "https://other.example.invalid/product" }], [denim, denim],
    [{ ...denim, sizeLabels: ["M", "ｍ"] }], [{ ...denim, category: "unknown" }],
    [{ ...denim, url: url + "?secret=x" }], [{ ...denim, url: url + "-other" }]]) {
    assert.equal((await lookupWithPilot(url, empty, [provider(async () => data)])).status, "source_failed");
  }
});

test("no matching response, internal failure, provider failure, and absent configuration are distinct", async () => {
  assert.equal((await lookupWithPilot(url, empty, [provider(async () => [])])).status, "not_found");
  assert.equal((await lookupWithPilot(url, () => { throw new Error("fixture"); })).status, "source_failed");
  assert.equal((await lookupWithPilot(url, empty, [provider(async () => { throw new Error("fixture"); })])).status, "source_failed");
  assert.equal((await lookupWithPilot(url, empty)).status, "not_found");
});
