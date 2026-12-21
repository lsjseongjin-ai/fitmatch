import assert from "node:assert/strict";
import { test } from "node:test";
import { createSearchInput } from "../product-search";
import { fetchServerCatalog, fetchServerMatches, matchServerCatalog, measurementsForServer, type ServerVariant } from "./recommendation-client";
const id="10000000-0000-0000-0000-000000000001", productId="20000000-0000-0000-0000-000000000001", sizeId="30000000-0000-0000-0000-000000000001";
const url="https://example.invalid/denim";
const variant:ServerVariant={variantId:id,productId,name:"Basic Straight Denim",brand:"Demo Store",color:"blue",season:null,productUrls:[url],sizes:[{sizeId,sizeLabel:"27"}]};
const inputs={waist:createSearchInput("14","inch"),hip:createSearchInput("46","cm"),thigh:createSearchInput("29","cm")};
const cm={waist:35.56,hip:46,thigh:29};
const product={...variant,sizeId,sizeLabel:"27",productUrl:url,measurements:{waist:36,hip:46,thigh:29,rise:30,hem:20,length:100}};
const result={product,score:96,differences:{waist:36-35.56,hip:0,thigh:0}};
const json=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status});

test("client sends only normalized garment measurements and explicit variant UUID",async t=>{
  t.mock.method(globalThis,"fetch",async (path:string,init:RequestInit)=>{
    assert.equal(path,"/api/recommendations");assert.equal(init.credentials,"omit");assert.equal(init.cache,"no-store");
    assert.deepEqual(JSON.parse(String(init.body)),{mode:"size_check",measurementsCm:cm,variantId:id});
    return json({status:"success",mode:"size_check",results:[result]});
  });
  assert.deepEqual(measurementsForServer(inputs),cm);
  assert.equal((await fetchServerMatches(inputs,id)).status,"success");
});
test("catalog scopes requests and matches only locally approved exact URLs or name words",async t=>{
  t.mock.method(globalThis,"fetch",async (_path:string,init:RequestInit)=>{
    assert.deepEqual(JSON.parse(String(init.body)),{mode:"catalog",variantId:id});
    return json({status:"success",mode:"catalog",variants:[variant]});
  });
  assert.deepEqual(await fetchServerCatalog(id),{status:"success",variants:[variant]});
  assert.deepEqual(matchServerCatalog([variant],"demo straight"),[variant]);
  assert.deepEqual(matchServerCatalog([variant],url),[variant]);
  assert.deepEqual(matchServerCatalog([variant],"https://example.invalid/other"),[]);
  assert.equal(matchServerCatalog([variant],url+"?x=1"),null);
  assert.equal(matchServerCatalog([variant],"http://example.invalid/denim"),null);
});
test("malformed catalog and inaccurate differences fail closed",async t=>{
  const mock=t.mock.method(globalThis,"fetch",async()=>json({status:"success",mode:"catalog",variants:[{...variant,productUrls:[null]}]}));
  assert.deepEqual(await fetchServerCatalog(),{status:"error",reason:"catalog_unavailable"});
  mock.mock.mockImplementation(async()=>json({status:"success",mode:"search",results:[{...result,differences:{waist:0,hip:0,thigh:0}}]}));
  assert.deepEqual(await fetchServerMatches(inputs),{status:"error",reason:"catalog_unavailable"});
});
test("empty approved catalog, outage and unknown product are distinct",async t=>{
  const mock=t.mock.method(globalThis,"fetch",async()=>json({status:"success",mode:"catalog",variants:[]}));
  assert.deepEqual(await fetchServerCatalog(),{status:"success",variants:[]});
  mock.mock.mockImplementation(async()=>json({status:"error",reason:"unknown_product"},404));
  assert.deepEqual(await fetchServerMatches(inputs,id),{status:"error",reason:"unknown_product"});
  mock.mock.mockImplementation(async()=>{throw Error("private detail");});
  assert.deepEqual(await fetchServerCatalog(),{status:"error",reason:"catalog_unavailable"});
});
test("invalid IDs and incomplete measurements never make a request",async t=>{
  const mock=t.mock.method(globalThis,"fetch",async()=>{throw Error("must not fetch");});
  assert.deepEqual(await fetchServerCatalog("bad"),{status:"error",reason:"invalid_request"});
  assert.deepEqual(await fetchServerMatches({}),{status:"error",reason:"insufficient_measurements"});
  assert.deepEqual(await fetchServerMatches({...inputs,waist:createSearchInput("301","cm")}),{status:"error",reason:"invalid_measurement"});
  assert.equal(mock.mock.callCount(),0);
});
