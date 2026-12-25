import assert from "node:assert/strict";
import { test } from "node:test";
import { sampleModels } from "../pants/catalog";
import { productMeasurementKeys, type MeasurementKey } from "../product-storage";
import { runRecommendation, handleRecommendationRequest, parseRecommendationRequest, recommendationRowLimit } from "./recommendation-service";
import { validateRecommendationDatabaseUrl } from "./recommendation-db-config";
import type { RecommendationRow } from "./recommendation-read";

const variant = "10000000-0000-0000-0000-000000000001";
const missing = "10000000-0000-0000-0000-000000000002";
const model = sampleModels.find(item => item.name === "Basic Straight Denim")!;
const reference = sampleModels.find(item => item.name === "데일리 팬츠")!.options[0].measurements;
const mapping: Record<MeasurementKey, string> = {
  waist:"waist_flat_width", hip:"hip_flat_width", thigh:"thigh_flat_width",
  rise:"rise", hem:"hem_flat_width", length:"pants_length",
};
const rows: RecommendationRow[] = model.options.flatMap((size,index) =>
  productMeasurementKeys.map(key => ({
    product_id:"20000000-0000-0000-0000-000000000001", variant_id:variant,
    size_id:`30000000-0000-0000-0000-00000000000${index+1}`, model_name:model.name, brand_name:model.brand,
    size_label:size.sizeLabel,color:"blue",season:null,
    measurement_set_id:`40000000-0000-0000-0000-00000000000${index+1}`,
    table_version:"v1",product_url:"https://example.invalid/denim",original_unit:"cm",protocol_version:"garment-v1",
    measurement_key:mapping[key],method:key==="rise"||key==="length"?"linear_length":"flat_width",
    raw_unit:"cm",raw_value:String(size.measurements[key]),normalized_cm:String(size.measurements[key]),
    publication_state:"published",measurement_status:"verified",source_status:"verified",store_permission:"allowed",
    reuse_permission:"allowed",display_permission:"allowed",permission_confirmed:true,
  })));
const read = async () => rows;
const search = { mode:"search", measurementsCm:reference };
const size = { mode:"size_check", variantId:variant, measurementsCm:reference };

test("server catalog and both recommendation paths share actual model shape and baseline", async () => {
  const catalog = await runRecommendation({mode:"catalog"}, read);
  assert.equal(catalog.status,"success");
  if (catalog.status !== "success" || catalog.mode !== "catalog") assert.fail();
  assert.equal(catalog.variants[0].sizes.length, model.options.length);
  assert.deepEqual(catalog.variants[0].productUrls,["https://example.invalid/denim"]);
  assert.deepEqual(await runRecommendation({mode:"catalog",variantId:variant},async id=>{assert.equal(id,variant);return rows;}),catalog);
  assert.deepEqual(await runRecommendation({mode:"catalog",variantId:missing},async()=>[]),{status:"success",mode:"catalog",variants:[]});
  const searched = await runRecommendation(search, read);
  const checked = await runRecommendation(size, read);
  if (searched.status !== "success" || searched.mode !== "search" || checked.status !== "success" || checked.mode !== "size_check") assert.fail();
  assert.deepEqual(searched.results[0],checked.results[0]);
  assert.equal(checked.results[0].product.sizeLabel,"27");
  assert.equal(checked.results[0].score,96);
  assert.equal("measurementSetId" in checked.results[0].product,false);
  assert.equal("tableVersion" in checked.results[0].product,false);
  assert.equal("price" in checked.results[0].product,false);
});

test("search exclusion and variant scope are controlled input parameters", async () => {
  const result = await runRecommendation({...search, excludedVariantId:variant}, read);
  assert.deepEqual(result,{status:"success",mode:"search",results:[]});
  let queried: string | null = null;
  const check = await runRecommendation(size, async id => {queried=id; return rows;});
  assert.equal(queried,variant);
  assert.equal(check.status,"success");
  assert.deepEqual(await runRecommendation({...size,variantId:missing}, async()=>[]),{status:"error",reason:"unknown_product"});
  assert.deepEqual(await runRecommendation({...size,variantId:missing}, read),{status:"error",reason:"catalog_unavailable"});
});

test("invalid requests fail before contacting a database", async () => {
  const noRead = async () => { assert.fail("invalid requests must not read"); };
  for (const payload of [
    null, [], {mode:"invalid"}, {...search,rows}, {...size,variantId:"not-uuid"},
    {mode:"catalog",source:"arbitrary"},
  ]) assert.deepEqual(await runRecommendation(payload,noRead),{status:"error",reason:"invalid_request"});
});

test("measurement input is numeric centimeters only, bounded and at least three", async () => {
  for (const measurementsCm of [
    {waist:"35",hip:46,thigh:29}, {waist:0,hip:46,thigh:29}, {waist:301,hip:46,thigh:29},
    {waist:NaN,hip:46,thigh:29}, {waist:35,hip:46,thigh:29,body:1},
  ]) assert.equal(parseRecommendationRequest({mode:"search",measurementsCm}),"invalid_measurement");
  assert.equal(parseRecommendationRequest({mode:"search",measurementsCm:{waist:35,hip:46}}),"insufficient_measurements");
});

test("failed, invalid, partial or oversized snapshots never substitute demo data", async () => {
  for (const loader of [
    async () => { throw new Error("private credential error"); },
    async () => null, async () => [null], async () => rows.slice(1),
    async () => [...rows,rows[0]], async () => Array(recommendationRowLimit+1).fill(rows[0]),
    async () => [{...rows[0],display_permission:"denied"},...rows.slice(1)],
  ]) assert.deepEqual(await runRecommendation(search,loader),{status:"error",reason:"catalog_unavailable"});
});

test("empty approved catalog is distinct from unavailable connection", async () => {
  assert.deepEqual(await runRecommendation({mode:"catalog"},async()=>[]),{status:"success",mode:"catalog",variants:[]});
  assert.deepEqual(await runRecommendation(search,async()=>[]),{status:"success",mode:"search",results:[]});
});

const request = (body: string, type = "application/json") => new Request("http://localhost/api/recommendations",{
  method:"POST",headers:{"content-type":type},body,
});

test("HTTP surface enforces request type, byte bounds, JSON and no-store", async () => {
  for (const [req,code] of [
    [request("{}","text/plain"),415], [request("not json"),400], [request(" ".repeat(4097)),413],
    [request(JSON.stringify({...search,rows})),413],
  ] as const) {
    const result = await handleRecommendationRequest(req,async()=>{assert.fail("invalid body queried");});
    assert.equal(result.status,code);
    assert.equal(result.headers.get("cache-control"),"no-store");
  }
});

test("HTTP status differentiates results, invalid fields, absent product and outages", async () => {
  for (const [body,loader,code] of [
    [size,read,200], [{...size,measurementsCm:{}},read,400], [size,async()=>[],404],
    [search,async()=>{throw Error("do not leak");},503],
  ] as const) {
    const result = await handleRecommendationRequest(request(JSON.stringify(body)),loader);
    assert.equal(result.status,code);
    assert.equal(result.headers.get("cache-control"),"no-store");
    assert.ok(!(await result.text()).includes("do not leak"));
  }
});

test("connection requires explicit TLS mode, accepts cleartext only on loopback and disallows proxy-style URL overrides", () => {
  const local = "postgresql://reader:pw@127.0.0.1:5432/postgres?sslmode=disable";
  const remote = "postgresql://reader:pw@db.example.invalid:5432/postgres?sslmode=verify-full";
  assert.equal(validateRecommendationDatabaseUrl(local),local);
  assert.equal(validateRecommendationDatabaseUrl(remote),remote);
  for (const url of [undefined,"",remote.replace("verify-full","require"),remote.replace("verify-full","disable"),
    remote.replace("?sslmode=verify-full",""),local+"&host=remote.invalid",remote+"&sslmode=disable",
    "https://reader:pw@db.example.invalid/postgres?sslmode=verify-full"])
    assert.equal(validateRecommendationDatabaseUrl(url),null);
});

test("commercial metadata preserves fit score and rejects inconsistent or sold-out snapshots",async()=>{
  const offers=rows.map(r=>({...r,price_krw:"49000",stock_status:"unknown"}));
  const result=await runRecommendation(size,async()=>offers);
  if(result.status!=="success"||result.mode!=="size_check")assert.fail();
  assert.equal(result.results[0].score,96);
  assert.equal("priceKrw" in result.results[0].product && result.results[0].product.priceKrw,49000);
  assert.equal("stockStatus" in result.results[0].product && result.results[0].product.stockStatus,"unknown");
  for(const changed of [{price_krw:"-1"},{stock_status:"sold_out"},{price_krw:"50000"}]){
    assert.deepEqual(await runRecommendation(size,async()=>[{...offers[0],...changed},...offers.slice(1)]),{status:"error",reason:"catalog_unavailable"});
  }
});

test("reference returns only the chosen published option without scoring or internal records",async()=>{
  const sizeId=rows[6].size_id;
  const result=await runRecommendation({mode:"reference",variantId:variant,sizeId},async id=>{
    assert.equal(id,variant);return rows;
  });
  if(result.status!=="success"||result.mode!=="reference")assert.fail();
  assert.equal(result.product.sizeId,sizeId);
  assert.deepEqual(result.product.measurements,model.options[1].measurements);
  assert.equal("measurementSetId" in result.product,false);
  assert.equal("score" in result,false);
});
test("reference fails on invalid, removed, mismatched or unapproved sizes",async()=>{
  const query={mode:"reference",variantId:variant,sizeId:rows[0].size_id};
  for(const payload of [{...query,sizeId:undefined},{...query,variantId:"bad"},{...query,query:"private"},{...query,measurementsCm:reference}]){
    assert.equal(parseRecommendationRequest(payload),"invalid_request");
  }
  for(const loader of [async()=>[],async()=>rows.slice(6)]){
    assert.deepEqual(await runRecommendation(query,loader),{status:"error",reason:"unknown_product"});
  }
  for(const loader of [async()=>rows.slice(1),async()=>rows.map(r=>({...r,reuse_permission:"denied"})),async()=>rows.map(r=>({...r,variant_id:missing}))]){
    assert.deepEqual(await runRecommendation(query,loader),{status:"error",reason:"catalog_unavailable"});
  }
});

test("approved listing classification and image availability propagate without changing score",async()=>{
  const enriched=rows.map(row=>({...row,audience:"women",pants_type:"denim",image_available:true}));
  const catalog=await runRecommendation({mode:"catalog"},async()=>enriched);
  assert.ok(catalog.status==="success"&&catalog.mode==="catalog");
  assert.equal(catalog.variants[0].audience,"women");
  assert.equal(catalog.variants[0].pantsType,"denim");assert.equal(catalog.variants[0].imageAvailable,true);
  const response=await runRecommendation(search,async()=>enriched);
  assert.ok(response.status==="success"&&response.mode==="search");
  assert.equal(response.results[0].score,96);assert.equal(response.results[0].product.imageAvailable,true);
  const legacy=await runRecommendation(search,async()=>rows.map(row=>({...row,audience:null,pants_type:null,image_available:false})));
  assert.ok(legacy.status==="success"&&legacy.mode==="search");
  assert.equal(legacy.results[0].product.audience,undefined);assert.equal(legacy.results[0].product.imageAvailable,undefined);
  assert.equal((await runRecommendation(search,async()=>enriched.map((row,i)=>i===0?{...row,pants_type:"cargo"}:row))).status,"error");
  assert.equal((await runRecommendation(search,async()=>enriched.map(row=>({...row,audience:"invalid"})))).status,"error");
  assert.equal((await runRecommendation(search,async()=>enriched.map(row=>row.size_id===enriched[0].size_id?{...row,audience:"men"}:row))).status,"error");
});
