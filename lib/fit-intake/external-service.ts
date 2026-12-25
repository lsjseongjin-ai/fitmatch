import { requiresProductId, shopLink } from "./shop-link";
import { randomUUID } from "node:crypto";
import { createApprovedSizeTableProvider, type ApprovedSizeTableProvider } from "./approved-provider-transport";
import { lookupWithPilot, parsePilotQuery, permitsSourceOperation, type PilotCandidate } from "./lookup-pilot";
import { selectPilotSize } from "./pilot-size-review";

export function configuredSource(raw?:string):ApprovedSizeTableProvider | null {
  if(!raw)return null;
  try {
    const config=JSON.parse(raw);
    const source=config.source;
    if(source.kind!=="external_lookup" || source.method!=="api" ||
      typeof source.id!=="string" || !source.id.trim() ||
      typeof source.provider!=="string" || !source.provider.trim() ||
      typeof config.supportsNameSearch!=="boolean" ||
      !permitsSourceOperation(source,"lookup") || !permitsSourceOperation(source,"display"))return null;
    return createApprovedSizeTableProvider(config);
  } catch { return null; }
}

const failure=(status:string)=>({status} as const);
const text=(value:unknown):value is string=>typeof value==="string"&&!!value.trim()&&value.length<=1000;
type Ticket={candidate:PilotCandidate;expires:number};
export function externalService(provider:ApprovedSizeTableProvider|null,now=Date.now) {
  const tickets=new Map<string,Ticket>();
  const pending=new Map<string,Promise<unknown>>();
  let windowStart=now(),calls=0;
  function once(key:string,run:()=>Promise<unknown>){
    const current=pending.get(key);
    if(current)return current;
    if(now()-windowStart>=60000){windowStart=now();calls=0;}
    if(calls>=60||pending.size>=8)return Promise.resolve(failure("busy"));
    calls++;
    const work=run().catch(()=>failure("source_failed")).finally(()=>pending.delete(key));
    pending.set(key,work);
    return work;
  }
  return async (body:unknown):Promise<unknown>=>{
    if(!provider)return failure("unconfigured");
    if(!permitsSourceOperation(provider.source,"lookup")||!permitsSourceOperation(provider.source,"display"))
      return failure("permission_required");
    if(!body||typeof body!=="object"||Array.isArray(body))return failure("invalid_query");
    const data=body as Record<string,unknown>;
    if(data.mode==="availability"&&Object.keys(data).length===1)
      return {status:"available",provider:provider.source.provider,supportsNameSearch:provider.supportsNameSearch,origins:provider.origins};
    for(const [id,ticket] of tickets)if(ticket.expires<=now())tickets.delete(id);
    if(data.mode==="search"&&Object.keys(data).length===2&&text(data.query)){
      const link=shopLink(data.query);
      const raw=link?.url??data.query.trim();
      const parsed=parsePilotQuery(raw);
      if(!parsed||(!link&&requiresProductId(raw))||/[\u0000-\u001f]/.test(raw)||raw.includes("#")||(!link&&raw.includes("?"))||
         (parsed.kind==="name"&&(/https?:\/\/|@/i.test(raw)||raw.length>180)))return failure("invalid_query");
      if(parsed.kind==="name"&&!provider.supportsNameSearch ||
         parsed.kind==="url"&&!provider.origins.includes(new URL(parsed.url).origin))return failure("unsupported");
      return once(JSON.stringify(parsed),async()=>{
        const result=await lookupWithPilot(raw,()=>[],[provider]);
        if(result.status!=="confirmation_required")return failure(result.status);
        const candidates=result.candidates.filter(c=>c.category==="pants"&&c.sizeLabels.length);
        if(!candidates.length)return failure("not_found");
        const items=candidates.map(candidate=>{
          const ticket=randomUUID();
          if(tickets.size>=120)tickets.delete(tickets.keys().next().value!);
          tickets.set(ticket,{candidate,expires:now()+120000});
          const {brand,name,url,modelCode,variantLabel,sizeLabels}=candidate;
          return {ticket,brand,name,url,modelCode,variantLabel,sizeLabels};
        });
        return {status:"found",provider:provider.source.provider,items};
      });
    }
    if(data.mode==="review"&&Object.keys(data).length===3&&text(data.ticket)&&text(data.size)){
      const entry=tickets.get(data.ticket);
      if(!entry)return failure("expired");
      const {candidate}=entry;
      const selection={candidateId:candidate.id,sourceId:candidate.sourceId,purchasedSize:data.size};
      const result={status:"confirmation_required",candidates:[candidate]} as const;
      const selected=selectPilotSize(result,selection);
      if(!selected.ok)return failure("invalid_query");
      return once(JSON.stringify([data.ticket,selected.sizeLabel]),async()=>{
        const value=await provider.reviewSize(result,selection);
        if(!value.ok)return failure(value.reason==="source_failed"?"source_failed":"unconfirmed");
        if(entry.expires<=now())return failure("expired");
        const {selectedSize,originalUnit,tableVersion,retrievedAt}=value.review;
        return {status:"preview",selectedSize,originalUnit,tableVersion,retrievedAt,comparisonEligible:false};
      });
    }
    return failure("invalid_query");
  };
}

export async function handleExternal(request:Request,service:ReturnType<typeof externalService>){
  const send=(result:unknown,status=200)=>Response.json(result,{status,headers:{"Cache-Control":"private, no-store"}});
  // Next can reconstruct the internal URL with localhost even when the
  // incoming browser request uses the loopback IP. Check the original Host.
  const url=new URL(request.url);
  const host=request.headers.get("host")??url.host;
  const site=request.headers.get("sec-fetch-site");
  if(request.headers.get("origin")!==url.protocol+"//"+host || (site && site!=="same-origin"))
    return send(failure("invalid_query"),403);
  if(request.headers.get("content-type")?.split(";")[0].trim()!=="application/json")return send(failure("invalid_query"),415);
  const reader=request.body?.getReader();
  if(!reader)return send(failure("invalid_query"),400);
  let input:unknown;
  try{
    let bytes=0,raw="";
    const decoder=new TextDecoder("utf-8",{fatal:true});
    while(true){
      const chunk=await reader.read();
      if(chunk.done)break;
      bytes+=chunk.value.byteLength;
      if(bytes>4096){await reader.cancel();return send(failure("invalid_query"),413);}
      raw+=decoder.decode(chunk.value,{stream:true});
    }
    input=JSON.parse(raw+decoder.decode());
  }catch{return send(failure("invalid_query"),400);}
  finally{reader.releaseLock();}
  try{return send(await service(input));}catch{return send(failure("source_failed"),503);}
}
