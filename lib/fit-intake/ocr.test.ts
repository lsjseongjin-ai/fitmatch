import { test } from "node:test";
import assert from "node:assert/strict";
import { extractOcrTable, isOcrTokens, type OcrToken } from "./ocr";
import { searchCatalogProducts } from "./lookup";
import { parseReferences } from "./references";
function tokens(rows:string[][]):OcrToken[]{return rows.flatMap((row,y)=>row.map((text,x)=>({text,x:x*0.15,y:0.9-y*0.08,width:0.1,height:0.04,confidence:0.9})));}
test("OCR geometry reconstructs a recognized size chart",()=>{const result=extractOcrTable(tokens([["SIZE","WAIST","HIP","THIGH"],["S","35","46","29"],["M","38","49","31"]]),"cm");assert.equal(result.sizes?.length,2);assert.equal(result.sizes?.[1].measurementsCm.waist,38);});
test("unrecognized or invalid OCR stays unconfirmed",()=>{assert.equal(extractOcrTable(tokens([["SIZE","WAIST","HIP","THIGH"],["S","35","?","29"]]),"cm").sizes,null);assert.equal(isOcrTokens([{text:"x",x:2}]),false);});
test("name search uses shared catalog entries including sellers",()=>{const found=searchCatalogProducts("DEMO STORE 와이드");assert.ok(found.some((item)=>item.modelKey==="seller-demo-store-001"));assert.equal(searchCatalogProducts("unregistered name").length,0);});
test("reference list keeps several confirmed clothes and rejects corrupt JSON",()=>{const record={id:"one",name:"바지",sizeLabel:"S",source:"image",measurementsCm:{waist:35,hip:46,length:99}};assert.equal(parseReferences(JSON.stringify([record,{...record,id:"two"}]))?.length,2);assert.equal(parseReferences("bad"),null);});
