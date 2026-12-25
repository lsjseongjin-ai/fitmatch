import assert from "node:assert/strict";
import {test} from "node:test";
import {allCatalogFilters,filterCatalogMatches,validPresentation,productImagePath} from "./catalog-presentation";
import {handleProductImage,validProductPng} from "./product-image";

const id="10000000-0000-0000-0000-000000000001";
// Small synthetic PNG used only as a binary test fixture.
const png=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jLtcAAAAASUVORK5CYII=","base64");
test("filters preserve fit ranking, exclude unclassified from explicit categories and combine selections",()=>{
  const matches=[{product:{},score:99},{product:{audience:"women",pantsType:"denim"},score:96},{product:{audience:"unisex",pantsType:"denim"},score:94},{product:{audience:"women",pantsType:"slacks"},score:90}] as const;
  assert.deepEqual(filterCatalogMatches(matches,allCatalogFilters),matches);
  assert.deepEqual(filterCatalogMatches(matches,{audience:"women",pantsType:"all"}),[matches[1],matches[3]]);
  assert.deepEqual(filterCatalogMatches(matches,{audience:"women",pantsType:"denim"}),[matches[1]]);
  assert.deepEqual(filterCatalogMatches(matches,{audience:"men",pantsType:"cargo"}),[]);
});
test("presentation rejects malformed classifications and arbitrary image paths",()=>{
  for(const value of [{audience:"women"},{audience:"unknown",pantsType:"denim"},{imageAvailable:"https://example.invalid"},{imageAvailable:false}])assert.equal(validPresentation(value),false);
  assert.ok(validPresentation({audience:"women",pantsType:"denim",imageAvailable:true}));
  assert.equal(productImagePath(id),"/api/product-image/"+id);
  assert.equal(productImagePath("https://example.invalid/private"),null);
});
test("same-origin PNG response is bounded and non-cacheable, absent or malformed bytes fail closed",async()=>{
  assert.ok(validProductPng(png));
  const invalid=Buffer.from(png);invalid.writeUInt32BE(3000,16);
  assert.equal(validProductPng(invalid),false);
  const response=await handleProductImage(id,async value=>{assert.equal(value,id);return png;});
  assert.equal(response.status,200);
  assert.equal(response.headers.get("content-type"),"image/png");
  assert.equal(response.headers.get("cache-control"),"no-store");
  assert.equal(response.headers.get("cross-origin-resource-policy"),"same-origin");
  assert.deepEqual(Buffer.from(await response.arrayBuffer()),png);
  for(const raw of [null,invalid,Buffer.alloc(262145),Buffer.from("<svg/>")])assert.equal((await handleProductImage(id,async()=>raw)).status,404);
  assert.equal((await handleProductImage("bad",async()=>{throw Error("must not query");})).status,404);
  assert.equal((await handleProductImage(id,async()=>{throw Error("unavailable");})).status,503);
});
