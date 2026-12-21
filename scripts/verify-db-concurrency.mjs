// Disposable, native PostgreSQL test. Synthetic auth roles/claims, not GoTrue.
// Pass an externally installed embedded-postgres entry point; never a DB URL.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";

if (!process.argv[2]) throw Error("Specify the embedded-postgres module entry point.");
const { default: EmbeddedPostgres } = await import(pathToFileURL(resolve(process.argv[2])).href);
const directory = await mkdtemp(join(tmpdir(), "fitmatch-concurrency-"));
const listener = createServer();
await new Promise((done, fail) => {
  listener.once("error", fail);
  listener.listen(0, "127.0.0.1", done);
});
const port = listener.address().port;
await new Promise(done => listener.close(done));

const cluster = new EmbeddedPostgres({
  databaseDir: join(directory, "db"),
  port, user: "postgres", password: randomBytes(24).toString("hex"),
  persistent: false, autoRehydrateSymlinks: true, authMethod: "scram-sha-256",
  initdbFlags: ["--encoding=UTF8", "--locale=C"],
  postgresFlags: ["-h", "127.0.0.1", "-c", "unix_socket_directories="],
  onLog: message => console.log(message.trim()), onError: message => console.error(message),
});
const clients = [];
let started = false;
const userA = "13000000-0000-0000-0000-000000000001";
const userB = "13000000-0000-0000-0000-000000000002";
const org = "23000000-0000-0000-0000-000000000001";

async function connect() {
  const client = cluster.getPgClient("postgres", "127.0.0.1");
  await client.connect();
  clients.push(client);
  await client.query("set statement_timeout = '10s'");
  return client;
}

async function beginAs(client, id) {
  await client.query("begin; set local role authenticated");
  await client.query("select set_config('request.jwt.claim.sub', $1, true)", [id]);
}

const item = (text = "Fixture jeans", id = "same") => [{
  legacy_key: "my-fit-v1", legacy_id: id, input_kind: "name",
  input_text: text, purchased_size_label: "27",
}];
const feed = [{
  product_id: "one", brand: "Fixture", name: "Denim", audience: "women",
  pants_type: "denim", product_url: null,
  sizes: [{ size_label: "27", price_krw: 59000,
    measurements: { waist: 35, hip: 46, thigh: 29, rise: 29, hem: 21, length: 99 } }],
}];
const importItem = (client, items) => client.query(
  "select * from fitmatch.import_wardrobe_metadata($1::jsonb, true)", [JSON.stringify(items)]);
const submit = client => client.query(
  "select * from fitmatch.submit_seller_feed_draft($1, 'fixture', $2::jsonb, true)",
  [org, JSON.stringify(feed)]);

// Attach rejection handler immediately while deliberately holding another transaction.
const pending = promise => promise.then(value => ({ value }), error => ({ error }));
async function blocked(admin, client) {
  for (let i = 0; i < 100; i++) {
    const { rows } = await admin.query(
      "select wait_event_type from pg_stat_activity where pid = $1", [client.processID]);
    if (rows[0]?.wait_event_type === "Lock") return;
    await delay(30);
  }
  throw Error("Expected independent session to block on a database lock.");
}
function row(result) {
  assert.equal(result.rows.length, 1);
  return result.rows[0];
}

try {
  await cluster.initialise();
  await cluster.start();
  started = true;
  const admin = await connect();
  console.log(row(await admin.query("select version()")).version);
  await admin.query(`
    create role anon nologin; create role authenticated nologin;
    create role service_role nologin bypassrls;
    create schema auth;
    create table auth.users(id uuid primary key, email text);
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
    $$;
    grant usage on schema auth to public;
  `);
  const migrations = new URL("../supabase/migrations/", import.meta.url);
  for (const file of (await readdir(migrations)).filter(f => f.endsWith(".sql")).sort()) {
    await admin.query(await readFile(new URL(file, migrations), "utf8"));
    console.log("migration:", file);
  }
  await admin.query("insert into auth.users values ($1, 'a@example.invalid'), ($2, 'b@example.invalid')", [userA, userB]);
  await admin.query("insert into fitmatch.seller_organizations(id,name,feed_key) values ($1,'Fixture','fixture')", [org]);
  await admin.query("insert into fitmatch.seller_memberships values ($1,$2,'owner'),($1,$3,'editor')", [org,userA,userB]);
  const a = await connect(), b = await connect(), c = await connect();
  assert.equal(new Set([a.processID, b.processID, c.processID]).size, 3);

  await beginAs(a, userA);
  const first = row(await importItem(a, item()));
  assert.equal(first.result, "inserted");
  await beginAs(b, userA);
  const duplicate = pending(importItem(b, item()));
  await blocked(admin, b);
  await beginAs(c, userB);
  const own = row(await importItem(c, item()));
  assert.equal(own.result, "inserted");
  assert.notEqual(own.wardrobe_item_id, first.wardrobe_item_id);
  assert.equal(row(await c.query("select count(*)::int as n from fitmatch.wardrobe_items")).n, 1);
  assert.equal((await c.query("delete from fitmatch.wardrobe_items where id=$1", [first.wardrobe_item_id])).rowCount, 0);
  await c.query("commit");
  await a.query("commit");
  const retry = await duplicate;
  assert.ifError(retry.error);
  assert.equal(row(retry.value).result, "unchanged");
  assert.equal(row(retry.value).wardrobe_item_id, first.wardrobe_item_id);
  await b.query("commit");
  assert.equal(row(await admin.query("select count(*)::int as n from fitmatch.wardrobe_items")).n, 2);
  console.log("PASS same-owner concurrent retry; different-owner isolation while blocked");

  await beginAs(a, userA);
  const original = row(await importItem(a, item("Original", "conflict")));
  await beginAs(b, userA);
  const conflict = pending(importItem(b, item("Changed", "conflict")));
  await blocked(admin, b);
  await a.query("commit");
  const changed = await conflict;
  assert.ifError(changed.error);
  assert.equal(row(changed.value).result, "conflict");
  assert.equal(row(await b.query("select input_text from fitmatch.wardrobe_items where id=$1", [original.wardrobe_item_id])).input_text, "Original");
  await b.query("commit");
  console.log("PASS concurrent conflicting import preserves original");

  await beginAs(a, userA);
  const rolledBack = row(await importItem(a, item("Rollback", "rollback")));
  await beginAs(b, userA);
  const afterRollback = pending(importItem(b, item("Rollback", "rollback")));
  await blocked(admin, b);
  await a.query("rollback");
  const recovered = await afterRollback;
  assert.ifError(recovered.error);
  assert.equal(row(recovered.value).result, "inserted");
  assert.notEqual(row(recovered.value).wardrobe_item_id, rolledBack.wardrobe_item_id);
  await b.query("commit");
  console.log("PASS blocked retry inserts after first transaction rolls back");

  await beginAs(a, userA);
  const originalDraft = row(await submit(a));
  assert.equal(originalDraft.result, "inserted");
  await beginAs(b, userB);
  const draftRetry = pending(submit(b));
  await blocked(admin, b);
  await a.query("commit");
  const second = await draftRetry;
  assert.ifError(second.error);
  assert.equal(row(second.value).result, "unchanged");
  assert.equal(row(second.value).draft_id, originalDraft.draft_id);
  await b.query("commit");
  assert.equal(row(await admin.query("select count(*)::int as n from fitmatch.seller_drafts")).n, 1);
  assert.equal(row(await admin.query("select count(*)::int as n from fitmatch.size_publications")).n, 0);
  console.log("PASS concurrent seller retry creates one private draft, no publication");

  await admin.query("begin");
  await admin.query("update fitmatch.seller_memberships set role='viewer' where organization_id=$1 and user_id=$2", [org,userB]);
  await beginAs(b, userB);
  const revoked = pending(submit(b));
  await blocked(admin, b);
  await admin.query("commit");
  const denied = await revoked;
  assert.equal(denied.error?.code, "42501");
  await b.query("rollback");
  assert.equal(row(await admin.query("select count(*)::int as n from fitmatch.seller_drafts")).n, 1);
  console.log("PASS concurrent membership downgrade denies submission");

  await admin.query("begin");
  await admin.query("update fitmatch.seller_organizations set feed_key=null where id=$1", [org]);
  await beginAs(a, userA);
  const feedRevoked = pending(submit(a));
  await blocked(admin, a);
  await admin.query("commit");
  const feedDenied = await feedRevoked;
  assert.equal(feedDenied.error?.code, "42501");
  await a.query("rollback");
  assert.equal(row(await admin.query("select count(*)::int as n from fitmatch.seller_drafts")).n, 1);
  console.log("PASS concurrent feed-key revocation denies submission");

  // Publication uses only synthetic, pre-approved fixtures.
  const size = "33000000-0000-0000-0000-000000000001";
  const source = "34000000-0000-0000-0000-000000000001";
  const set1 = "35000000-0000-0000-0000-000000000001";
  const set2 = "35000000-0000-0000-0000-000000000002";
  const binding1 = "36000000-0000-0000-0000-000000000001";
  const binding2 = "36000000-0000-0000-0000-000000000002";
  await admin.query(`
    insert into fitmatch.brands(id,name) values ('31000000-0000-0000-0000-000000000001','Fixture brand');
    insert into fitmatch.products(id,brand_id,category,model_name,publication_state) values
      ('32000000-0000-0000-0000-000000000001','31000000-0000-0000-0000-000000000001','pants','Fixture denim','published');
    insert into fitmatch.product_variants(id,product_id,category,variant_key) values
      ('32100000-0000-0000-0000-000000000001','32000000-0000-0000-0000-000000000001','pants','blue');
  `);
  await admin.query("insert into fitmatch.product_sizes(id,variant_id,category,size_key,size_label) values ($1,'32100000-0000-0000-0000-000000000001','pants','27','27')", [size]);
  await admin.query("insert into fitmatch.sources(id,provider,kind,verification_status,store_permission,reuse_permission,display_permission,permission_evidence,checked_at) values ($1,'Fixture','external_lookup','verified','allowed','allowed','allowed','synthetic only',now())", [source]);
  for (const [set, binding, version] of [[set1,binding1,"v1"], [set2,binding2,"v2"]]) {
    await admin.query("insert into fitmatch.measurement_sets(id,size_id,category,source_id,candidate_id,product_url,table_version,protocol_version,original_unit,retrieved_at,verification_status) values ($1,$2,'pants',$3,'fixture','https://example.invalid/denim',$4,'garment-v1','cm',now(),'verified')", [set,size,source,version]);
    await admin.query(`
      insert into fitmatch.measurement_values(measurement_set_id,category,protocol_version,measurement_key,method,raw_label,raw_unit,raw_value)
      select $1,'pants','garment-v1',key,method,key,'cm',value from
        (values ('waist_flat_width','flat_width',35),('hip_flat_width','flat_width',46),
          ('thigh_flat_width','flat_width',29),('hem_flat_width','flat_width',21),
          ('rise','linear_length',29),('pants_length','linear_length',99)) v(key,method,value)
    `, [set]);
    await admin.query("insert into fitmatch.verified_bindings(id,measurement_set_id,evidence) values ($1,$2,'fixture')", [binding,set]);
  }
  const publish = (client, binding, expected = null) => client.query(
    "select fitmatch.publish_size($1,$2,$3,'fixture',true) as result", [size,binding,expected]);
  const beginService = client => client.query("begin; set local role service_role");
  await beginService(a);
  assert.equal(row(await publish(a,binding1)).result,"published");
  await beginService(b);
  const competing = pending(publish(b,binding2));
  await blocked(admin,b);
  await beginService(c);
  const mutating = pending(c.query("update fitmatch.measurement_values set raw_value=36 where measurement_set_id=$1 and measurement_key='waist_flat_width'", [set1]));
  await blocked(admin,c);
  await a.query("commit");
  const lost = await competing;
  assert.ifError(lost.error);
  assert.equal(row(lost.value).result,"conflict");
  await b.query("commit");
  const immutable = await mutating;
  assert.equal(immutable.error?.code,"55000");
  await c.query("rollback");
  assert.equal(row(await admin.query("select count(*)::int as n from fitmatch.size_publication_events")).n,1);
  assert.equal(row(await admin.query("select count(*)::int as n from fitmatch.recommendation_rows")).n,6);
  console.log("PASS competing publication cannot replace current version");
  console.log("PASS write waiting on publication cannot mutate sealed measurements");

  await admin.query("begin");
  await admin.query("update fitmatch.sources set display_permission='denied' where id=$1", [source]);
  await beginService(b);
  const afterRevocation = pending(publish(b,binding2,binding1));
  await blocked(admin,b);
  await admin.query("commit");
  const blockedPublication = await afterRevocation;
  assert.equal(blockedPublication.error?.code,"42501");
  await b.query("rollback");
  assert.equal(row(await admin.query("select count(*)::int as n from fitmatch.recommendation_rows")).n,0);
  assert.equal(row(await admin.query("select count(*)::int as n from fitmatch.size_publication_events")).n,1);
  console.log("PASS publication waiting on source permission revocation is denied");

  // Public invoker bridge preserves owner isolation without exposing private schema.
  await beginAs(a,userA);
  const rpcArgs=[JSON.stringify(item("Account RPC fixture","account-rpc"))];
  const rpcSaved=row(await a.query("select * from public.fitmatch_import_wardrobe($1::jsonb,true)",rpcArgs));
  assert.equal(rpcSaved.result,"inserted");
  assert.ok((await a.query("select * from public.fitmatch_list_wardrobe(0)")).rows.some(x=>x.id===rpcSaved.wardrobe_item_id));
  await a.query("commit");
  await beginAs(b,userB);
  assert.ok(!(await b.query("select * from public.fitmatch_list_wardrobe(0)")).rows.some(x=>x.id===rpcSaved.wardrobe_item_id));
  assert.equal(row(await b.query("select public.fitmatch_delete_wardrobe($1) as deleted",[rpcSaved.wardrobe_item_id])).deleted,false);
  await b.query("commit");
  await beginAs(a,userA);
  assert.equal(row(await a.query("select public.fitmatch_delete_wardrobe($1) as deleted",[rpcSaved.wardrobe_item_id])).deleted,true);
  assert.equal(row(await a.query("select * from public.fitmatch_import_wardrobe($1::jsonb,true)",rpcArgs)).result,"deleted");
  await a.query("commit");
  await c.query("begin; set local role anon");
  await assert.rejects(c.query("select * from public.fitmatch_list_wardrobe(0)"),{code:"42501"});
  await c.query("rollback");
  console.log("PASS public account RPC: owner read/delete isolation, retry tombstone, anonymous denial");

  await beginAs(a,userA);
  const firstRef=row(await a.query("select * from public.fitmatch_import_wardrobe($1::jsonb,true)",[JSON.stringify(item("Reference A","ref-a"))])).wardrobe_item_id;
  const secondRef=row(await a.query("select * from public.fitmatch_import_wardrobe($1::jsonb,true)",[JSON.stringify(item("Reference B","ref-b"))])).wardrobe_item_id;
  await a.query("commit");
  const cm=JSON.stringify({waist:35,hip:47,length:99});
  const saveRef=(client,id)=>client.query("select public.fitmatch_save_personal_reference($1,$2::jsonb,true) as saved",[id,cm]);
  await beginAs(a,userA);
  assert.equal(row(await saveRef(a,firstRef)).saved,true);
  await beginAs(b,userA);
  const secondSave=pending(saveRef(b,secondRef));
  await blocked(admin,b);
  await a.query("commit");
  const secondResult=await secondSave;
  assert.ifError(secondResult.error);
  assert.equal(row(secondResult.value).saved,true);
  await b.query("commit");
  await beginAs(a,userA);
  assert.equal(row(await a.query("select * from public.fitmatch_get_personal_reference(null)")).wardrobe_item_id,secondRef);
  assert.equal(row(await a.query("select * from public.fitmatch_get_personal_reference($1)",[firstRef])).is_active,false);
  await a.query("commit");
  await beginAs(c,userB);
  assert.equal((await c.query("select * from public.fitmatch_get_personal_reference($1)",[firstRef])).rowCount,0);
  assert.equal(row(await c.query("select public.fitmatch_remove_personal_reference($1) as removed",[secondRef])).removed,false);
  await c.query("commit");
  console.log("PASS concurrent personal reference saves preserve a single active reference and owner isolation");

} finally {
  // Close every session even on a failed assertion; no persistent fixture data.
  await Promise.allSettled(clients.map(client => client.end()));
  if (started) await cluster.stop();
  await rm(directory, { recursive: true, force: true });
}
