// Disposable native PostgreSQL + production Next HTTP integration.
// node --import ./scripts/register-test-hooks.mjs scripts/verify-recommendation-api.mjs /path/to/embedded-postgres/dist/index.js
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL, fileURLToPath } from "node:url";
import pg from "pg";
import { sampleModels } from "../lib/pants/catalog.ts";
import { verifyServerUi } from "./verify-server-ui.mjs";
import { createSearchInput, searchProducts } from "../lib/product-search.ts";

if (!process.argv[2]) throw Error("Specify the embedded-postgres entry point.");
const { default: EmbeddedPostgres } = await import(pathToFileURL(resolve(process.argv[2])).href);
const dir = await mkdtemp(join(tmpdir(),"fitmatch-api-"));
async function freePort() {
  const server = createServer();
  await new Promise((done,fail) => {server.once("error",fail);server.listen(0,"127.0.0.1",done);});
  const port = server.address().port;
  await new Promise(done=>server.close(done));
  return port;
}
const dbPort = await freePort();
const cluster = new EmbeddedPostgres({
  databaseDir:join(dir,"db"),port:dbPort,user:"postgres",password:randomBytes(24).toString("hex"),
  persistent:false,autoRehydrateSymlinks:true,authMethod:"scram-sha-256",
  initdbFlags:["--encoding=UTF8","--locale=C"],postgresFlags:["-h","127.0.0.1","-c","unix_socket_directories="],
  onLog:()=>{},onError:message=>console.error(message),
});
let admin, reader, child, started=false, url;
const root = fileURLToPath(new URL("..",import.meta.url));
const model = sampleModels.find(item=>item.name==="Basic Straight Denim");
const reference = sampleModels.find(item=>item.name==="데일리 팬츠").options[0].measurements;
const mapping = {waist:"waist_flat_width",hip:"hip_flat_width",thigh:"thigh_flat_width",
  rise:"rise",hem:"hem_flat_width",length:"pants_length"};

async function startApp(connectionString) {
  const port = await freePort();
  url = `http://127.0.0.1:${port}/api/recommendations`;
  // Only the synthetic restricted reader credential is passed to Next.
  const env = {...process.env};
  delete env.FITMATCH_RECOMMENDATION_DATABASE_URL;
  if (connectionString) env.FITMATCH_RECOMMENDATION_DATABASE_URL=connectionString;
  child=spawn(process.execPath,[join(root,"node_modules/next/dist/bin/next"),"start","--hostname","127.0.0.1","--port",String(port)],
    {cwd:root,env,stdio:["ignore","pipe","pipe"]});
  child.stdout.on("data",()=>{}); child.stderr.on("data",()=>{});
  for(let i=0;i<80;i++){
    if(child.exitCode!==null) throw Error("Next server exited before ready");
    try {
      const result=await fetch(url,{signal:AbortSignal.timeout(500)});
      if(result.status===405)return;
    }catch{/* wait for startup */}
    await delay(100);
  }
  throw Error("Next server did not become ready");
}
async function stopApp() {
  if(!child)return;
  if(child.exitCode===null && child.signalCode===null){
    const exited=new Promise(done=>child.once("exit",done));
    child.kill("SIGTERM");
    await Promise.race([exited,delay(3000)]);
    if(child.exitCode===null && child.signalCode===null){child.kill("SIGKILL");await exited;}
  }
  child=undefined;
}
async function post(body,expected=200) {
  const response=await fetch(url,{method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify(body),signal:AbortSignal.timeout(8000)});
  assert.equal(response.status,expected);
  assert.equal(response.headers.get("cache-control"),"no-store");
  return response.json();
}
try {
  await cluster.initialise(); await cluster.start(); started=true;
  admin=cluster.getPgClient("postgres","127.0.0.1"); await admin.connect();
  await admin.query(`
    create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
    create schema auth; create table auth.users(id uuid primary key,email text);
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
    $$;
    grant usage on schema auth to public;
  `);
  const migrations=new URL("../supabase/migrations/",import.meta.url);
  for(const f of (await readdir(migrations)).filter(f=>f.endsWith(".sql")).sort())
    await admin.query(await readFile(new URL(f,migrations),"utf8"));
  const brand=randomUUID(),product=randomUUID(),variant=randomUUID(),source=randomUUID();
  await admin.query("insert into fitmatch.brands(id,name) values($1,$2)",[brand,model.brand]);
  await admin.query("insert into fitmatch.products(id,brand_id,category,model_name,publication_state) values($1,$2,'pants',$3,'published')",[product,brand,model.name]);
  await admin.query("insert into fitmatch.product_variants(id,product_id,category,variant_key) values($1,$2,'pants','fixture')",[variant,product]);
  await admin.query("insert into fitmatch.sources(id,provider,kind,verification_status,store_permission,reuse_permission,display_permission,permission_evidence,checked_at) values($1,'Fixture','external_lookup','verified','allowed','allowed','allowed','synthetic only',now())",[source]);
  const sizeIds=[];
  for(const [index,option] of model.options.entries()){
    // Deterministic size order matches the baseline sample order for ties.
    const sizeId=`50000000-0000-0000-0000-${String(index+1).padStart(12,"0")}`,set=randomUUID(),binding=randomUUID();
    sizeIds.push(sizeId);
    await admin.query("insert into fitmatch.product_sizes(id,variant_id,category,size_key,size_label) values($1,$2,'pants',$3,$3)",[sizeId,variant,option.sizeLabel]);
    await admin.query("insert into fitmatch.measurement_sets(id,size_id,category,source_id,candidate_id,product_url,table_version,protocol_version,original_unit,retrieved_at,verification_status) values($1,$2,'pants',$3,'fixture','https://example.invalid/denim','v1','garment-v1','cm',now(),'verified')",[set,sizeId,source]);
    for(const [key,value] of Object.entries(option.measurements))
      await admin.query("insert into fitmatch.measurement_values(measurement_set_id,category,protocol_version,measurement_key,method,raw_label,raw_unit,raw_value) values($1,'pants','garment-v1',$2,$3,$2,'cm',$4)",[set,mapping[key],["rise","length"].includes(key)?"linear_length":"flat_width",value]);
    await admin.query("insert into fitmatch.verified_bindings(id,measurement_set_id,evidence) values($1,$2,'fixture')",[binding,set]);
    assert.equal((await admin.query("select fitmatch.publish_size($1,$2,null,'fixture',true) as result",[sizeId,binding])).rows[0].result,"published");
  }
  const secret=randomBytes(24).toString("hex");
  await admin.query(`create role fitmatch_api_test login password '${secret}'; grant fitmatch_recommendation_reader to fitmatch_api_test;`);
  const connectionString=`postgresql://fitmatch_api_test:${secret}@127.0.0.1:${dbPort}/postgres?sslmode=disable`;
  reader=new pg.Client({connectionString});await reader.connect();
  assert.equal((await reader.query("select count(*)::int as n from fitmatch.read_recommendation_rows(null)")).rows[0].n,model.options.length*6);
  await assert.rejects(reader.query("select * from fitmatch.wardrobe_items"),{code:"42501"});
  await assert.rejects(reader.query("select * from fitmatch.sources"),{code:"42501"});
  await assert.rejects(reader.query("select fitmatch.publish_size($1,null,null,'forged',true)",[sizeIds[0]]),{code:"42501"});
  console.log("PASS actual restricted reader login cannot access private data or publish");
  await startApp(connectionString);
  const catalog=await post({mode:"catalog"});
  assert.equal(catalog.variants.length,1);
  assert.deepEqual(catalog.variants[0].sizes.map(s=>s.sizeId),sizeIds);
  assert.deepEqual(await post({mode:"catalog",variantId:variant}),catalog);
  const checked=await post({mode:"size_check",variantId:variant,measurementsCm:reference});
  const found=await post({mode:"search",measurementsCm:reference});
  const inputs=Object.fromEntries(Object.entries(reference).map(([k,v])=>[k,createSearchInput(String(v),"cm")]));
  const baseline=searchProducts(inputs,model.options);
  assert.equal(baseline.status,"success");
  const scores=results=>results.map(({product,score,differences})=>[product.sizeLabel,score,differences]);
  assert.deepEqual(scores(checked.results),scores(baseline.results));
  assert.deepEqual(found.results[0],checked.results[0]);
  assert.equal(checked.results[0].product.sizeLabel,"27");
  assert.equal(checked.results[0].score,96);
  console.log("PASS production HTTP catalog/search/size check matches 27 size, 96 points and all differences");
  assert.equal((await post({mode:"size_check",variantId:randomUUID(),measurementsCm:reference},404)).reason,"unknown_product");
  assert.equal((await post({mode:"search",measurementsCm:reference,rows:[]},400)).reason,"invalid_request");
  if(process.argv[3])await verifyServerUi({baseUrl:new URL(url).origin,variantId:variant,browserDirectory:process.argv[3]});
  await admin.query("update fitmatch.sources set display_permission='denied' where id=$1",[source]);
  assert.deepEqual(await post({mode:"catalog"}),{status:"success",mode:"catalog",variants:[]});
  assert.equal((await post({mode:"size_check",variantId:variant,measurementsCm:reference},404)).reason,"unknown_product");
  console.log("PASS current source revocation removes results immediately, no demo substitution");
  if(process.argv[3])await verifyServerUi({baseUrl:new URL(url).origin,variantId:variant,browserDirectory:process.argv[3],phase:"revoked"});
  await admin.query("revoke fitmatch_recommendation_reader from fitmatch_api_test");
  assert.equal((await post({mode:"catalog"},503)).reason,"catalog_unavailable");
  console.log("PASS revoked reader returns unavailable rather than leaked database details");
  await stopApp();
  await startApp();
  assert.deepEqual(await post({mode:"catalog"},503),{status:"error",reason:"catalog_unavailable"});
  console.log("PASS unconfigured deployment is disabled by default");
  if(process.argv[3])await verifyServerUi({baseUrl:new URL(url).origin,variantId:variant,browserDirectory:process.argv[3],phase:"unavailable"});
}finally{
  await stopApp();
  if(reader)await reader.end();
  if(admin)await admin.end();
  if(started)await cluster.stop();
  await rm(dir,{recursive:true,force:true});
}
