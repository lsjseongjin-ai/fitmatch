import { previewSellerDraft, prepareSellerDraftSubmission, type DraftProduct } from "./seller-draft";
import { feedHeaders } from "../seller-catalog/feed";
import { productMeasurementKeys } from "../product-storage";

export const sellerCsvMaxBytes = 128 * 1024;
// The shared account API has a 512 KiB request bound. A 128 KiB CSV
// leaves room for JSON escaping and metadata; the existing SQL limit remains.
export const sellerActions = ["seller_organizations", "seller_list", "seller_get", "seller_submit", "seller_review_request", "review_queue", "review_detail", "review_decide", "managed_list", "managed_update"] as const;
export type SellerOrganization = {organization_id: string; name: string; role: "owner" | "editor" | "viewer"; feed_key: string | null};
export type ReviewState = "draft"|"pending"|"cancelled"|"rejected"|"published";
export type SellerDraftSummary = {draft_id: string; created_at: string; product_count: number; review_state: ReviewState; review_reason: string|null};
export type ReviewQueueItem = {draft_id:string;created_at:string;product_count:number;organization_id:string;organization_name:string};
export type SellerDraftDetail = {draft_id: string; created_at: string; feed_key: string; products: readonly DraftProduct[]};
export type SellerReceipt = {draft_id: string; result: "inserted" | "unchanged"};
export type StockStatus = "unknown"|"in_stock"|"sold_out";
export type ManagedSize = {size_id:string;size_label:string;price_krw:number;stock_status:StockStatus};
export type ManagedProduct = {product_id:string;draft_id:string;organization_name:string;brand:string;name:string;seller_paused:boolean;reviewer_hold:boolean;revision:number;sizes:ManagedSize[];publication_state:string};
export type SellerReply = {ok: boolean; reason?: string; organizations?: SellerOrganization[]; drafts?: SellerDraftSummary[]; draft?: SellerDraftDetail; receipt?: SellerReceipt; hasMore?: boolean; queue?: ReviewQueueItem[]; reviewResult?: string; managed?: ManagedProduct[]};

const record = (x:unknown): x is Record<string,unknown> => !!x && typeof x === "object" && !Array.isArray(x);
const only = (x:Record<string,unknown>, keys:string[]) => Object.keys(x).length===keys.length && keys.every(k=>Object.hasOwn(x,k));
const string = (x:unknown,max:number):x is string => typeof x==="string" && x.length>0 && x.length<=max;
const id = (x:unknown):x is string => typeof x==="string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
const feedKey = (x:unknown):x is string => typeof x==="string" && /^[A-Za-z0-9_-]{1,64}$/.test(x);
const offset = (v:unknown):v is number => typeof v==="number" && Number.isInteger(v) && v>=0 && v<=100000;
const quoted = (x:string|number) => '"' + String(x).replaceAll('"','""') + '"';
export const sellerCsvHeader = [...feedHeaders,"product_url"].join(",");
export function sellerCsvRow(values:readonly (string|number)[]) {return values.map(quoted).join(",");}

const stock=(v:unknown):v is StockStatus=>v==="unknown"||v==="in_stock"||v==="sold_out";
const price=(v:unknown):v is number=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=0;
const revision=(v:unknown):v is number=>typeof v==="number"&&Number.isInteger(v)&&v>=0&&v<=2147483647;
function managed(x:unknown):ManagedProduct|null{
  if(!record(x)||!id(x.product_id)||!id(x.draft_id)||!string(x.organization_name,200)||!string(x.brand,120)||!string(x.name,200)||
    typeof x.seller_paused!=="boolean"||typeof x.reviewer_hold!=="boolean"||!revision(x.revision)||!string(x.publication_state,50)||!Array.isArray(x.sizes)||x.sizes.length>100)return null;
  const sizes:ManagedSize[]=[];
  for(const s of x.sizes){
    if(!record(s)||!id(s.size_id)||!string(s.size_label,50)||!price(s.price_krw)||!stock(s.stock_status))return null;
    sizes.push({size_id:s.size_id,size_label:s.size_label,price_krw:s.price_krw,stock_status:s.stock_status});
  }
  return {product_id:x.product_id,draft_id:x.draft_id,organization_name:x.organization_name,brand:x.brand,name:x.name,seller_paused:x.seller_paused,reviewer_hold:x.reviewer_hold,revision:x.revision,sizes,publication_state:x.publication_state};
}
function organization(x:unknown): SellerOrganization | null {
  if(!record(x)||!id(x.organization_id)||!string(x.name,200)||
     (x.role!=="owner"&&x.role!=="editor"&&x.role!=="viewer")||
     (x.feed_key!==null&&!feedKey(x.feed_key)))return null;
  return {organization_id:x.organization_id,name:x.name,role:x.role,feed_key:x.feed_key};
}
const reviewState=(x:unknown):x is ReviewState=>x==="draft"||x==="pending"||x==="cancelled"||x==="rejected"||x==="published";
function queueItem(x:unknown):ReviewQueueItem|null {
  if(!record(x)||!id(x.draft_id)||!string(x.created_at,100)||!id(x.organization_id)||!string(x.organization_name,200)||typeof x.product_count!=="number"||!Number.isInteger(x.product_count)||x.product_count<1||x.product_count>200)return null;
  return {draft_id:x.draft_id,created_at:x.created_at,product_count:x.product_count,organization_id:x.organization_id,organization_name:x.organization_name};
}
function summary(x:unknown): SellerDraftSummary | null {
  if(!record(x)||!id(x.draft_id)||!string(x.created_at,100)||
     typeof x.product_count!=="number"||!Number.isInteger(x.product_count)||x.product_count<1||x.product_count>200)return null;
  if(!reviewState(x.review_state)||(x.review_reason!==null&&!string(x.review_reason,500)))return null;
  return {draft_id:x.draft_id,created_at:x.created_at,product_count:x.product_count,review_state:x.review_state,review_reason:x.review_reason};
}
// Parse persisted rows with the same contract as a new draft. Construct only
// supported fields, so unexpected upstream metadata is never returned.
function detail(x:unknown): SellerDraftDetail | null {
  if(!record(x)||!id(x.draft_id)||!string(x.created_at,100)||!feedKey(x.feed_key)||
     !Array.isArray(x.products)||x.products.length<1||x.products.length>200)return null;
  const rows=[sellerCsvHeader];
  let count=0;
  for(const p of x.products){
    if(!record(p)||!string(p.product_id,64)||!string(p.brand,120)||!string(p.name,200)||
       !string(p.audience,20)||!string(p.pants_type,20)||(p.product_url!==null&&!string(p.product_url,1000))||
       !Array.isArray(p.sizes)||p.sizes.length<1||p.sizes.length>100)return null;
    for(const s of p.sizes){
      if(++count>1000||!record(s)||!string(s.size_label,50)||typeof s.price_krw!=="number"||
        !record(s.measurements))return null;
      const values=productMeasurementKeys.map(k=>(s.measurements as Record<string,unknown>)[k]);
      if(!values.every((v):v is number=>typeof v==="number"&&Number.isFinite(v)))return null;
      rows.push(sellerCsvRow([x.feed_key,p.product_id,p.brand,p.name,p.audience,p.pants_type,s.size_label,s.price_krw,...values,p.product_url??""]));
    }
  }
  const preview=previewSellerDraft(rows.join("\n"),x.feed_key);
  return preview.ok?{draft_id:x.draft_id,created_at:x.created_at,feed_key:x.feed_key,products:preview.products}:null;
}
type Rpc = (name:string,args:object)=>Promise<{ok:boolean;status:number;data:unknown}>;
type Result = {status:number;body:SellerReply};
const fail=(reason:string,status:number):Result=>({status,body:{ok:false,reason}});
const success=(data:Omit<SellerReply,"ok"|"reason">):Result=>({status:200,body:{ok:true,...data}});
function rpcFailure(result:{status:number;data:unknown}):Result {
  if(result.status===401||result.status===403||(record(result.data)&&result.data.code==="42501"))return fail("seller_forbidden",403);
  if(record(result.data)&&result.data.code==="40001")return fail("review_conflict",409);
  if(result.status===400&&record(result.data)&&result.data.code==="22023")return fail("invalid_request",400);
  return fail("unavailable",503);
}

// This handler is called only after the account route verifies its session
// and expected user. Supabase RPCs independently enforce membership/RLS.
export async function handleSellerAction(payload:Record<string,unknown>,rpc:Rpc):Promise<Result>{
  const base=["action","expectedUserId"];
  if(payload.action==="managed_list"){
    if(!only(payload,[...base,"organizationId","reviewer","offset"])||typeof payload.reviewer!=="boolean"||!offset(payload.offset)||
      (payload.reviewer?payload.organizationId!==null:!id(payload.organizationId)))return fail("invalid_request",400);
    const r=await rpc("fitmatch_list_managed_products",{p_organization_id:payload.organizationId,p_reviewer:payload.reviewer,p_offset:payload.offset});
    if(!r.ok)return rpcFailure(r);
    if(!Array.isArray(r.data)||r.data.length>21)return fail("unavailable",503);
    const rows=r.data.map(managed);
    if(!rows.every((x):x is ManagedProduct=>x!==null))return fail("unavailable",503);
    return success({managed:rows.slice(0,20),hasMore:rows.length===21});
  }
  if(payload.action==="managed_update"){
    if(!only(payload,[...base,"productId","draftId","revision","operation","sizeId","price","stock","reason","confirmed"])||
      !id(payload.productId)||!id(payload.draftId)||!revision(payload.revision)||!string(payload.operation,10)||
      !["pause","resume","hold","release","offer"].includes(payload.operation)||!string(payload.reason,500)||!payload.reason.trim()||payload.confirmed!==true||
      (payload.operation==="offer"?(!id(payload.sizeId)||!price(payload.price)||!stock(payload.stock)):(payload.sizeId!==null||payload.price!==null||payload.stock!==null)))return fail("invalid_request",400);
    const r=await rpc("fitmatch_update_managed_product",{p_product_id:payload.productId,p_draft_id:payload.draftId,p_revision:payload.revision,p_action:payload.operation,
      p_size_id:payload.sizeId,p_price:payload.price,p_stock:payload.stock,p_reason:payload.reason,p_confirmed:true});
    if(!r.ok)return rpcFailure(r);
    if(r.data==="conflict")return fail("review_conflict",409);
    return r.data==="updated"?success({reviewResult:"updated"}):fail("unavailable",503);
  }
  if(payload.action==="seller_organizations"){
    if(!only(payload,[...base,"offset"])||!offset(payload.offset))return fail("invalid_request",400);
    const result=await rpc("fitmatch_list_seller_organizations",{p_offset:payload.offset});
    if(!result.ok)return rpcFailure(result);
    if(!Array.isArray(result.data)||result.data.length>101)return fail("unavailable",503);
    const rows=result.data.map(organization);
    if(!rows.every((x):x is SellerOrganization=>x!==null))return fail("unavailable",503);
    return success({organizations:rows.slice(0,100),hasMore:rows.length===101});
  }
  if(payload.action==="review_queue"){
    if(!only(payload,[...base,"offset"])||!offset(payload.offset))return fail("invalid_request",400);
    const r=await rpc("fitmatch_review_queue",{p_offset:payload.offset});
    if(!r.ok)return rpcFailure(r);
    if(!Array.isArray(r.data)||r.data.length>21)return fail("unavailable",503);
    const rows=r.data.map(queueItem);
    if(!rows.every((x):x is ReviewQueueItem=>x!==null))return fail("unavailable",503);
    return success({queue:rows.slice(0,20),hasMore:rows.length===21});
  }
  if(payload.action==="review_detail"){
    if(!only(payload,[...base,"draftId"])||!id(payload.draftId))return fail("invalid_request",400);
    const r=await rpc("fitmatch_review_detail",{p_draft_id:payload.draftId});
    if(!r.ok)return rpcFailure(r);
    if(!Array.isArray(r.data)||r.data.length>1)return fail("unavailable",503);
    if(!r.data.length)return fail("not_found",404);
    const row=detail(r.data[0]);
    return row?.draft_id===payload.draftId?success({draft:row}):fail("unavailable",503);
  }
  if(payload.action==="review_decide"){
    if(!only(payload,[...base,"draftId","decision","reason","evidence","confirmed"])||!id(payload.draftId)||
      (payload.decision!=="publish"&&payload.decision!=="reject")||!string(payload.reason,500)||!payload.reason.trim()||
      typeof payload.evidence!=="string"||payload.evidence.length>1000||(payload.decision==="publish"&&!payload.evidence.trim())||
      payload.confirmed!==true)return fail("invalid_request",400);
    const r=await rpc("fitmatch_decide_seller_review",{p_draft_id:payload.draftId,p_action:payload.decision,p_reason:payload.reason,p_evidence:payload.evidence,p_confirmed:true});
    if(!r.ok)return rpcFailure(r);
    if(r.data==="conflict"||r.data==="identity_conflict")return fail(r.data==="conflict"?"review_conflict":"identity_conflict",409);
    return r.data===(payload.decision==="publish"?"published":"rejected")?success({reviewResult:String(r.data)}):fail("unavailable",503);
  }
  if(!id(payload.organizationId))return fail("invalid_request",400);
  const org=payload.organizationId;
  if(payload.action==="seller_review_request"){
    if(!only(payload,[...base,"organizationId","draftId","request","confirmed"])||!id(payload.draftId)||(payload.request!=="request"&&payload.request!=="cancel")||payload.confirmed!==true)return fail("invalid_request",400);
    const r=await rpc("fitmatch_request_seller_review",{p_organization_id:org,p_draft_id:payload.draftId,p_action:payload.request,p_confirmed:true});
    if(!r.ok)return rpcFailure(r);
    if(r.data==="conflict")return fail("review_conflict",409);
    return r.data===(payload.request==="request"?"pending":"cancelled")?success({reviewResult:String(r.data)}):fail("unavailable",503);
  }
  if(payload.action==="seller_list"){
    if(!only(payload,[...base,"organizationId","offset"])||!offset(payload.offset))return fail("invalid_request",400);
    const result=await rpc("fitmatch_list_seller_drafts",{p_organization_id:org,p_offset:payload.offset});
    if(!result.ok)return rpcFailure(result);
    if(!Array.isArray(result.data)||result.data.length>21)return fail("unavailable",503);
    const rows=result.data.map(summary);
    if(!rows.every((x):x is SellerDraftSummary=>x!==null))return fail("unavailable",503);
    return success({drafts:rows.slice(0,20),hasMore:rows.length===21});
  }
  if(payload.action==="seller_get"){
    if(!only(payload,[...base,"organizationId","draftId"])||!id(payload.draftId))return fail("invalid_request",400);
    const result=await rpc("fitmatch_get_seller_draft",{p_organization_id:org,p_draft_id:payload.draftId});
    if(!result.ok)return rpcFailure(result);
    if(!Array.isArray(result.data)||result.data.length>1)return fail("unavailable",503);
    if(!result.data.length)return fail("not_found",404);
    const row=detail(result.data[0]);
    return row?.draft_id===payload.draftId?success({draft:row}):fail("unavailable",503);
  }
  if(payload.action!=="seller_submit"||!only(payload,[...base,"organizationId","feedKey","csv","confirmed"])||
     !feedKey(payload.feedKey)||typeof payload.csv!=="string"||
     new TextEncoder().encode(payload.csv).length>sellerCsvMaxBytes||payload.confirmed!==true)return fail("invalid_request",400);
  const preview=previewSellerDraft(payload.csv,payload.feedKey);
  const prepared=prepareSellerDraftSubmission(preview,org,true);
  if(!prepared.ok)return fail("invalid_request",400);
  const result=await rpc("fitmatch_submit_seller_draft",prepared.args);
  if(!result.ok)return rpcFailure(result);
  if(!Array.isArray(result.data)||result.data.length!==1)return fail("unavailable",503);
  const row=result.data[0];
  if(!record(row)||!id(row.draft_id)||(row.result!=="inserted"&&row.result!=="unchanged"))return fail("unavailable",503);
  return success({receipt:{draft_id:row.draft_id,result:row.result}});
}
