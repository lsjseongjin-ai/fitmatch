"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { loadActiveAccountReference } from "../../lib/database/account-client";
import { personalReferenceInputs } from "../../lib/database/account-reference";
import { comparisonHandoff } from "../../lib/database/recommendation-handoff";
import { demoInputs } from "../../lib/embed/demo";
import { confirmedReferences, wardrobeReferences, type FitChoice } from "../../lib/embed/references";
import { fitReferencesKey } from "../../lib/fit-intake/references";
import { profileSearchInputs, readFitProfile } from "../../lib/fit-profile/profile";
import { createMyFitStore } from "../../lib/my-fit/storage";
import { createSearchInput, formatSearchInput, type SearchInputs, type SearchUnit } from "../../lib/product-search";
import { productMeasurementKeys, type MeasurementKey } from "../../lib/product-storage";
import {
  fetchServerMatches, measurementsForServer, serverErrors,
  type ServerMatch, type ServerVariant,
} from "../../lib/database/recommendation-client";
import "../embed/size-check.css";
import { audiences, pantsTypes } from "../../lib/pants/attributes";
import { allCatalogFilters, filterCatalogMatches, type CatalogFilters } from "../../lib/database/catalog-presentation";
import ProductCard, { ProductThumbnail } from "./product-card";
import { AddToCart, FitSizeOptions, FitVisual } from "../components/fit-visual";
import "./server-recommendations.css";

const labels: Record<MeasurementKey,string> = {
  waist:"허리 단면", hip:"엉덩이 단면", thigh:"허벅지 단면", rise:"밑위", hem:"밑단 단면", length:"총장",
};
type ResultState =
  | { status:"idle" | "loading" }
  | { status:"error"; message:string }
  | { status:"success"; matches:ServerMatch[]; inputs:SearchInputs; source:string };
const exampleLabel = "합성 예시 · 데일리 팬츠 28";
export const serverWidgetPath = (variantId:string) => "/embed?data=server&variant=" + encodeURIComponent(variantId);

export default function ServerComparison({ variant, standalone = true, example = false }: {
  variant?: ServerVariant; standalone?: boolean; example?: boolean;
}) {
  const [inputs,setInputs] = useState<SearchInputs>(example ? demoInputs : {});
  const [source,setSource] = useState(example ? exampleLabel : "");
  const [referenceVariant,setReferenceVariant]=useState<string>();
  const [unit,setUnit] = useState<SearchUnit>("cm");
  const [handoffApplied,setHandoffApplied] = useState(false);
  const [references,setReferences] = useState<FitChoice[] | null>(null);
  const [referenceNote,setReferenceNote] = useState("");
  const [result,setResult] = useState<ResultState>({status:"idle"});
  const [selected,setSelected] = useState(0);
  const [filters,setFilters]=useState<CatalogFilters>(allCatalogFilters);
  const pending = useRef<AbortController | null>(null);
  const accountPending = useRef<AbortController | null>(null);

  useEffect(() => () => {pending.current?.abort();accountPending.current?.abort();}, []);
  // Cache Components may reconnect a hidden route. Read on each effect
  // connection so a later search replaces the earlier reference.
  const destinationId=variant?.variantId;
  useEffect(()=>{
    if(!standalone||!destinationId)return;
    const handoff=comparisonHandoff.peek(destinationId);
    if(!handoff)return;
    let active=true;
    queueMicrotask(()=>{
      if(!active||comparisonHandoff.peek(destinationId)!==handoff)return;
      comparisonHandoff.clear(handoff);
      pending.current?.abort();pending.current=null;
      accountPending.current?.abort();accountPending.current=null;
      setInputs(handoff.inputs);setSource(handoff.source);setUnit(handoff.unit);
      setReferences(null);setReferenceNote("");setResult({status:"idle"});setSelected(0);setHandoffApplied(true);
    });
    return()=>{active=false;};
  },[standalone,destinationId]);
  function cancelAccount(){accountPending.current?.abort();accountPending.current=null;}
  function invalidate() {
    cancelAccount();pending.current?.abort(); pending.current=null;
    setReferenceVariant(undefined);comparisonHandoff.clear();setHandoffApplied(false);setResult({status:"idle"}); setSelected(0);
  }
  function setReference(next: SearchInputs,label:string,variantId?:string) {
    invalidate();setReferenceVariant(variantId);setInputs(next);setSource(label);setReferenceNote("");
  }
  function loadWardrobe() {
    cancelAccount();
    try {
      const store=createMyFitStore(() => window.localStorage,() => undefined);
      store.reload();
      const snapshot=store.getSnapshot();
      let saved: ReturnType<typeof confirmedReferences> = null;
      try { saved=confirmedReferences(window.localStorage.getItem(fitReferencesKey)); } catch {/* storage unavailable */}
      const choices=[...(saved??[]),...(snapshot.status==="ready"?wardrobeReferences(snapshot.entries):[])];
      setReferences(choices);
      if (choices.length===1 && snapshot.status==="ready" && saved!==null) {
        const item=choices[0];
        setReferences(null);
        setReference(item.inputs,item.label+(item.kind==="demo"?" · 예시 실측":" · 확인된 실측"),item.kind==="confirmed"?item.variantId:undefined);
        return;
      }
      setReferenceNote(snapshot.status!=="ready"||saved===null ? "일부 저장 데이터를 읽을 수 없습니다." :
        choices.length ? "비교할 옷을 선택해 주세요." : "비교 가능한 옷이 없습니다. 예시 또는 직접 입력을 이용해 주세요.");
    } catch { setReferences([]);setReferenceNote("이 브라우저에서 옷장을 읽을 수 없습니다."); }
  }
  function loadProfile() {
    cancelAccount();
    try {
      const savedProfile=readFitProfile(window.localStorage);
      const profile=profileSearchInputs(savedProfile);
      if (!profile) {setReferenceNote("확인된 의류 실측 프로필이 없습니다.");return;}
      setReference(profile,"저장된 핏 프로필 · 확인된 의류 실측",savedProfile?.variantId);
    } catch {setReferenceNote("이 브라우저에서 프로필을 읽을 수 없습니다.");}
  }
  async function loadAccount(){
    invalidate();setInputs({});setSource("");setReferences(null);setReferenceNote("계정 추천 기준을 불러오는 중입니다.");
    const c=new AbortController();accountPending.current=c;
    const reply=await loadActiveAccountReference(c.signal);
    if(c.signal.aborted||accountPending.current!==c)return;
    accountPending.current=null;
    if(!reply.ok){setReferenceNote(reply.reason==="signed_out"?"로그인 후 계정 옷장에서 기준을 설정해 주세요.":"계정 기준을 불러오지 못했습니다.");return;}
    if(!reply.reference){setReferenceNote("계정 옷장에서 기준 바지를 설정해 주세요.");return;}
    setReference(personalReferenceInputs(reply.reference),"계정의 개인 확인 실측 · "+reply.reference.purchased_size_label);
  }
  async function compare() {
    cancelAccount();
    pending.current?.abort(); pending.current=null;setSelected(0);
    const normalized=measurementsForServer(inputs);
    if ("status" in normalized) {setResult({status:"error",message:serverErrors[normalized.reason]});return;}
    const snapshot=inputs, label=source || "직접 입력한 바지 실측", controller=new AbortController();
    pending.current=controller; setResult({status:"loading"});
    const response=await fetchServerMatches(snapshot,variant?.variantId,controller.signal);
    if (controller.signal.aborted || pending.current!==controller) return;
    pending.current=null;
    setResult(response.status==="success"?{status:"success",matches:variant?response.results:response.results.filter(match=>match.product.variantId!==referenceVariant),inputs:snapshot,source:label}:
      {status:"error",message:serverErrors[response.reason]});
  }
  function reset() {
    invalidate();setInputs({});setSource("");setReferences(null);setReferenceNote("");
  }
  const allMatches=result.status==="success"?result.matches:[];
  const matches=variant?allMatches:filterCatalogMatches(allMatches,filters);
  function updateFilters(next:CatalogFilters){setFilters(next);setSelected(0);}

  const best=matches[selected];
  return <section className="sc-widget sr-comparison" aria-label={variant?"서버 사이즈 비교":"서버 맞춤 상품 검색"}>
    <header className="sc-widget-header">
      <p className="sc-meta">FITMATCH · 서버 카탈로그</p>
      <h2 className="sc-title">{variant ? "나에게 맞는 사이즈 찾기" : "내 핏과 가까운 상품 찾기"}</h2>
      {variant && variant.imageAvailable&&<div className="sr-variant-photo"><ProductThumbnail key={variant.variantId} variantId={variant.variantId} available={variant.imageAvailable} name={variant.name}/></div>}
      {variant && <p className="sc-product">{variant.brand} · {variant.name}{variant.color ? " · " + variant.color : ""}{variant.season ? " · " + variant.season : ""}</p>}
    </header>
    <p className="sc-prompt">잘 맞는 내 바지를 기준으로 선택하세요.</p>
    {standalone&&<Link className="sc-block-link" href="/my-fit/import">기준 옷 등록하기</Link>}
    {handoffApplied&&<p className="sc-message" role="status">이전 검색의 기준 실측을 가져왔습니다. 그대로 비교하거나 수정할 수 있습니다.</p>}
    <div className="sc-choices">
      <button type="button" className="sc-button" onClick={loadWardrobe}>MY FIT 옷장에서 선택</button>
      <button type="button" className="sc-button" onClick={loadProfile}>저장된 핏 불러오기</button>
      {standalone&&<button type="button" className="sc-button" onClick={()=>void loadAccount()}>계정 기준 옷 불러오기</button>}
      <button type="button" className="sc-button" onClick={() => setReference(demoInputs,exampleLabel)}>예시 기준 옷 불러오기</button>
      <button type="button" className="sc-button" onClick={reset}>직접 입력 / 초기화</button>
    </div>
    {references && references.length>0 && <div className="sc-references">
      {references.map(item=><button className="sc-reference" type="button" key={item.id} onClick={()=>setReference(item.inputs,item.label+(item.kind==="demo"?" · 예시 실측":" · 확인된 실측"),item.kind==="confirmed"?item.variantId:undefined)}>
        {item.label}<span className="sc-muted">{item.kind==="demo"?"예시 실측":"확인된 실측"}</span>
      </button>)}
    </div>}
    {referenceNote && <div className="sc-message" role="status">{referenceNote}{standalone&&<><Link className="sc-block-link" href="/my-fit/import">내 옷 등록하기</Link><Link className="sc-block-link" href="/my-fit/account">계정 옷장 관리</Link></>}</div>}
    <form className="sc-manual" onSubmit={event=>{event.preventDefault();void compare();}}>
      <div className="sr-form-header">
        <strong>기준 옷 실측</strong>
        <div className="sr-units" aria-label="측정 단위">
          {(["cm","inch"] as const).map(value=><button type="button" className="sc-button" key={value} aria-pressed={unit===value} onClick={()=>setUnit(value)}>{value}</button>)}
        </div>
      </div>
      {source && <p className="sc-muted sr-source">비교 기준: {source}</p>}
      <p className="sc-manual-hint">최소 3개 부위 · 허리, 엉덩이, 허벅지, 밑단은 단면입니다.</p>
      <div className="sc-fields">
        {productMeasurementKeys.map(key=><label className="sc-field" key={key}>{labels[key]} ({unit})
          <input className="sc-input" type="number" min="0" step="any" inputMode="decimal" value={formatSearchInput(inputs[key],unit)} onChange={event=>{
            const raw=event.target.value; invalidate();setSource("");setInputs(prev=>{
              const next={...prev};const value=createSearchInput(raw,unit);
              if(value)next[key]=value;else delete next[key];
              return next;
            });
          }}/>
        </label>)}
      </div>
      <p className="sc-search-note">비교 요청에는 입력된 의류 실측(cm)과 필요한 상품 식별자만 전송합니다.</p>
      <button type="submit" className="sc-submit" disabled={result.status==="loading"}>{result.status==="loading"?"비교 중…":variant?"사이즈 비교":"맞춤 상품 찾기"}</button>
    </form>
    <div aria-live="polite">
      {result.status==="loading"&&<p className="sc-message" role="status">승인된 서버 상품을 비교하고 있습니다.</p>}
      {result.status==="error"&&<div className="sc-message" role="alert">{result.message}<button className="sc-block-link" type="button" onClick={()=>void compare()}>다시 시도</button></div>}
      {result.status==="success"&&!allMatches.length&&<p className="sc-message" role="status">{!variant&&referenceVariant?"기준 옷 외에 비교할 상품이 없어요.":"현재 비교 가능한 게시 상품이 없습니다."}</p>}
      {result.status==="success"&&!variant&&allMatches.length>0&&<section className="sc-results" aria-label="맞춤 상품 목록">
        <p className="sc-muted">비교 기준: {result.source}</p>
        <div className="sr-filters">
          <label>상품 대상<select value={filters.audience} onChange={e=>updateFilters({...filters,audience:e.target.value as CatalogFilters["audience"]})}><option value="all">전체</option>{Object.entries(audiences).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
          <label>바지 종류<select value={filters.pantsType} onChange={e=>updateFilters({...filters,pantsType:e.target.value as CatalogFilters["pantsType"]})}><option value="all">전체</option>{Object.entries(pantsTypes).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
          <button type="button" className="sc-button" onClick={()=>updateFilters(allCatalogFilters)}>필터 초기화</button>
        </div>
        <div className="sr-result-header"><h3 className="sc-match-heading">맞춤 상품 {matches.length}개</h3><span className="sc-meta">실측 유사도순</span></div>
        {!matches.length?<p role="status" className="sc-message">선택한 분류의 상품이 없습니다. 다른 분류를 선택해 주세요.</p>:
          <ul className="sr-product-grid">{matches.map((match,index)=><li key={match.product.variantId}><ProductCard match={match} selected={selected===index} onSelect={()=>setSelected(index)}/></li>)}</ul>}
        {matches.length>0&&<p className="sc-muted">분류 미등록 상품은 전체 선택 시 표시됩니다.</p>}
      </section>}
      {result.status==="success"&&best&&<div className="sc-results">
        {variant&&<p className="sc-muted">비교 기준: {result.source}</p>}
        {!variant&&<h3 className="sc-rank-heading">{best.product.brand} · {best.product.name}</h3>}
        <FitVisual key={best.product.variantId} match={best} reference={Object.fromEntries(productMeasurementKeys.map(key=>[key,result.inputs[key]?.valueCm]))} recommended={!variant||selected===0}>
          {variant&&<FitSizeOptions matches={matches} selected={selected} onSelect={setSelected}/>}
          {standalone&&<AddToCart key={best.product.sizeId} item={{kind:"approved",variantId:best.product.variantId,sizeId:best.product.sizeId,brand:best.product.brand,name:best.product.name,sizeLabel:best.product.sizeLabel,color:best.product.color??undefined,url:best.product.productUrl,priceKrw:best.product.priceKrw}}/>}
        </FitVisual>
        <div className="sc-result-links">
          {!variant&&<Link className="sc-link" href={"/size-check?variant="+encodeURIComponent(best.product.variantId)} onNavigate={()=>comparisonHandoff.stage(best.product.variantId,result.inputs,result.source,unit)}>이 상품 사이즈별 비교</Link>}
          {best.product.priceKrw!==undefined&&<p className="text-sm">판매자 등록 가격 {best.product.priceKrw.toLocaleString("ko-KR")}원 · {best.product.stockStatus==="in_stock"?"판매자 재고 있음 표시":"재고 확인 필요"}</p>}
          <a className="sc-link" href={best.product.productUrl} target="_blank" rel="noopener noreferrer">상품 정보 ↗</a>
          <button className="sc-link" type="button" onClick={reset}>다시 비교</button>
        </div>
      </div>}
    </div>
    <p className="sc-disclaimer">실측 유사도이며 실제 착용 적합성을 보장하지 않습니다. 표시된 가격·재고는 판매자 등록 정보이며 실시간 구매 가능 여부는 구매처에서 확인해 주세요.</p>
  </section>;
}
