import { normalizeLabel } from "../catalog/labels";
import { lookupProductUrl } from "../catalog/public-product-url";
import { shopLink } from "../fit-intake/shop-link";
import { audiences, pantsTypes } from "../pants/attributes";
import { productMeasurementKeys, type MeasurementKey } from "../product-storage";
import { sellerTableRows } from "./seller-table";
import { sellerCsvHeader, sellerCsvMaxBytes, sellerCsvRow } from "./seller-center";
import { previewSellerDraft } from "./seller-draft";

export const pilotMaxBytes=1024*1024;
const idPattern=/^[A-Za-z0-9_-]{1,64}$/;
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const exact=(v:Record<string,unknown>,keys:string[])=>Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const text=(v:unknown,max:number):v is string=>typeof v==="string"&&v.trim()===v&&v.length>0&&v.length<=max&&![...v].some(c=>c.charCodeAt(0)<32||c.charCodeAt(0)===127);
const number=(v:unknown):v is number=>typeof v==="number"&&Number.isFinite(v)&&v>0&&v<=300;
const price=(v:unknown):v is number=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=0;

type InventorySize={label:string;priceKrw:number|null;referenceCm:Record<MeasurementKey,number>|null};
type Product={productId:string;brand:string;name:string;audience:string;pantsType:string;url:string|null;tableVersion:string;
  unit:"cm"|"inch";flatConfirmed:boolean;table:string|null;sizes:InventorySize[];elapsedSeconds:number|null};
type Reason="identity"|"duplicate_identity"|"missing_inventory"|"flat_unconfirmed"|"missing_table"|"parse_failed"|"size_mismatch"|"missing_measurements"|"missing_price"|"reference_missing"|"reference_mismatch"|"draft_invalid";
type Row={attempt:number;expectedSizes:number;parsedSizes:number;recognizedCells:number;referenceCells:number;comparedCells:number;matchingCells:number;elapsedSeconds:number|null;parsed:boolean;complete:boolean;ready:boolean;reasons:Reason[]};
type Metrics={attempts:number;parsedProducts:number;completeProducts:number;readyProducts:number;knownInventoryProducts:number;expectedSizes:number;recognizedCells:number;referenceCells:number;comparedCells:number;matchingCells:number;timedProducts:number;totalSeconds:number;meanSeconds:number|null};
export type PilotResult={ok:false;error:string}|{ok:true;mode:"synthetic"|"authorized";rows:Row[];metrics:Metrics;csv:string|null;exportBlocked:"synthetic"|"incomplete"|"batch_invalid"|null};

function inventory(value:unknown):InventorySize|null{
  if(!record(value)||!exact(value,["label","priceKrw","referenceCm"])||!text(value.label,50)||
     (value.priceKrw!==null&&!price(value.priceKrw)))return null;
  const ref=value.referenceCm;
  if(ref!==null&&(!record(ref)||!exact(ref,[...productMeasurementKeys])||!productMeasurementKeys.every(k=>number(ref[k]))))return null;
  return {label:value.label,priceKrw:value.priceKrw,referenceCm:ref as InventorySize["referenceCm"]};
}
function product(value:unknown):Product|null{
  if(!record(value)||!exact(value,["productId","brand","name","audience","pantsType","url","tableVersion","unit","flatConfirmed","table","sizes","elapsedSeconds"])||
     !text(value.productId,64)||!idPattern.test(value.productId)||!text(value.brand,120)||!text(value.name,200)||
     typeof value.audience!=="string"||!Object.hasOwn(audiences,value.audience)||typeof value.pantsType!=="string"||!Object.hasOwn(pantsTypes,value.pantsType)||
     (value.url!==null&&!text(value.url,1000))||!text(value.tableVersion,120)||(value.unit!=="cm"&&value.unit!=="inch")||typeof value.flatConfirmed!=="boolean"||
     (value.table!==null&&(typeof value.table!=="string"||value.table.length>50000))||
     !Array.isArray(value.sizes)||value.sizes.length>100||
     (value.elapsedSeconds!==null&&(typeof value.elapsedSeconds!=="number"||!Number.isSafeInteger(value.elapsedSeconds)||value.elapsedSeconds<0||value.elapsedSeconds>86400)))return null;
  const sizes=value.sizes.map(inventory);
  if(!sizes.every((s):s is InventorySize=>s!==null)||new Set(sizes.map(s=>normalizeLabel(s.label))).size!==sizes.length)return null;
  return {...value,sizes} as Product;
}
const identity=(url:string)=>shopLink(url)?.key??url;
// CSV may be opened by a spreadsheet before the seller center import.
// Reject formula-like metadata instead of mutating identity or label text.
const formula=(value:string)=>/^[=+@-]/.test(value.normalize("NFKC").trim());

// This is a local preflight, not a legal permission verifier or a publication
// API. Synthetic input never yields exportable CSV. Actual input requires an
// explicit operator attestation and separate reviewer approval after upload.
export function evaluateSellerPilot(raw:string):PilotResult{
  if(new TextEncoder().encode(raw).length>pilotMaxBytes)return {ok:false,error:"파일은 1MB 이하여야 합니다."};
  let manifest:unknown;
  try{manifest=JSON.parse(raw);}catch{return {ok:false,error:"JSON 형식을 확인해 주세요."};}
  if(!record(manifest)||!exact(manifest,["version","mode","feedKey","permission","products"])||manifest.version!==1||
     (manifest.mode!=="synthetic"&&manifest.mode!=="authorized")||!text(manifest.feedKey,64)||!idPattern.test(manifest.feedKey)||
     !Array.isArray(manifest.products)||manifest.products.length<1||manifest.products.length>30)
    return {ok:false,error:"파일럿 양식과 상품 수(1~30개)를 확인해 주세요."};
  if(manifest.mode==="synthetic"){
    if(manifest.permission!==null)return {ok:false,error:"합성 예시는 권한 증빙을 포함하지 않습니다."};
  }else{
    const p=manifest.permission;
    if(!record(p)||!exact(p,["evidenceRef","store","reuse","display"])||!text(p.evidenceRef,300)||p.store!==true||p.reuse!==true||p.display!==true)
      return {ok:false,error:"실제 상품은 판매자로부터 받은 저장·재사용·표시 권한과 증빙 참조를 먼저 확인해 주세요."};
  }
  const products=manifest.products.map(product);
  if(!products.every((p):p is Product=>p!==null))return {ok:false,error:"상품 필드, 옵션 목록 또는 독립 대조 실측을 확인해 주세요."};
  const count=(keys:(string|null)[])=>{
    const counts=new Map<string,number>();
    for(const key of keys)if(key!==null)counts.set(key,(counts.get(key)??0)+1);
    return counts;
  };
  const ids=count(products.map(p=>p.productId));
  const urls=products.map(p=>p.url?lookupProductUrl(p.url):null);
  const urlCounts=count(urls.map(url=>url?identity(url):null));
  const csvRows=[sellerCsvHeader];
  const rows=products.map((p,index):Row=>{
    const url=urls[index];
    const row:Row={attempt:index+1,expectedSizes:p.sizes.length,parsedSizes:0,recognizedCells:0,
      referenceCells:p.sizes.filter(s=>s.referenceCm!==null).length*6,comparedCells:0,matchingCells:0,
      elapsedSeconds:p.elapsedSeconds,parsed:false,complete:false,ready:false,reasons:[]};
    if(!url)row.reasons.push("identity");
    if((ids.get(p.productId)??0)>1||(url&&(urlCounts.get(identity(url))??0)>1))row.reasons.push("duplicate_identity");
    if(!p.sizes.length)row.reasons.push("missing_inventory");
    if(!p.flatConfirmed)row.reasons.push("flat_unconfirmed");
    if(!p.table?.trim())row.reasons.push("missing_table");
    if(!p.flatConfirmed||!p.table?.trim())return row;
    const result=sellerTableRows(p.table,p.unit);
    if(!result.ok){row.reasons.push("parse_failed");return row;}
    row.parsed=true;row.parsedSizes=result.rows.length;
    const byLabel=new Map(result.rows.map(r=>[normalizeLabel(r.size),r]));
    if(p.sizes.length!==result.rows.length||p.sizes.some(s=>!byLabel.has(normalizeLabel(s.label))))row.reasons.push("size_mismatch");
    const lines:string[]=[];
    for(const s of p.sizes){
      const parsed=byLabel.get(normalizeLabel(s.label));
      if(!parsed)continue;
      for(const key of productMeasurementKeys){
        if(!parsed[key])continue;
        row.recognizedCells++;
        if(s.referenceCm){
          row.comparedCells++;
          if(Math.abs(Number(parsed[key])-s.referenceCm[key])<1e-8)row.matchingCells++;
        }
      }
      if(url&&s.priceKrw!==null)lines.push(sellerCsvRow([manifest.feedKey as string,p.productId,p.brand,p.name,p.audience,p.pantsType,s.label,s.priceKrw,...productMeasurementKeys.map(k=>parsed[k]),url]));
    }
    if(row.recognizedCells!==row.expectedSizes*6)row.reasons.push("missing_measurements");
    row.complete=p.sizes.length>0&&!row.reasons.includes("size_mismatch")&&!row.reasons.includes("missing_measurements");
    if(p.sizes.some(s=>s.priceKrw===null))row.reasons.push("missing_price");
    if(row.referenceCells!==row.expectedSizes*6)row.reasons.push("reference_missing");
    if(row.matchingCells!==row.comparedCells)row.reasons.push("reference_mismatch");
    if([manifest.feedKey as string,p.productId,p.brand,p.name,...p.sizes.map(s=>s.label)].some(formula))row.reasons.push("draft_invalid");
    if(!row.reasons.length){
      const preview=previewSellerDraft([sellerCsvHeader,...lines].join("\n"),manifest.feedKey as string);
      if(!preview.ok||preview.sizeCount!==p.sizes.length)row.reasons.push("draft_invalid");
    }
    row.ready=row.reasons.length===0;
    if(row.ready)csvRows.push(...lines);
    return row;
  });
  const sum=(key:"expectedSizes"|"recognizedCells"|"referenceCells"|"comparedCells"|"matchingCells")=>rows.reduce((n,r)=>n+r[key],0);
  const timed=rows.filter(r=>r.elapsedSeconds!==null),total=timed.reduce((n,r)=>n+r.elapsedSeconds!,0);
  const metrics:Metrics={attempts:rows.length,parsedProducts:rows.filter(r=>r.parsed).length,completeProducts:rows.filter(r=>r.complete).length,
    readyProducts:rows.filter(r=>r.ready).length,knownInventoryProducts:rows.filter(r=>r.expectedSizes>0).length,expectedSizes:sum("expectedSizes"),
    recognizedCells:sum("recognizedCells"),referenceCells:sum("referenceCells"),comparedCells:sum("comparedCells"),matchingCells:sum("matchingCells"),
    timedProducts:timed.length,totalSeconds:total,meanSeconds:timed.length?Math.round(total/timed.length*10)/10:null};
  const csv=csvRows.join("\n");
  const exportBlocked=manifest.mode==="synthetic"?"synthetic":metrics.readyProducts!==metrics.attempts?"incomplete":
    new TextEncoder().encode(csv).length>sellerCsvMaxBytes||!previewSellerDraft(csv,manifest.feedKey).ok?"batch_invalid":null;
  return {ok:true,mode:manifest.mode,rows,metrics,csv:exportBlocked?null:csv,exportBlocked};
}
