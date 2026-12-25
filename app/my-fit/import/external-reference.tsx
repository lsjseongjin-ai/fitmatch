import { useEffect, useRef, useState } from "react";
import { productMeasurementKeys } from "../../../lib/product-storage";
import type { TableSize } from "../../../lib/fit-intake/table";
import { shopLink, canonicalShopUrl } from "../../../lib/fit-intake/shop-link";
import { publicProductUrl } from "../../../lib/database/recommendation-client";

type Item={ticket:string;brand:string;name:string;url:string;modelCode?:string;variantLabel?:string;sizeLabels:string[]};
type Preview={status:"preview";selectedSize:TableSize;originalUnit:string;tableVersion:string;retrievedAt:string;comparisonEligible:false};
type Results={status:"found";provider:string;items:Item[]};
const labels={waist:"허리 단면",hip:"엉덩이 단면",thigh:"허벅지 단면",rise:"밑위",hem:"밑단 단면",length:"총장"};
const messages:Record<string,string>={
  unsupported:"이 상품이나 검색 방식은 연결된 쇼핑몰에서 지원하지 않아요.",
  unconfigured:"현재 연결된 외부 쇼핑몰이 없어요.",
  invalid_query:"상품명 또는 추적 정보가 없는 상품 링크를 확인해 주세요.",
  not_found:"외부 쇼핑몰에서도 일치하는 바지를 찾지 못했어요.",
  expired:"조회 시간이 지났어요. 다시 찾아 주세요.",
  busy:"조회가 많아요. 잠시 후 다시 시도해 주세요.",
  unconfirmed:"상품과 사이즈표가 일치하는지 확인할 수 없어요.",
};
export default function ExternalReference({query}:{query:string}){
  const [provider,setProvider]=useState("");
  const [found,setFound]=useState<Results>();
  const [chosen,setChosen]=useState<Item>();
  const [size,setSize]=useState("");
  const [preview,setPreview]=useState<Preview>();
  const [busy,setBusy]=useState(false);
  const [note,setNote]=useState("");
  const current=useRef<AbortController|null>(null);
  useEffect(()=>{
    const controller=new AbortController();
    const url=shopLink(query)?.url??publicProductUrl(query);
    void fetch("/api/external-fit",{method:"POST",headers:{"Content-Type":"application/json"},
      credentials:"omit",redirect:"error",cache:"no-store",signal:AbortSignal.any([controller.signal,AbortSignal.timeout(5000)]),
      body:JSON.stringify({mode:"availability"})})
      .then(response=>response.json()).then(data=>{
        if(!controller.signal.aborted&&data.status==="available"&&
          (url?data.origins.includes(new URL(url).origin):data.supportsNameSearch))setProvider(data.provider);
      }).catch(()=>{ /* keep manual registration available */ });
    return ()=>{controller.abort();current.current?.abort();};
  },[query]);
  function reset(item?:Item){
    current.current?.abort();setChosen(item);setPreview(undefined);setSize("");setBusy(false);setNote("");
  }
  async function request(item?:Item,label?:string){
    reset(item);
    if(!item)setFound(undefined);
    setSize(label??"");
    if(item&&!label)return;
    const controller=new AbortController();
    current.current=controller;
    setBusy(true);
    try{
      const response=await fetch("/api/external-fit",{method:"POST",headers:{"Content-Type":"application/json"},
        credentials:"omit",redirect:"error",cache:"no-store",signal:AbortSignal.any([controller.signal,AbortSignal.timeout(9000)]),
        body:JSON.stringify(item?{mode:"review",ticket:item.ticket,size:label}:{mode:"search",query})});
      const data=await response.json();
      if(controller.signal.aborted)return;
      if(!item&&data.status==="found"&&Array.isArray(data.items)&&data.items.length&&
        data.items.every((entry:Item)=>(canonicalShopUrl(entry.url)||publicProductUrl(entry.url))&&Array.isArray(entry.sizeLabels))){
        setFound(data);
        if(data.items.length===1)setChosen(data.items[0]);
      }else if(item&&data.status==="preview"&&data.comparisonEligible===false&&data.selectedSize?.sizeLabel===label){
        setPreview(data);
      }else{
        setSize("");
        if(data.status==="expired") {setFound(undefined);setChosen(undefined);}
        setNote(Object.hasOwn(messages,data.status)?messages[data.status]:"외부 상품을 확인하지 못했어요. 사이즈표를 직접 등록해 주세요.");
      }
    }catch{
      if(!controller.signal.aborted){setSize("");setNote("조회에 실패했어요. 다시 시도해 주세요.");}
    }finally{if(!controller.signal.aborted)setBusy(false);}
  }
  if(!provider)return null;
  return <section className="space-y-3 border-t border-gray-200 pt-4 text-sm">
    {!found&&<><p className="text-xs text-gray-600">외부에서 찾기를 누르면 입력한 검색어나 상품 주소가 {provider}에 전달됩니다.</p>
      <button className="rounded-lg border px-4 py-3 font-semibold" type="button" disabled={busy} onClick={()=>void request()}>외부에서 찾기</button></>}
    {found&&<>
      <p className="font-semibold">{found.provider} · 구매한 상품 확인</p>
      {found.items.map(item=><button type="button" key={item.ticket} aria-pressed={chosen===item}
        className="block w-full rounded-lg border border-gray-300 p-3 text-left aria-pressed:border-black aria-pressed:bg-gray-50"
        onClick={()=>reset(item)}>{[item.brand,item.name,item.modelCode,item.variantLabel].filter(Boolean).join(" · ")}
        <span className="block break-all text-xs text-gray-600">{item.url}</span></button>)}
    </>}
    {chosen&&<label className="block">구매 사이즈
      <select className="ml-2 max-w-full rounded-lg border p-2" value={size} onChange={e=>void request(chosen,e.target.value)}>
        <option value="">선택</option>{chosen.sizeLabels.map(label=><option key={label}>{label}</option>)}
      </select></label>}
    {(busy||note)&&<p role="status">{busy?"조회 중…":note}</p>}
    {chosen&&preview&&<div className="space-y-3">
      <p>사이즈 {size} · 원본 {preview.originalUnit} · 표 버전 {preview.tableVersion}</p>
      <dl className="grid grid-cols-2 gap-3 rounded-lg bg-gray-50 p-4 sm:grid-cols-3">
        {productMeasurementKeys.map(key=><div key={key}><dt className="text-xs text-gray-600">{labels[key]}</dt>
          <dd className="font-semibold">{preview.selectedSize.measurementsCm[key]===undefined?"미확인":preview.selectedSize.measurementsCm[key]+" cm"}</dd></div>)}
      </dl>
      <a className="block underline" href={chosen.url} target="_blank" rel="noopener noreferrer">쇼핑몰 원본 확인 ↗</a>
      <p className="text-xs text-gray-600">검증 전 미리보기예요. 이 표는 옷장에 저장하거나 추천에 사용하지 않아요.</p>
    </div>}
  </section>;
}
