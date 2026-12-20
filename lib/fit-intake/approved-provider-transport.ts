// Node-only transport. Do not import from client components.
import { lookup } from "node:dns/promises";
import { request, type RequestOptions } from "node:https";
import { isIP } from "node:net";
import { checkServerIdentity } from "node:tls";
import type { ClientRequest, IncomingMessage } from "node:http";
import type { ProductSource } from "../catalog/model";
import { parsePilotQuery, permitsSourceOperation, type LookupQuery, type PilotProvider } from "./lookup-pilot";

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

function safeHttpsUrl(raw: string): URL {
  const parsed = parsePilotQuery(raw);
  if (parsed?.kind !== "url") throw new Error("invalid provider URL");
  const url = new URL(parsed.url);
  if (url.search || raw.includes("#") || !url.hostname.includes(".") || isIP(url.hostname) ||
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
        const url = safeHttpsUrl(parsed.url);
        if (!origins.includes(url.origin)) throw new Error("unapproved product origin");
      }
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
        return await Promise.race([sendJson(endpoint, addresses[0], JSON.stringify(parsed), controller.signal, deps), deadline]);
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
