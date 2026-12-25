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

test("pasted shop lines map by body part, retain decimal values and ignore parenthetical fit notes",()=>{
  const raw="S (~55) 총길이 98/ 허리단면 33/ 힙단면 47/ 허벅지단면 26/ 밑단단면 22/ 밑위 27.5\n\nM : 허리 단면 36 힙단면 49 밑위 29 허벅지단면 28.2 밑단 23 총장 100 (cm)";
  const r=parsePastedTable(raw,"cm");
  if(!r.ok)assert.fail(r.error);
  assert.deepEqual(r.sizes,[{sizeLabel:"S",measurementsCm:{waist:33,hip:47,thigh:26,rise:27.5,hem:22,length:98}},
    {sizeLabel:"M",measurementsCm:{waist:36,hip:49,thigh:28.2,rise:29,hem:23,length:100}}]);
  assert.equal(parseSizeTable(raw,"cm").ok,false);
});
test("numeric size is not converted with inch measurements and missing fields stay absent",()=>{
  const r=parsePastedTable("028 허리단면 14inch | 밑위 11 | 총장 40 (inch)","inch");
  if(!r.ok)assert.fail(r.error);
  assert.deepEqual(r.sizes,[{sizeLabel:"028",measurementsCm:{waist:35.56,rise:27.94,length:101.6}}]);
});
test("label typos, mixed units, range values and trailing text require manual correction",()=>{
  const raw="S : 허리단면 33 힙단면 49 밑위 29 총장 101";
  for(const entry of ["힙단명 50","허리둘레 66","힙단면 47~51","허리단면 35","힙단면 50inch","힙단면 0","힙단면 50 비고","힙단면 50 (inch)"]){
    const result=parsePastedTable(raw+"\n\nM : 허리단면 35 밑위 30 총장 102 "+entry,"cm");
    if(result.ok)assert.fail(entry);
    assert.match(result.error,/3행/);
  }
  assert.equal(parsePastedTable(raw+"\ns : 허리단면 34 밑위 30 총장 103","cm").ok,false);
});
test("lettered diagram headers map hip and total length only in paste mode",()=>{
  for(const separator of ["\t",","," | "]){
    const raw=[["사이즈","a.총길이","b.허리단면","c.힙단면","d.밑위"],["M","100","35","48","29"]].map(row=>row.join(separator)).join("\n");
    const r=parsePastedTable(raw,"cm");
    if(!r.ok)assert.fail(r.error);
    assert.deepEqual(r.sizes[0].measurementsCm,{length:100,waist:35,hip:48,rise:29});
  }
});
