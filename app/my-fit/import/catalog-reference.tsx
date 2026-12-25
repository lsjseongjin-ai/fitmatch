import { requiresProductId, shopLink, type ShopLink } from "../../../lib/fit-intake/shop-link";
import ExternalReference from "./external-reference";
import { useEffect, useRef, useState } from "react";
import {
  fetchReferenceSize, fetchServerCatalog, matchServerCatalog,
  type ServerCandidate, type ServerVariant,
} from "../../../lib/database/recommendation-client";
import { lookupProductUrl, matchesProductUrl } from "../../../lib/catalog/public-product-url";
import { productMeasurementKeys } from "../../../lib/product-storage";
import { fitReferencesKey, parseReferences, type FitReference } from "../../../lib/fit-intake/references";

const labels = {waist:"허리 단면",hip:"엉덩이 단면",thigh:"허벅지 단면",rise:"밑위",hem:"밑단 단면",length:"총장"};
const primary = "rounded-lg bg-black px-4 py-3 text-sm font-semibold text-white disabled:opacity-50";
const title = (item:ServerVariant) => [item.brand,item.name,item.color,item.season].filter(Boolean).join(" · ");

export default function CatalogReference({onSaved,onManual,onActivate}:{onSaved:(rows:FitReference[])=>void;onManual:(link:ShopLink)=>void;onActivate:(row:FitReference)=>void}) {
  const [query,setQuery]=useState("");
  const [allowExternal,setAllowExternal]=useState(false);
  const [link,setLink]=useState<ShopLink|null>(null);
  const [local,setLocal]=useState<FitReference[]>([]);
  const [matches,setMatches]=useState<ServerVariant[]>([]);
  const [variant,setVariant]=useState<ServerVariant>();
  const [sizeId,setSizeId]=useState("");
  const [product,setProduct]=useState<ServerCandidate>();
  const [busy,setBusy]=useState(false);
  const [note,setNote]=useState("");
  const pending=useRef<AbortController|null>(null);
  useEffect(()=>()=>pending.current?.abort(),[]);

  function clearSelection(next?:ServerVariant) {
    pending.current?.abort();
    setLink(null);setLocal([]);setAllowExternal(false);setBusy(false);setNote("");setSizeId("");setProduct(undefined);setVariant(next);
  }
  function start(){
    pending.current?.abort();
    const controller=new AbortController();
    pending.current=controller;
    setBusy(true);setNote("");
    return controller.signal;
  }
  async function search(){
    clearSelection();setMatches([]);
    const recognized=shopLink(query);
    let matching:FitReference[]=[];
    let unreadable=false;
    if(recognized){
      setLink(recognized);
      // Keep the personal wardrobe separate from the approved catalog.
      try{
        const saved=parseReferences(window.localStorage.getItem(fitReferencesKey));
        if(!saved)throw new Error("unreadable");
        matching=saved.filter(row=>shopLink(row.sourceUrl)?.key===recognized.key);
        setLocal(matching);
      }catch{
        unreadable=true;
      }
    }
    if(!recognized&&requiresProductId(query)){
      setNote("상품 번호를 하나만 확인할 수 있는 상세 페이지 주소를 입력해 주세요. 옵션이 포함된 링크는 지원하지 않아요.");return;
    }
    if(!matchServerCatalog([],query)){
      setNote("브랜드·상품명 또는 추적 정보가 없는 HTTPS 상품 주소를 입력해 주세요.");return;
    }
    const signal=start();
    const result=await fetchServerCatalog(undefined,signal);
    if(signal.aborted)return;
    setBusy(false);
    if(result.status==="error"){
      setAllowExternal(!matching.length);setNote("상품 목록을 불러오지 못했어요. 다시 시도하거나 사이즈표를 등록해 주세요.");return;
    }
    const found=matchServerCatalog(result.variants,query)??[];
    if(!found.length){setAllowExternal(!matching.length);setNote("일치하는 상품이 없어요. 상품명을 바꾸거나 사이즈표를 등록해 주세요.");return;}
    if(unreadable)setNote("저장된 옷을 읽지 못했어요. 기존 기록은 유지됩니다.");
    if(found.length===1)setVariant(found[0]);
    else setMatches(found);
  }
  async function choose(id:string){
    clearSelection(variant);setSizeId(id);
    if(!variant||!id)return;
    const signal=start();
    const result=await fetchReferenceSize(variant,id,signal);
    if(signal.aborted)return;
    setBusy(false);
    const url=lookupProductUrl(query.trim());
    if(result.status==="error" || (url && !matchesProductUrl(result.product.productUrl,url))){
      setSizeId("");setNote("이 사이즈의 실측을 확인할 수 없어요. 상품을 다시 찾거나 사이즈표를 이용해 주세요.");return;
    }
    setProduct(result.product);
  }
  async function save(){
    if(!product||!variant)return;
    const signal=start();
    const latest=await fetchReferenceSize(variant,product.sizeId,signal);
    if(signal.aborted)return;
    setBusy(false);
    if(latest.status==="error"||latest.product.productUrl!==product.productUrl||
      productMeasurementKeys.some(key=>latest.product.measurements[key]!==product.measurements[key])){
      setProduct(undefined);setSizeId("");setNote("현재 실측을 다시 확인할 수 없어 저장하지 않았어요. 상품을 다시 찾아 주세요.");return;
    }
    try {
      const rows=parseReferences(window.localStorage.getItem(fitReferencesKey));
      if(!rows){setNote("기존 옷장을 읽을 수 없어 저장하지 않았어요.");return;}
      const id="published:"+product.variantId+":"+product.sizeId;
      const existing=rows.find(row=>row.id===id);
      if(existing){
        onSaved(rows);
        setNote(productMeasurementKeys.every(k=>existing.measurementsCm[k]===product.measurements[k])
          ?"이미 등록한 사이즈예요. 아래 내 기준 의류에서 선택하세요."
          :"저장한 실측과 달라 기존 옷을 유지했어요. 사이즈표로 별도 등록해 주세요.");return;
      }
      if(rows.length>=200){setNote("옷장 저장 한도에 도달했어요.");return;}
      const next:FitReference[]=[...rows,{id,name:title(variant),sizeLabel:product.sizeLabel,
        source:lookupProductUrl(query.trim())?"url":"name",sourceUrl:product.productUrl,variantId:product.variantId,measurementsCm:product.measurements}];
      window.localStorage.setItem(fitReferencesKey,JSON.stringify(next));
      onSaved(next);setNote("이 브라우저의 옷장에 추가했어요. 아래에서 검색 기준으로 선택하세요.");
    }catch{setNote("저장하지 못했어요. 브라우저 저장 설정을 확인해 주세요.");}
  }
  return <div className="space-y-4">
    <form className="space-y-2" onSubmit={e=>{e.preventDefault();void search();}}>
      <label htmlFor="reference-query" className="block text-sm font-semibold">브랜드·상품명 또는 상품 URL</label>
      <div className="flex gap-2">
        <input id="reference-query" className="min-w-0 flex-1 rounded-lg border border-gray-300 p-3" required maxLength={1000} placeholder="잘 맞는 바지를 찾아보세요" value={query}
          onChange={e=>{clearSelection();setMatches([]);setQuery(e.target.value);}}/>
        <button className={primary} disabled={busy}>상품 찾기</button>
      </div>
      <p className="text-xs text-gray-600">FITMATCH에 등록된 상품과 실측을 찾아요.</p>
    </form>
    {matches.length>0&&<div className="space-y-2">
      <p className="text-sm">구매한 상품을 선택하세요.</p>
      {matches.map(item=><button key={item.variantId} type="button" aria-pressed={item.variantId===variant?.variantId}
        className="block w-full rounded-lg border border-gray-300 p-3 text-left text-sm aria-pressed:border-black aria-pressed:bg-gray-50"
        onClick={()=>clearSelection(item)}>{title(item)}<span className="block break-all text-xs text-gray-500">{item.productUrls.join(" · ")}</span></button>)}
    </div>}
    {variant&&<div className="space-y-3 border-t border-gray-200 pt-4">
      <h2 className="font-bold">{title(variant)}</h2>
      <label className="block text-sm">구매 사이즈
        <select className="ml-3 max-w-full rounded-lg border border-gray-300 p-2" value={sizeId} onChange={e=>void choose(e.target.value)}>
          <option value="">선택</option>
          {variant.sizes.map(size=><option key={size.sizeId} value={size.sizeId}>{size.sizeLabel}</option>)}
        </select>
      </label>
      {product&&<>
        <dl className="grid grid-cols-2 gap-3 rounded-lg bg-gray-50 p-4 sm:grid-cols-3">
          {productMeasurementKeys.map(key=><div key={key}><dt className="text-xs text-gray-600">{labels[key]}</dt><dd className="font-semibold">{product.measurements[key]} cm</dd></div>)}
        </dl>
        <a className="block text-sm underline" href={product.productUrl} target="_blank" rel="noopener noreferrer">상품 정보 확인 ↗</a>
        <button className={primary} type="button" disabled={busy} onClick={()=>void save()}>이 옷이 잘 맞아요 · 옷장에 저장</button>
      </>}
    </div>}
    {(busy||note)&&<p role="status" className="text-sm">{busy?"확인 중…":note}</p>}
    {link&&<div className="space-y-3 rounded-lg bg-gray-50 p-4 text-sm">
      <p className="font-semibold">{link.shop} · 상품 번호 {link.id}</p>
      {local.length===0?<p>직접 등록하려면 상품 페이지의 사이즈표를 복사해 주세요.</p>:
        <><p>저장한 옷에서 검색 기준을 선택하세요.</p>
        {local.map(row=><button type="button" key={row.id} className="block w-full rounded-lg border bg-white p-3 text-left"
          onClick={()=>onActivate(row)}>{row.name} · {row.sizeLabel} →</button>)}</>}
      <button type="button" className={primary} onClick={()=>onManual(link)}>이 상품의 사이즈표 등록</button>
    </div>}
    {allowExternal&&<ExternalReference query={link?.url??query.trim()}/>}
  </div>;
}
