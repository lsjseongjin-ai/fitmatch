import assert from "node:assert/strict";
import { test } from "node:test";
import { sellerTableRows, applyCommonPrice, blankSellerRow } from "./seller-table";
import { tableExample } from "../fit-intake/table";
import { sellerCsvHeader, sellerCsvRow } from "./seller-center";
import { previewSellerDraft } from "./seller-draft";
import { productMeasurementKeys } from "../product-storage";

test("seller table imports multiple sizes, then uses the existing unverified draft contract",()=>{
  const parsed=sellerTableRows(tableExample,"cm");
  assert.ok(parsed.ok);
  assert.equal(parsed.missing,0);
  assert.equal(parsed.rows.length,3);
  assert.deepEqual(parsed.rows[0],{size:"S",price:"",waist:"35",hip:"46",thigh:"29",rise:"29",hem:"21",length:"99"});
  const prices=applyCommonPrice(parsed.rows,"55000");
  assert.ok(prices.ok);
  const csv=[sellerCsvHeader,...prices.rows.map(r=>sellerCsvRow(["pilot","denim","Synthetic","Example","women","denim",r.size,r.price,...productMeasurementKeys.map(k=>r[k]),"https://example.com/product/1"]))].join("\n");
  const preview=previewSellerDraft(csv,"pilot");
  assert.ok(preview.ok,JSON.stringify(preview));
  assert.equal(preview.verification,"unverified");
  assert.equal(preview.sizeCount,3);
});

test("seller import handles transposed inches and leaves unprovided values blank",()=>{
  const parsed=sellerTableRows("사이즈\tS\tM\n허리단면\t14\t15\n밑위\t11\t12\n총장\t40\t41","inch");
  assert.ok(parsed.ok);
  assert.equal(parsed.missing,6);
  assert.equal(parsed.rows[0].waist,"35.56");
  assert.equal(parsed.rows[0].length,"101.6");
  assert.equal(parsed.rows[0].hip,"");
});

test("seller import rejects ambiguous, duplicate and invalid labels or measurements",()=>{
  for(const raw of [
    "사이즈,허리둘레,밑위,총장\nS,70,29,99",
    "사이즈,허리단면,밑위,총장\nS,35,29,99\ns,36,30,100",
    "사이즈,허리단면,밑위,총장\nS,0.000001,29,99",
    "사이즈,허리단면,밑위,총장\n"+ "A".repeat(51)+",35,29,99",
    "S 허리단면 35cm 밑위 29 총장 99 (inch)",
    "사이즈,허리단면,밑위,총장\nS,35,29,99\nM,36,30,301",
  ])assert.equal(sellerTableRows(raw,"cm").ok,false,raw);
});

test("common price fills only blank prices, including zero, without changing measurements",()=>{
  const rows=[{...blankSellerRow(),size:"S",price:"45000",waist:"35"},{...blankSellerRow(),size:"M",price:"0"},{...blankSellerRow(),size:"L"}];
  const result=applyCommonPrice(rows," 55000 ");
  assert.ok(result.ok);
  assert.equal(result.filled,1);
  assert.deepEqual(result.rows.map(r=>r.price),["45000","0","55000"]);
  assert.equal(result.rows[0].waist,"35");
  assert.equal(rows[2].price,"");
  for(const invalid of ["","-1","1.5","1e5","55,000","9007199254740992"])assert.equal(applyCommonPrice(rows,invalid).ok,false);
});
