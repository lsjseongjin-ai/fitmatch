import assert from "node:assert/strict";
import {test} from "node:test";
import {createHandoffStore,createComparisonHandoff} from "./recommendation-handoff";
import {createSearchInput} from "../product-search";
const id="10000000-0000-0000-0000-000000000001",other="10000000-0000-0000-0000-000000000002";
const inputs={waist:createSearchInput("13.78","inch"),hip:createSearchInput("47","cm"),thigh:createSearchInput("29","cm")};
test("handoff uses exact normalized snapshot, including converted measurements",()=>{
  const h=createComparisonHandoff(id,inputs,"예시 실측","inch",0)!;
  assert.equal(h.inputs.waist?.valueCm,inputs.waist?.valueCm);
  assert.equal(h.inputs.waist?.unit,"cm");
  assert.equal(h.unit,"inch");
  assert.equal(h.source,"예시 실측");
  assert.notEqual(h.inputs,inputs);
  assert.equal(createComparisonHandoff("invalid",inputs,"x","cm",0),null);
  assert.equal(createComparisonHandoff(id,{waist:inputs.waist},"x","cm",0),null);
  assert.equal(createComparisonHandoff(id,{...inputs,hip:createSearchInput("301","cm")},"x","cm",0),null);
});
test("handoff is variant-scoped, expires, and can be consumed once without clearing newer stages",()=>{
  let now=0;const store=createHandoffStore(()=>now);
  store.stage(id,inputs,"first","cm");
  assert.equal(store.peek(other),null);
  const first=store.peek(id)!;assert.equal(first.source,"first");
  store.stage(id,inputs,"new","cm");store.clear(first);
  assert.equal(store.peek(id)?.source,"new");
  store.clear(store.peek(id)!);assert.equal(store.peek(id),null);
  store.stage(id,inputs,"expired","cm");now=60000;
  assert.equal(store.peek(id),null);
});
