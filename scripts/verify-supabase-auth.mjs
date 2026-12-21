// Runs against the disposable local Supabase CLI stack only; no remote URL or key input.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";

const status = JSON.parse(execFileSync("supabase", ["status", "-o", "json"], { encoding: "utf8" }));
const api = new URL(status.API_URL);
assert.equal(api.protocol, "http:");
assert.ok(["127.0.0.1", "localhost"].includes(api.hostname), "local CLI API only");
assert.equal(api.port, "54321");
assert.equal(api.pathname, "/");
assert.equal(api.username + api.password + api.search + api.hash, "");
const key = status.PUBLISHABLE_KEY || status.ANON_KEY;
assert.ok(typeof key === "string" && key.length > 0, "local public key missing");

async function request(path, { method = "GET", token, body, profile } = {}) {
  const response = await fetch(new URL(path, api), {
    method, redirect: "error", signal: AbortSignal.timeout(15000),
    headers: {
      apikey: key,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(profile ? { "Accept-Profile": profile } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: response.status, data: await response.json() };
}
function ok(result, label) {
  assert.ok(result.status >= 200 && result.status < 300, `${label}: HTTP ${result.status}`);
  return result.data;
}

async function createAndLogin() {
  const body = { email: `fitmatch-${randomUUID()}@example.invalid`, password: randomBytes(24).toString("hex") };
  ok(await request("/auth/v1/signup", { method: "POST", body }), "signup");
  const session = ok(await request("/auth/v1/token?grant_type=password", { method: "POST", body }), "login");
  assert.equal(typeof session.access_token, "string");
  const user = ok(await request("/auth/v1/user", { token: session.access_token }), "verified user");
  assert.equal(user.id, session.user.id);
  assert.equal(user.email, body.email);
  return { id: user.id, token: session.access_token };
}

const a = await createAndLogin();
const b = await createAndLogin();
assert.notEqual(a.id, b.id);
console.log("PASS local signup/login and independently verified auth identities");

const invalid = await request("/auth/v1/user", { token: "not-a-valid-session" });
assert.ok([401, 403].includes(invalid.status), "invalid bearer must be rejected");
console.log("PASS invalid bearer rejected");

for (const token of [undefined, a.token, b.token]) {
  const hidden = await request("/rest/v1/wardrobe_items?select=id", { token, profile: "fitmatch" });
  assert.equal(hidden.status, 406, "private schema must not be exposed through the Data API");
  assert.equal(hidden.data.code, "PGRST106");
}
console.log("PASS private fitmatch schema hidden from anon and both authenticated sessions");
