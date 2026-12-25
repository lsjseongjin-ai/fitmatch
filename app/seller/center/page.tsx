"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { requestAccount, type AccountReply } from "../../../lib/database/account-client";
import type { AccountUser } from "../../../lib/database/account-pilot";
import { previewSellerDraft, type SellerDraftPreview } from "../../../lib/database/seller-draft";
import { sellerCsvHeader, sellerCsvMaxBytes, type SellerOrganization, type SellerDraftSummary, type SellerDraftDetail } from "../../../lib/database/seller-center";
import ManualProduct from "./manual";
import Products from "./products";

const button="rounded-lg border border-gray-300 px-4 py-2 text-sm font-semibold disabled:opacity-40";
const primary="rounded-lg bg-black px-4 py-2 text-sm font-semibold text-white disabled:opacity-40";
const field="w-full min-w-0 rounded-lg border border-gray-300 px-3 py-2";
const states={draft:"비공개 초안",pending:"검토 대기",cancelled:"검토 취소",rejected:"반려",published:"공개 승인 이력"};
const messages:Record<string,string>={
  review_conflict:"다른 버전이 먼저 승인되었거나 상태가 변경되었습니다. 최신 자료를 확인해 주세요.",
  signed_out:"로그인한 뒤 판매자 센터를 이용해 주세요.",account_changed:"로그인 계정이 변경되었습니다. 다시 확인해 주세요.",
  unavailable:"개발용 계정 또는 판매자 데이터에 연결되지 않았습니다. 새로고침 후 다시 시도해 주세요.",
  seller_forbidden:"이 판매 조직을 조회하거나 등록할 권한이 없습니다.",not_found:"초안을 찾을 수 없습니다.",invalid_request:"상품 정보와 판매 조직, 확인 여부를 다시 확인해 주세요. 검토 요청에는 모든 상품의 공개 URL이 필요합니다.",
};

export default function SellerCenter(){
  const [user,setUser]=useState<AccountUser|null>(null);
  const [organizations,setOrganizations]=useState<SellerOrganization[]>([]);
  const [orgId,setOrgId]=useState("");
  const [orgPage,setOrgPage]=useState(0);
  const [orgMore,setOrgMore]=useState(false);
  const [drafts,setDrafts]=useState<SellerDraftSummary[]>([]);
  const [draftPage,setDraftPage]=useState(0);
  const [draftMore,setDraftMore]=useState(false);
  const [detail,setDetail]=useState<SellerDraftDetail|null>(null);
  const [mode,setMode]=useState<"manual"|"csv">("manual");
  const [csv,setCsv]=useState("");
  const [preview,setPreview]=useState<SellerDraftPreview|null>(null);
  const [confirmed,setConfirmed]=useState(false);
  const [busy,setBusy]=useState(true);
  const [message,setMessage]=useState("");
  const pending=useRef(false);
  const org=organizations.find(o=>o.organization_id===orgId);
  const editable=!!org?.feed_key&&org.role!=="viewer";

  function clearDrafts(){setDrafts([]);setDetail(null);setDraftPage(0);setDraftMore(false);}
  function clearInput(){setCsv("");setPreview(null);setConfirmed(false);}
  function clearPrivate(){setUser(null);setOrganizations([]);setOrgId("");setOrgPage(0);setOrgMore(false);clearDrafts();clearInput();}
  function error(reply:AccountReply){
    if(reply.reason==="signed_out"||reply.reason==="account_changed"||reply.reason==="seller_forbidden")clearPrivate();
    setMessage(messages[reply.reason??""]??"요청을 완료하지 못했습니다.");
  }
  async function run(task:()=>Promise<void>){
    if(pending.current)return;
    pending.current=true;setBusy(true);setMessage("");
    try{await task();}finally{pending.current=false;setBusy(false);}
  }
  async function listOrganizations(account:AccountUser,page:number){
    clearDrafts();clearInput();setOrgId("");setOrganizations([]);
    const reply=await requestAccount({action:"seller_organizations",expectedUserId:account.id,offset:page});
    if(!reply.ok||!reply.organizations){error(reply);return;}
    setOrganizations(reply.organizations);setOrgPage(page);setOrgMore(reply.hasMore===true);
  }
  async function listDrafts(account:AccountUser,organizationId:string,page=0){
    setDetail(null);
    const reply=await requestAccount({action:"seller_list",expectedUserId:account.id,organizationId,offset:page});
    if(!reply.ok||!reply.drafts){clearDrafts();error(reply);return false;}
    setDrafts(reply.drafts);setDraftPage(page);setDraftMore(reply.hasMore===true);return true;
  }
  useEffect(()=>{
    let active=true;
    const abort=new AbortController();
    async function init(){
      if(pending.current)return;
      pending.current=true;setBusy(true);setMessage("");
      const session=await requestAccount({action:"session"},abort.signal);
      if(!active)return;
      // Revalidate even on a tab switch; do not keep another session's drafts.
      setUser(null);setOrganizations([]);setOrgId("");setOrgPage(0);setOrgMore(false);setDrafts([]);setDraftPage(0);setDraftMore(false);setDetail(null);setCsv("");setPreview(null);setConfirmed(false);
      if(session.ok&&session.user){
        setUser(session.user);
        const res=await requestAccount({action:"seller_organizations",expectedUserId:session.user.id,offset:0},abort.signal);
        if(!active)return;
        if(res.ok&&res.organizations){setOrganizations(res.organizations);setOrgMore(res.hasMore===true);}
        else {setUser(null);setMessage(messages[res.reason??""]??"판매 조직을 불러올 수 없습니다.");}
      }else setMessage(messages[session.reason??""]??"계정에 연결할 수 없습니다.");
      pending.current=false;setBusy(false);
    }
    function visible(){if(document.visibilityState==="visible")void init();}
    void init();
    document.addEventListener("visibilitychange",visible);
    return()=>{active=false;abort.abort();pending.current=false;document.removeEventListener("visibilitychange",visible);};
  },[]);
  function makePreview(text:string){
    setCsv(text);setConfirmed(false);setMessage("");
    if(!org?.feed_key)return;
    setPreview(new TextEncoder().encode(text).length>sellerCsvMaxBytes?{ok:false,errors:["한 번에 128KB 이하 CSV를 등록할 수 있습니다. 파일을 나누어 주세요."]}:previewSellerDraft(text,org.feed_key));
  }
  function submit(){
    if(!user||!org?.feed_key||!editable||!preview?.ok||!confirmed)return;
    const account=user,selected=org;
    void run(async()=>{
      const reply=await requestAccount({action:"seller_submit",expectedUserId:account.id,organizationId:selected.organization_id,feedKey:selected.feed_key,csv,confirmed:true});
      if(!reply.ok||!reply.receipt){error(reply);return;}
      setConfirmed(false);const listed=await listDrafts(account,selected.organization_id);
      if(listed)setMessage(reply.receipt.result==="inserted"?"비공개 초안을 저장했습니다. 아직 추천에 반영되지 않습니다.":"동일한 초안이 이미 있습니다. 중복 저장하지 않았습니다.");
    });
  }

  return <main lang="ko" className="mx-auto w-full min-w-0 max-w-4xl space-y-5 px-4 py-8">
    <header className="flex flex-wrap items-center justify-between gap-3"><Link href="/" className="text-xl font-black">FITMATCH</Link><div className="flex gap-3"><Link href="/seller/manage" className="text-sm underline">공개 상품 관리</Link><Link href="/seller/review" className="text-sm underline">검토자 페이지</Link><Link href="/seller/catalog" className="text-sm underline">기존 CSV 체험</Link></div></header>
    <section><h1 className="text-3xl font-bold">판매자 센터</h1><p className="mt-2 text-sm text-gray-600">상품과 사이즈별 실측을 등록합니다. 검토 전 초안은 내 판매 조직에만 공개되며 소비자 추천에는 반영되지 않습니다.</p><Link href="/seller/pilot" className="mt-2 inline-block text-sm underline">상품 데이터 파일럿 검사</Link></section>
    {!user?<section className="rounded-xl border p-5"><Link className={primary} href="/my-fit/account">계정 로그인</Link><p className="mt-3 text-sm text-gray-600">현재는 승인된 테스트 판매 조직만 이용할 수 있습니다.</p></section>:<>
      <section className="space-y-3 rounded-xl border p-5">
        <div className="flex flex-wrap justify-between gap-2"><p className="text-sm break-all">로그인: <strong>{user.email}</strong></p><Link className="text-sm underline" href="/my-fit/account">계정 관리</Link></div>
        {organizations.length===0?<p className="text-sm">접근 가능한 판매 조직이 없습니다. 운영자의 조직 배정이 필요합니다.</p>:<label className="block text-sm font-semibold">판매 조직<select className={field} disabled={busy} value={orgId} onChange={e=>{const next=e.target.value;setOrgId(next);clearDrafts();clearInput();if(next)void run(async()=>{await listDrafts(user,next);});}}><option value="">조직 선택</option>{organizations.map(o=><option key={o.organization_id} value={o.organization_id}>{o.name} · {o.role==="owner"?"소유자":o.role==="editor"?"편집자":"조회 전용"}</option>)}</select></label>}
        <div className="flex gap-2">{orgPage>0&&<button className={button} disabled={busy} onClick={()=>void run(()=>listOrganizations(user,orgPage-100))}>이전 조직</button>}{orgMore&&<button className={button} disabled={busy} onClick={()=>void run(()=>listOrganizations(user,orgPage+100))}>다음 조직</button>}</div>
      </section>
      {org&&<>
        <section className="space-y-4 rounded-xl border p-5">
          <h2 className="text-xl font-bold">상품 등록</h2>
          {!editable?<p className="text-sm">{org.role==="viewer"?"조회 전용 멤버는 상품을 등록할 수 없습니다.":"승인된 판매자 피드 식별자가 아직 없습니다."}</p>:<>
            <div className="flex gap-2" role="group" aria-label="등록 방식"><button className={button} type="button" aria-pressed={mode==="manual"} disabled={busy} onClick={()=>{setMode("manual");clearInput();}}>직접 등록</button><button className={button} type="button" aria-pressed={mode==="csv"} disabled={busy} onClick={()=>{setMode("csv");clearInput();}}>CSV 등록</button></div>
            {mode==="manual"?<ManualProduct key={orgId} feedKey={org.feed_key!} disabled={busy} onEdit={clearInput} onPreview={makePreview}/>:<>
              <p className="text-sm">판매자 ID: <strong>{org.feed_key}</strong> · 첫 열의 seller_id를 해당 값으로 작성하세요.</p>
              <a download="fitmatch-seller-template.csv" href={"data:text/csv;charset=utf-8,"+encodeURIComponent(sellerCsvHeader+"\n")} className="text-sm underline">빈 CSV 양식 다운로드</a>
              <label className="block text-sm">CSV 파일 (128KB 이하)<input type="file" accept=".csv,text/csv" disabled={busy} className="block w-full min-w-0" onChange={e=>{const file=e.target.files?.[0];e.target.value="";clearInput();if(!file)return;void run(async()=>{if(file.size>sellerCsvMaxBytes){setMessage("128KB 이하 파일을 선택해 주세요.");return;}try{makePreview(await file.text());}catch{setMessage("파일을 읽지 못했습니다.");}});}}/></label>
              <label className="block text-sm">CSV 내용<textarea rows={5} className={field+" font-mono text-xs"} disabled={busy} value={csv} onChange={e=>{setCsv(e.target.value);setPreview(null);setConfirmed(false);}}/></label>
              <button className={button} disabled={busy||!csv.trim()} onClick={()=>makePreview(csv)}>실측 미리보기</button>
            </>}
            {preview&&(!preview.ok?<ul className="space-y-1 text-sm text-red-700" role="alert">{preview.errors.slice(0,50).map((err,i)=><li key={i}>{err}</li>)}</ul>:<div className="space-y-3 border-t pt-4">
              <h3 className="font-bold">미리보기 · 상품 {preview.products.length}개 / 사이즈 {preview.sizeCount}개</h3>
              <Products products={preview.products}/>
              <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={confirmed} disabled={busy} onChange={e=>setConfirmed(e.target.checked)}/> 선택한 조직에 위 실측을 비공개 초안으로 저장하며, 아직 승인 또는 공개되지 않음을 확인합니다.</label>
              <button className={primary} disabled={busy||!confirmed} onClick={submit}>비공개 초안 저장</button>
            </div>)}
          </>}
        </section>
        <section className="space-y-3 rounded-xl border p-5"><div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-xl font-bold">등록한 초안</h2><button className={button} disabled={busy} onClick={()=>void run(async()=>{await listDrafts(user,orgId,draftPage);})}>목록 새로고침</button></div>
          {drafts.length===0&&!busy&&<p className="text-sm text-gray-600">등록한 초안이 없습니다.</p>}
          <ul className="divide-y">{drafts.map(d=><li key={d.draft_id} className="space-y-2 py-3">
            <p className="text-sm font-semibold">상품 {d.product_count}개 · {states[d.review_state]}</p><p className="text-xs text-gray-600">{d.created_at}</p>
            <button className={button} disabled={busy} onClick={()=>void run(async()=>{setDetail(null);const r=await requestAccount({action:"seller_get",expectedUserId:user.id,organizationId:orgId,draftId:d.draft_id});if(r.ok&&r.draft)setDetail(r.draft);else error(r);})}>실측 확인</button>
            {detail?.draft_id===d.draft_id&&<Products products={detail.products}/>}
            {d.review_reason&&<p className="text-sm break-words">반려 사유: {d.review_reason}</p>}
            {editable&&(["draft","cancelled","pending"].includes(d.review_state))&&<button className={button+" ml-2"} disabled={busy} onClick={()=>{
              const action=d.review_state==="pending"?"cancel":"request";
              if(!window.confirm(action==="request"?"실측표와 상품 URL을 확인했고, 검토자에게 검토를 요청하시겠습니까?":"검토 요청을 취소하시겠습니까?"))return;
              void run(async()=>{const r=await requestAccount({action:"seller_review_request",expectedUserId:user.id,organizationId:orgId,draftId:d.draft_id,request:action,confirmed:true});if(!r.ok){error(r);return;}if(await listDrafts(user,orgId,draftPage))setMessage(action==="request"?"검토를 요청했습니다. 승인될 때까지 공개되지 않습니다.":"검토 요청을 취소했습니다.");});
            }}>{d.review_state==="pending"?"검토 요청 취소":"검토 요청"}</button>}

          </li>)}</ul>
          <div className="flex gap-2">{draftPage>0&&<button className={button} disabled={busy} onClick={()=>void run(async()=>{await listDrafts(user,orgId,draftPage-20);})}>이전</button>}{draftMore&&<button className={button} disabled={busy} onClick={()=>void run(async()=>{await listDrafts(user,orgId,draftPage+20);})}>다음</button>}</div>
          <p className="text-xs text-gray-600">수정은 동일 상품 ID의 전체 사이즈표를 새 초안으로 등록하세요. 승인된 수정본만 공개 실측을 교체하며, 이전 승인 이력은 보존됩니다. 상품명·브랜드·URL 등 식별 정보 변경은 별도 검토가 필요합니다.</p>
        </section>
      </>}
    </>}
    {busy&&<p role="status" className="text-sm">처리 중…</p>}
    {message&&<p role="status" className="rounded-lg bg-gray-100 p-3 text-sm">{message}</p>}
  </main>;
}
