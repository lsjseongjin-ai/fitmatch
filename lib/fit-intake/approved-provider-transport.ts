// Node-only transport. Do not import from client components.
import { canonicalShopUrl, requiresProductId } from "./shop-link";
import { lookup } from "node:dns/promises";
import { request, type RequestOptions } from "node:https";
import { isIP } from "node:net";
import { checkServerIdentity } from "node:tls";
import type { ClientRequest, IncomingMessage } from "node:http";
import type { ProductSource } from "../catalog/model";
import { parsePilotQuery, permitsSourceOperation, type LookupQuery, type PilotProvider, type PilotResult } from "./lookup-pilot";

import { preparePilotTableReview, selectPilotSize, type PilotSelection } from "./pilot-size-review";

const maxResponseBytes = 256 * 1024;
const requestTimeoutMs = 5000;

type TransportDependencies = Readonly<{
  resolve: (hostname: string) => Promise<readonly string[]>;
  send: (options: RequestOptions, callback: (response: IncomingMessage) => void) => ClientRequest;
}>;

const defaults: TransportDependencies = {
  resolve: async (hostname) => (await lookup(hostname, { family: 4, all: true })).map(({ address }) => address),
  send: (options, callback) => request(options, callback),
};

// Deliberately limited to globally routable IPv4, rejecting special-use ranges.
// IPv6-only providers are unsupported in this pilot.
export function isAllowedProviderAddress(address: string): boolean {
  if (isIP(address) !== 4) return false;
  const [a, b, c] = address.split(".").map(Number);
  return !(a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && (b === 168 || (b === 0 && (c === 0 || c === 2)) || (b === 88 && c === 99))) ||
    (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) ||
    (a === 203 && b === 0 && c === 113));
}

function safeHttpsUrl(raw: string, product = false): URL {
  const parsed = parsePilotQuery(raw);
  if (parsed?.kind !== "url") throw new Error("invalid provider URL");
  const url = new URL(parsed.url);
  if (((url.search || (product && requiresProductId(raw))) && !(product && canonicalShopUrl(raw))) || raw.includes("#") || !url.hostname.includes(".") || isIP(url.hostname) ||
      /(?:\.localhost|\.local|\.internal|\.home\.arpa)\.?$/.test(url.hostname) ||
      url.hostname.endsWith(".")) throw new Error("invalid provider URL");
  return url;
}

function sendJson(
  endpoint: URL, address: string, body: string, signal: AbortSignal, deps: TransportDependencies,
): Promise<unknown> {
  return new Promise((resolve, reject) => {
    // Connect to the already-validated IP directly. TLS and Host still use
    // the approved hostname; no second DNS lookup, redirect or proxy path.
    const req = deps.send({
      hostname: address, port: 443, family: 4, path: endpoint.pathname,
      method: "POST", servername: endpoint.hostname, agent: false,
      rejectUnauthorized: true, checkServerIdentity: (_, cert) => checkServerIdentity(endpoint.hostname, cert),
      signal, headers: {
        host: endpoint.host, "content-type": "application/json", accept: "application/json",
        "accept-encoding": "identity", "content-length": Buffer.byteLength(body),
      },
    }, (res) => {
      const fail = () => { reject(new Error("invalid provider response")); res.destroy(); };
      res.on("error", reject);
      res.on("aborted", fail);
      const media = res.headers["content-type"]?.split(";")[0].trim().toLowerCase();
      const coding = res.headers["content-encoding"];
      const length = res.headers["content-length"];
      if (res.statusCode !== 200 || media !== "application/json" ||
          (coding !== undefined && coding !== "identity") ||
          (length !== undefined && (!/^\d+$/.test(length) || Number(length) > maxResponseBytes))) {
        fail(); return;
      }
      const chunks: Buffer[] = [];
      let bytes = 0;
      res.on("data", (chunk: Buffer) => {
        bytes += chunk.length;
        if (bytes > maxResponseBytes) { fail(); return; }
        chunks.push(chunk);
      });
      res.on("end", () => {
        if (!res.complete || (length !== undefined && Number(length) !== bytes)) { fail(); return; }
        try { resolve(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)))); }
        catch { reject(new Error("invalid provider JSON")); }
      });
    });
    req.on("error", reject);
    req.end(body);
  });
}

function canRead(source: ProductSource): boolean {
  return permitsSourceOperation(source, "lookup") && permitsSourceOperation(source, "display");
}

// Shared bounded transport for discovery and measurement-table retrieval.
async function postApprovedJson(
  endpoint: URL, payload: object, source: ProductSource, deps: TransportDependencies,
): Promise<unknown> {
  if (!canRead(source)) throw new Error("provider permission required");
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new Error("provider deadline exceeded"));
    }, requestTimeoutMs);
  });
  try {
    const addresses = await Promise.race([deps.resolve(endpoint.hostname), deadline]);
    if (!addresses.length || !addresses.every(isAllowedProviderAddress))
      throw new Error("unapproved provider address");
    if (!canRead(source)) throw new Error("provider permission required");
    const result = await Promise.race([sendJson(endpoint, addresses[0], JSON.stringify(payload), controller.signal, deps), deadline]);
    if (!canRead(source)) throw new Error("provider permission required");
    return result;
  } finally {
    clearTimeout(timer);
  }
}

export type ApprovedProviderConfig = Readonly<{
  source: ProductSource;
  // Trusted operator config. Product origins are distinct from the API endpoint.
  endpoint: string;
  origins: readonly string[];
  supportsNameSearch: boolean;
}>;

/** Creates a dormant provider for an explicitly approved, JSON POST API.
 * No credentials, HTML scraping, storage, or provider-specific schema mapping.
 */
export function createApprovedJsonProvider(
  config: ApprovedProviderConfig, deps: TransportDependencies = defaults,
): PilotProvider {
  const endpoint = safeHttpsUrl(config.endpoint);
  const origins = config.origins.map((origin) => {
    const url = safeHttpsUrl(origin);
    if (url.pathname !== "/") throw new Error("invalid product origin");
    return url.origin;
  });
  if (!origins.length) throw new Error("missing product origins");
  const { source, supportsNameSearch } = config;
  return {
    source, origins, supportsNameSearch,
    async search(query: LookupQuery): Promise<unknown> {
      // Recheck on direct calls as well as when invoked through lookupWithPilot.
      if (!permitsSourceOperation(source, "lookup") || !permitsSourceOperation(source, "display"))
        throw new Error("provider permission required");
      const parsed = parsePilotQuery(query.kind === "name" ? query.text : query.url);
      if (!parsed || parsed.kind !== query.kind) throw new Error("invalid provider query");
      if (parsed.kind === "name") {
        if (!supportsNameSearch) throw new Error("name lookup unsupported");
      } else {
        const url = safeHttpsUrl(parsed.url,true);
        if (!origins.includes(url.origin)) throw new Error("unapproved product origin");
      }
      return postApprovedJson(endpoint, parsed, source, deps);
    },
  };
}

export type ApprovedSizeTableProviderConfig = ApprovedProviderConfig & Readonly<{
  // Explicit operator-approved table endpoint on the same API origin.
  tableEndpoint: string;
}>;

type ProviderReviewResult =
  | ReturnType<typeof preparePilotTableReview>
  | { ok: false; reason: "source_failed" };

export type ApprovedSizeTableProvider = PilotProvider & Readonly<{
  reviewSize: (trustedResult: PilotResult, selection: PilotSelection) => Promise<ProviderReviewResult>;
}>;

/**
 * Connect discovery to the existing size-table review contract. The lookup
 * result must be loaded from trusted server state; only selection is client
 * input. No real provider registration or persistence is performed here.
 */
export function createApprovedSizeTableProvider(
  config: ApprovedSizeTableProviderConfig, deps: TransportDependencies = defaults,
): ApprovedSizeTableProvider {
  const discovery = createApprovedJsonProvider(config, deps);
  const endpoint = safeHttpsUrl(config.tableEndpoint);
  if (endpoint.origin !== safeHttpsUrl(config.endpoint).origin)
    throw new Error("table endpoint must use approved API origin");
  const { source } = discovery;
  // Copy allowed origins so a consumer cannot expand the request scope by
  // mutating the exposed discovery provider's origins array.
  const origins = [...discovery.origins];
  return {
    ...discovery,
    async reviewSize(trustedResult, selection): Promise<ProviderReviewResult> {
      const selected = selectPilotSize(trustedResult, selection);
      if (!selected.ok) return selected;
      const { candidate, sizeLabel } = selected;
      if (candidate.origin !== "external" || candidate.sourceId !== source.id || !candidate.url)
        return { ok: false, reason: "source_mismatch" };
      if (!canRead(source)) return { ok: false, reason: "permission_required" };
      if (candidate.category !== "pants") return { ok: false, reason: "unsupported_category" };
      let url: URL;
      try { url = safeHttpsUrl(candidate.url,true); }
      catch { return { ok: false, reason: "source_mismatch" }; }
      if (!origins.includes(url.origin) || url.href !== candidate.url)
        return { ok: false, reason: "source_mismatch" };
      // Request the table, not the user's purchased size or personal data.
      // Capture the selected identity before the asynchronous call.
      const snapshot = { ...candidate, sizeLabels: [...candidate.sizeLabels] };
      const confirmedSelection = { candidateId: snapshot.id, sourceId: snapshot.sourceId, purchasedSize: sizeLabel };
      try {
        const raw = await postApprovedJson(endpoint, {
          candidateId: snapshot.id, productUrl: snapshot.url,
        }, source, deps);
        return preparePilotTableReview(
          { status: "confirmation_required", candidates: [snapshot] },
          confirmedSelection, source, raw,
        );
      } catch {
        return { ok: false, reason: canRead(source) ? "source_failed" : "permission_required" };
      }
    },
  };
}
