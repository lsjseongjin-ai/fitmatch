import { configuredSource, externalService, handleExternal } from "./external-service";
import assert from "node:assert/strict";
import { test } from "node:test";
import { EventEmitter } from "node:events";
import type { ClientRequest, IncomingMessage } from "node:http";
import type { RequestOptions } from "node:https";
import { measurementProtocolVersion, type ProductSource, type PermissionStatus } from "../catalog/model";
import { createApprovedJsonProvider, createApprovedSizeTableProvider, isAllowedProviderAddress, type ApprovedProviderConfig } from "./approved-provider-transport";
import { lookupWithPilot } from "./lookup-pilot";

const source: ProductSource = {
  id: "fixture", provider: "Synthetic seller", method: "api", kind: "external_lookup",
  verificationStatus: "unverified", checkedAt: "2026-12-20T00:00:00Z", permissionEvidence: "test only",
  permissions: { lookup: "allowed", display: "allowed", store: "unknown", reuse: "denied" },
};
const url = "https://shop.example.invalid/denim";
const config: ApprovedProviderConfig = {
  source, endpoint: "https://api.example.invalid/lookup", origins: ["https://shop.example.invalid"], supportsNameSearch: true,
};
const candidate = { id: "d-1", brand: "Example", name: "Denim", category: "pants", url, sizeLabels: ["27"] };

type FakeResponse = {
  status?: number; headers?: Record<string, string>; chunks?: Buffer[]; complete?: boolean; stalled?: boolean;
};

function fixture(response: FakeResponse = {}, addresses = ["8.8.8.8"]) {
  const requests: { options: RequestOptions; body: string }[] = [];
  const resolved: string[] = [];
  const destroyed: boolean[] = [];
  const deps = {
    resolve: async (host: string) => { resolved.push(host); return addresses; },
    send: (options: RequestOptions, callback: (res: IncomingMessage) => void) => {
      const req = new EventEmitter();
      const res = Object.assign(new EventEmitter(), {
        statusCode: response.status ?? 200,
        headers: response.headers ?? { "content-type": "application/json" },
        complete: response.complete ?? true,
        destroy: () => { destroyed.push(true); },
      });
      return Object.assign(req, {
        end(body: string) {
          requests.push({ options, body });
          if (response.stalled) return;
          callback(res as unknown as IncomingMessage);
          for (const chunk of response.chunks ?? [Buffer.from(JSON.stringify([candidate]))]) {
            if (destroyed.length) break;
            res.emit("data", chunk);
          }
          if (!destroyed.length) res.emit("end");
        },
      }) as unknown as ClientRequest;
    },
  };
  return { deps, requests, resolved, destroyed };
}

test("IP guard rejects local, special-use, malformed, and IPv6 addresses", () => {
  for (const ip of ["0.0.0.0", "10.0.0.1", "100.64.0.1", "127.0.0.1", "169.254.169.254",
    "172.31.0.1", "192.0.0.1", "192.0.2.1", "192.168.1.1", "192.88.99.1", "198.18.0.1",
    "198.51.100.1", "203.0.113.1", "224.1.2.3", "255.255.255.255", "::1", "::ffff:8.8.8.8", "8.8.8.999"])
    assert.equal(isAllowedProviderAddress(ip), false, ip);
  assert.equal(isAllowedProviderAddress("8.8.8.8"), true);
});

test("unsafe endpoint and product origin configurations are rejected", () => {
  for (const endpoint of ["http://example.com", "https://127.0.0.1", "https://[::1]", "https://x.local",
    "https://api.example.invalid/?token=x", "https://api.example.invalid/#x", "https://user:pass@example.com",
    "https://api.example.invalid:8443", "https://api.example.invalid."])
    assert.throws(() => createApprovedJsonProvider({ ...config, endpoint }), endpoint);
  assert.throws(() => createApprovedJsonProvider({ ...config, origins: ["https://shop.example.invalid/path"] }));
  assert.throws(() => createApprovedJsonProvider({ ...config, origins: [] }));
});

test("direct calls reject unapproved policy, URL and name search before DNS", async () => {
  const f = fixture();
  const blocked = createApprovedJsonProvider({ ...config, source: { ...source, permissions: { ...source.permissions, display: "unknown" } } }, f.deps);
  await assert.rejects(blocked.search({ kind: "url", url }));
  const provider = createApprovedJsonProvider({ ...config, supportsNameSearch: false }, f.deps);
  for (const invalid of ["https://other.example.invalid/denim", url + "?token=secret", "http://shop.example.invalid/denim"])
    await assert.rejects(provider.search({ kind: "url", url: invalid }));
  await assert.rejects(provider.search({ kind: "name", text: "Denim" }));
  assert.deepEqual(f.resolved, []);
  assert.deepEqual(f.requests, []);
});

test("mixed public/private or empty DNS responses cannot connect", async () => {
  for (const addresses of [[], ["8.8.8.8", "127.0.0.1"], ["169.254.169.254"]]) {
    const f = fixture({}, addresses);
    await assert.rejects(createApprovedJsonProvider(config, f.deps).search({ kind: "url", url }));
    assert.equal(f.requests.length, 0);
  }
});

test("approved provider pins IP and preserves TLS and Host; lookup still requires confirmation", async () => {
  const f = fixture();
  const provider = createApprovedJsonProvider(config, f.deps);
  const result = await lookupWithPilot(url, () => [], [provider]);
  assert.equal(result.status, "confirmation_required");
  assert.equal(result.candidates[0].comparisonEligible, false);
  assert.deepEqual(f.resolved, ["api.example.invalid"]);
  const { options, body } = f.requests[0];
  assert.equal(options.hostname, "8.8.8.8");
  assert.equal(options.servername, "api.example.invalid");
  assert.equal(options.rejectUnauthorized, true);
  assert.equal(options.agent, false);
  assert.equal(options.path, "/lookup");
  assert.equal((options.headers as Record<string, string>).host, "api.example.invalid");
  assert.deepEqual(JSON.parse(body), { kind: "url", url });
});

test("redirect, HTTP error, wrong media, compression, invalid or oversized body fail closed", async () => {
  const responses: FakeResponse[] = [
    { status: 302, headers: { location: "https://127.0.0.1" } },
    { status: 500 },
    { headers: { "content-type": "text/html" } },
    { headers: { "content-type": "application/json", "content-encoding": "gzip" } },
    { headers: { "content-type": "application/json", "content-length": "262145" } },
    { chunks: [Buffer.alloc(262145)] },
    { chunks: [Buffer.from("{")] },
    { chunks: [Buffer.from([0xff])] },
    { complete: false },
    { headers: { "content-type": "application/json", "content-length": "1" } },
  ];
  for (const response of responses) {
    const f = fixture(response);
    const result = await lookupWithPilot(url, () => [], [createApprovedJsonProvider(config, f.deps)]);
    assert.equal(result.status, "source_failed");
    assert.equal(f.requests.length, 1);
  }
});

test("stalled DNS reaches absolute deadline without connecting", async () => {
  const f = fixture();
  const provider = createApprovedJsonProvider(config, { ...f.deps, resolve: () => new Promise(() => {}) });
  await assert.rejects(provider.search({ kind: "url", url }), /deadline/);
  assert.equal(f.requests.length, 0);
});

test("stalled HTTPS response aborts at the absolute deadline", async () => {
  const f = fixture({ stalled: true });
  await assert.rejects(createApprovedJsonProvider(config, f.deps).search({ kind: "url", url }), /deadline/);
  assert.equal(f.requests.length, 1);
  assert.equal(f.requests[0].options.signal?.aborted, true);
});

const tableConfig = { ...config, tableEndpoint: "https://api.example.invalid/size-table" };
const selection = { candidateId: candidate.id, sourceId: source.id, purchasedSize: "27" };
const envelope = {
  sourceId: source.id, candidateId: candidate.id, productUrl: url, category: "pants",
  unit: "cm", protocolVersion: measurementProtocolVersion, measurementKind: "garment",
  retrievedAt: "2026-12-20T01:00:00Z", tableVersion: "1",
  table: "SIZE,허리단면,엉덩이단면,허벅지단면\n27,35,48,30",
};

function tableFixture(raw: unknown = envelope, response: FakeResponse = {}) {
  const discovery = fixture();
  const review = fixture({ chunks: [Buffer.from(JSON.stringify(raw))], ...response });
  const deps = {
    resolve: discovery.deps.resolve,
    send: (options: RequestOptions, callback: (res: IncomingMessage) => void) =>
      (options.path === "/lookup" ? discovery : review).deps.send(options, callback),
  };
  return { discovery, review, deps };
}

test("approved lookup to chosen size to table review uses the same bounded transport", async () => {
  const f = tableFixture();
  const provider = createApprovedSizeTableProvider(tableConfig, f.deps);
  const result = await lookupWithPilot(url, () => [], [provider]);
  assert.equal(f.review.requests.length, 0);
  const reviewed = await provider.reviewSize(result, selection);
  assert.ok(reviewed.ok);
  assert.deepEqual(reviewed.review.selectedSize, { sizeLabel: "27", measurementsCm: { waist: 35, hip: 48, thigh: 30 } });
  assert.equal(reviewed.review.verificationStatus, "unverified");
  assert.equal(reviewed.review.comparisonEligible, false);
  assert.equal(f.review.requests.length, 1);
  const req = f.review.requests[0];
  assert.equal(req.options.path, "/size-table");
  assert.equal(req.options.hostname, "8.8.8.8");
  assert.deepEqual(JSON.parse(req.body), { candidateId: "d-1", productUrl: url });
});

test("table endpoint must be explicit HTTPS on the discovery API origin", () => {
  for (const tableEndpoint of ["https://other.example.invalid/table", "http://api.example.invalid/table",
    "https://api.example.invalid/table?token=x", "https://127.0.0.1/table"])
    assert.throws(() => createApprovedSizeTableProvider({ ...tableConfig, tableEndpoint }));
});

test("invalid candidate, unavailable size, duplicate candidate and mismatched source never request table", async () => {
  const f = tableFixture();
  const provider = createApprovedSizeTableProvider(tableConfig, f.deps);
  const result = await lookupWithPilot(url, () => [], [provider]);
  assert.deepEqual(await provider.reviewSize(result, { ...selection, purchasedSize: "28" }), { ok: false, reason: "size_unavailable" });
  assert.deepEqual(await provider.reviewSize(result, { ...selection, sourceId: "other" }), { ok: false, reason: "candidate_unconfirmed" });
  assert.deepEqual(await provider.reviewSize({ status: "confirmation_required", candidates: [...result.candidates, ...result.candidates] }, selection), { ok: false, reason: "candidate_unconfirmed" });
  const other = { ...result.candidates[0], sourceId: "other" };
  assert.deepEqual(await provider.reviewSize({ status: "confirmation_required", candidates: [other] }, { ...selection, sourceId: "other" }), { ok: false, reason: "source_mismatch" });
  assert.equal(f.review.requests.length, 0);
  assert.equal(f.discovery.resolved.length, 1);
});

test("unsupported or unapproved product URLs do not reach table endpoint", async () => {
  const f = tableFixture();
  const provider = createApprovedSizeTableProvider(tableConfig, f.deps);
  const result = await lookupWithPilot(url, () => [], [provider]);
  const discovered = result.candidates[0];
  for (const changed of [{ ...discovered, url: "https://unapproved.example.invalid/denim" },
    { ...discovered, url: url + "?secret=private" }, { ...discovered, origin: "internal" as const }]) {
    assert.deepEqual(await provider.reviewSize({ status: "confirmation_required", candidates: [changed] }, selection), { ok: false, reason: "source_mismatch" });
  }
  const shirt = { ...discovered, category: "short_sleeve_tshirt" as const };
  assert.deepEqual(await provider.reviewSize({ status: "confirmation_required", candidates: [shirt] }, selection), { ok: false, reason: "unsupported_category" });
  assert.equal(f.review.requests.length, 0);
});

test("lookup permission revoked before or during table DNS blocks the table request", async () => {
  const permissions: Record<keyof ProductSource["permissions"], PermissionStatus> = { ...source.permissions };
  const f = tableFixture();
  const provider = createApprovedSizeTableProvider({ ...tableConfig, source: { ...source, permissions } }, f.deps);
  const result = await lookupWithPilot(url, () => [], [provider]);
  permissions.display = "denied";
  assert.deepEqual(await provider.reviewSize(result, selection), { ok: false, reason: "permission_required" });
  permissions.display = "allowed";
  const revokeOnDns = createApprovedSizeTableProvider({ ...tableConfig, source: { ...source, permissions } }, {
    ...f.deps, resolve: async () => { permissions.lookup = "denied"; return ["8.8.8.8"]; },
  });
  assert.deepEqual(await revokeOnDns.reviewSize(result, selection), { ok: false, reason: "permission_required" });
  assert.equal(f.review.requests.length, 0);
});

test("table version, wrong model and ambiguous headers cannot be promoted by API response", async () => {
  for (const [raw, reason] of [
    [{ ...envelope, candidateId: "other" }, "source_mismatch"],
    [{ ...envelope, tableVersion: "" }, "invalid_table_metadata"],
    [{ ...envelope, table: envelope.table.replace("허리단면", "허리둘레"), comparisonEligible: true }, "invalid_table"],
  ] as const) {
    const f = tableFixture(raw);
    const provider = createApprovedSizeTableProvider(tableConfig, f.deps);
    const result = await lookupWithPilot(url, () => [], [provider]);
    assert.deepEqual(await provider.reviewSize(result, selection), { ok: false, reason });
  }
});

test("table transport failures give recoverable source_failed result without measurements", async () => {
  const f = tableFixture(envelope, { status: 302 });
  const provider = createApprovedSizeTableProvider(tableConfig, f.deps);
  const result = await lookupWithPilot(url, () => [], [provider]);
  assert.deepEqual(await provider.reviewSize(result, selection), { ok: false, reason: "source_failed" });
  assert.equal(f.review.requests.length, 1);
});

test("external lookup disabled without explicit policy, supports exact approved origins",async()=>{
  assert.equal(configuredSource(undefined),null);
  assert.equal(configuredSource("{"),null);
  assert.equal(configuredSource(JSON.stringify({...tableConfig,source:{...source,permissionEvidence:""}})),null);
  assert.ok(configuredSource(JSON.stringify(tableConfig)));
  const f=tableFixture();
  const service=externalService(createApprovedSizeTableProvider(tableConfig,f.deps));
  assert.equal((await service({mode:"availability"}) as {status:string}).status,"available");
  assert.deepEqual(await service({mode:"search",query:"https://other.example.invalid/pants"}),{status:"unsupported"});
  for(const query of [url+"?private=1",url+"#session","user@example.invalid","http://example.invalid"]){
    assert.deepEqual(await service({mode:"search",query}),{status:"invalid_query"});
  }
  assert.equal(f.discovery.requests.length,0);
});

test("concurrent searches and reviews share calls, expired tickets cannot fetch a table",async()=>{
  let time=1;
  const f=tableFixture();
  const service=externalService(createApprovedSizeTableProvider(tableConfig,f.deps),()=>time);
  const search=()=>service({mode:"search",query:"Example Denim"});
  const [first,second]=await Promise.all([search(),search()]);
  assert.deepEqual(first,second);
  assert.equal(f.discovery.requests.length,1);
  const ticket=(first as {items:{ticket:string}[]}).items[0].ticket;
  const review={mode:"review",ticket,size:"27"};
  assert.deepEqual(await service({...review,source}),{status:"invalid_query"});
  assert.deepEqual(await service({...review,size:"28"}),{status:"invalid_query"});
  assert.equal(f.review.requests.length,0);
  const [a,b]=await Promise.all([service(review),service(review)]);
  assert.deepEqual(a,b);
  assert.deepEqual(a,{status:"preview",selectedSize:{sizeLabel:"27",measurementsCm:{waist:35,hip:48,thigh:30}},
    originalUnit:"cm",tableVersion:"1",retrievedAt:envelope.retrievedAt,comparisonEligible:false});
  assert.equal(f.review.requests.length,1);
  time+=120000;
  assert.deepEqual(await service(review),{status:"expired"});
  assert.equal(f.review.requests.length,1);
});

test("provider table mismatch never publishes measurements and failures can retry",async()=>{
  const f=tableFixture({...envelope,productUrl:url+"/other"});
  const service=externalService(createApprovedSizeTableProvider(tableConfig,f.deps));
  const result=await service({mode:"search",query:url}) as {items:{ticket:string}[]};
  const review={mode:"review",ticket:result.items[0].ticket,size:"27"};
  assert.deepEqual(await service(review),{status:"unconfirmed"});
  assert.deepEqual(await service(review),{status:"unconfirmed"});
  assert.equal(f.review.requests.length,2);
});

test("external HTTP rejects cross-origin, non-JSON and oversized inputs, no cached responses",async()=>{
  const service=externalService(null);
  const send=(body:string,origin="https://app.example.invalid",type="application/json")=>handleExternal(
    new Request("https://app.example.invalid/api/external-fit",{method:"POST",headers:{origin,"content-type":type},body}),service);
  assert.equal((await send("{}","https://other.example.invalid")).status,403);
  assert.equal((await send("{}",undefined,"text/plain")).status,415);
  assert.equal((await send("아".repeat(2000))).status,413);
  assert.equal((await send("{")).status,400);
  const result=await send('{"mode":"availability"}');
  assert.equal(result.headers.get("cache-control"),"private, no-store");
  assert.deepEqual(await result.json(),{status:"unconfigured"});
});

test("same origin follows incoming host when Next uses localhost internally",async()=>{
  for(const [origin,site,expected] of [
    ["http://127.0.0.1:3000","same-origin",200],
    ["http://localhost:3000","same-origin",403],
    ["http://127.0.0.1:3000","cross-site",403],
  ] as const){
    const req=new Request("http://localhost:3000/api/external-fit",{method:"POST",body:'{"mode":"availability"}',
      headers:{"content-type":"application/json",host:"127.0.0.1:3000",origin,"sec-fetch-site":site}});
    assert.equal((await handleExternal(req,externalService(null))).status,expected);
  }
});

test("shop discovery and review forward only the shop product ID on the approved origin",async()=>{
  const address="https://www.morvern.co.kr/shop_view/?idx=98765432";
  const discovery=fixture({chunks:[Buffer.from(JSON.stringify([{...candidate,url:address}]))]});
  const table=fixture({chunks:[Buffer.from(JSON.stringify({...envelope,productUrl:address}))]});
  const cfg={...tableConfig,origins:["https://www.morvern.co.kr"]};
  const provider=createApprovedSizeTableProvider(cfg,{
    resolve:discovery.deps.resolve,
    send:(options,callback)=>(options.path==="/lookup"?discovery:table).deps.send(options,callback),
  });
  const service=externalService(provider);
  const search=(query:string)=>service({mode:"search",query});
  assert.deepEqual(await search(address.split("?")[0]),{status:"invalid_query"});
  assert.deepEqual(await search(address+"&idx=123"),{status:"invalid_query"});
  assert.deepEqual(await search(address.replace("www.","")),{status:"unsupported"});
  assert.equal(discovery.requests.length,0);
  const found=await search(address+"&utm_source=secret#private") as {items:{ticket:string;url:string}[]};
  assert.equal(found.items[0].url,address);
  assert.deepEqual(JSON.parse(discovery.requests[0].body),{kind:"url",url:address});
  const result=await service({mode:"review",ticket:found.items[0].ticket,size:"27"}) as {status:string};
  assert.equal(result.status,"preview");
  assert.deepEqual(JSON.parse(table.requests[0].body),{candidateId:candidate.id,productUrl:address});
  assert.deepEqual(await search(address+"1"),{status:"source_failed"});
  assert.throws(()=>createApprovedSizeTableProvider({...cfg,endpoint:address,tableEndpoint:address}));
});
