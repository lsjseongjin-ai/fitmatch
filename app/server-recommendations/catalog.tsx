"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { fetchServerCatalog, isServerVariantId, matchServerCatalog, serverErrors, type CatalogResponse, type ServerVariant } from "../../lib/database/recommendation-client";
import ServerComparison, { serverWidgetPath } from "./comparison";

function WidgetPreview({ variant }: {variant:ServerVariant}) {
  const [open,setOpen] = useState(false);
  const path=serverWidgetPath(variant.variantId);
  return <section className="sr-preview">
    <button className="sc-button" type="button" onClick={()=>setOpen(!open)} aria-expanded={open}>{open?"위젯 닫기":"쇼핑몰 위젯 미리보기"}</button>
    {open&&<>
      <iframe className="sr-preview-frame" src={path} title="서버 사이즈 추천 위젯" sandbox="allow-scripts allow-same-origin allow-forms" />
      <p className="sc-search-note">동일 서버에서 테스트하는 삽입 코드입니다. 외부 도메인 연동은 별도 검증이 필요합니다.</p>
      <pre className="sr-code">{'<iframe src="'+path+'" title="FITMATCH" sandbox="allow-scripts allow-same-origin allow-forms" width="100%" height="850"></iframe>'}</pre>
    </>}
  </section>;
}
export default function ServerCatalog({variantId,embedded=false,example=false}: {variantId?:string;embedded?:boolean;example?:boolean}) {
  if ((embedded||variantId!==undefined)&&!isServerVariantId(variantId)) return <div className="sc-widget" role="alert">{serverErrors.invalid_request}</div>;
  return <CatalogBody key={variantId??"all"} variantId={variantId?.toLowerCase()} embedded={embedded} example={example}/>;
}
function CatalogBody({variantId,embedded,example}:{variantId?:string;embedded:boolean;example:boolean}) {
  const [catalog,setCatalog]=useState<CatalogResponse|null>(null);
  const [attempt,setAttempt]=useState(0);
  const [query,setQuery]=useState("");
  const [submitted,setSubmitted]=useState<string|null>(null);
  const [chosen,setChosen]=useState("");
  useEffect(()=>{
    const controller=new AbortController();
    void fetchServerCatalog(variantId,controller.signal).then(value=>{if(!controller.signal.aborted)setCatalog(value);});
    return ()=>controller.abort();
  },[variantId,attempt]);
  const variants=catalog?.status==="success"?catalog.variants:[];
  const matches=submitted===null?null:matchServerCatalog(variants,submitted);
  const selected=variantId?variants.find(item=>item.variantId===variantId):variants.find(item=>item.variantId===chosen)??(matches?.length===1?matches[0]:undefined);
  if (!catalog) return <div className="sc-widget" role="status">서버 상품을 불러오는 중입니다.</div>;
  if (catalog.status==="error") return <div className="sc-widget"><p role="alert">{serverErrors[catalog.reason]}</p><button className="sc-button" onClick={()=>{setCatalog(null);setAttempt(n=>n+1);}}>다시 시도</button></div>;
  if (variantId&&!selected) return <div className="sc-widget" role="alert">{serverErrors.unknown_product}</div>;
  if (embedded&&selected) return <ServerComparison key={selected.variantId} variant={selected} standalone={false} example={example}/>;
  return <>
    {!variantId&&<section>
      <form className="sc-search" onSubmit={event=>{event.preventDefault();setSubmitted(query);setChosen("");}}>
        <label htmlFor="server-query" className="sc-search-label">브랜드·상품명 또는 등록된 상품 URL</label>
        <input id="server-query" className="sc-search-input" value={query} onChange={event=>{setQuery(event.target.value);setSubmitted(null);setChosen("");}} required placeholder="상품명 입력"/>
        <button className="sc-search-button">검색</button>
      </form>
      <p className="sc-search-note">승인된 서버 카탈로그만 검색합니다. 외부 URL을 실시간 조회하지 않습니다.</p>
      {!variants.length&&<p className="sc-empty" role="status">현재 비교 가능한 게시 상품이 없습니다.</p>}
      {submitted!==null&&<div className="sc-matches" aria-live="polite">
        <h2 className="sc-match-heading">검색 결과 {matches?.length??0}개</h2>
        {!matches?.length&&<p className="sc-empty">{matches===null?"상품명 또는 올바른 HTTPS 링크를 입력해 주세요.":"등록된 상품이 없습니다."}</p>}
        {matches?.map(item=><button type="button" key={item.variantId} className="sc-match" aria-pressed={selected?.variantId===item.variantId} onClick={()=>setChosen(item.variantId)}>
          <span className="sc-match-name"><span className="sc-meta">{item.brand}</span><strong className="sc-match-title">{item.name}</strong><span className="sc-meta">{item.color??""} {item.season??""}</span></span>
          <span className="sc-count">{item.sizes.length}개 사이즈</span>
        </button>)}
      </div>}
    </section>}
    {variantId&&<Link className="sr-mode-link" href="/size-check/server">다른 서버 상품 찾기</Link>}
    {selected&&<><div className="sc-check-panel"><ServerComparison key={selected.variantId} variant={selected} example={example}/></div><WidgetPreview key={selected.variantId} variant={selected}/></>}
  </>;
}
export function ServerSizeCheckQuery() {
  const params=useSearchParams();
  return <ServerCatalog variantId={params.get("variant")??undefined}/>;
}
