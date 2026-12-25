import {test} from "node:test";
import assert from "node:assert/strict";
import { parsePastedTable,parseSizeTable,tableExample } from "./table";
import { lookupProductUrl } from "./lookup";

test("TSV size table yields exact garment dimensions",()=>{const result=parseSizeTable(tableExample,"cm");assert.equal(result.ok,true);if(result.ok){assert.equal(result.sizes.length,3);assert.equal(result.sizes[1].measurementsCm.waist,38);}});
test("CSV columns can be reordered, missing values are not fabricated, inch converts",()=>{const result=parseSizeTable("총장,사이즈,허리단면,밑위,엉덩이단면\n40,M,15,12,-","inch");assert.equal(result.ok,true);if(result.ok){assert.equal(result.sizes[0].measurementsCm.waist,38.1);assert.equal(result.sizes[0].measurementsCm.hip,undefined);}});
test("ambiguous circumference, duplicate and invalid rows are rejected",()=>{for(const text of ["사이즈,허리둘레,밑위,총장\nS,35,29,99","사이즈,허리,밑위,총장\nS,35,29,99\ns,36,30,100","사이즈,허리,밑위,총장\nS,35,-,99"])assert.equal(parseSizeTable(text,"cm").ok,false);});
test("only exact known product URLs resolve without external lookup",()=>{const data=lookupProductUrl("https://my-fit.example.invalid/products/sample-pants-7");assert.equal(data?.kind,"demo");assert.equal(data?.sizes.find((size)=>size.sizeLabel==="27")?.measurementsCm.waist,35);assert.equal(lookupProductUrl("https://unknown.example/item"),null);});

test("pasted table with sizes across columns retains selected row and validates units",()=>{
  const raw="사이즈\tS\tM\n허리단면\t14\t15\n밑위\t11\t12\n총장\t39\t40";
  const result=parsePastedTable(raw,"inch");
  if(!result.ok)assert.fail();
  assert.equal(result.sizes[1].sizeLabel,"M");
  assert.equal(result.sizes[1].measurementsCm.waist,38.1);
  for(const invalid of [raw.replace("허리단면","허리둘레"),raw.replace("M","s"),raw.replace("39\t40","39")])
    assert.equal(parsePastedTable(invalid,"inch").ok,false);
});
