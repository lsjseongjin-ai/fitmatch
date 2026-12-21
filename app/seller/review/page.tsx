"use client";

import Link from "next/link";
import { useEffect,useRef,useState } from "react";
import { requestAccount, type AccountReply } from "../../../lib/database/account-client";
import type { AccountUser } from "../../../lib/database/account-pilot";
import type { ReviewQueueItem, SellerDraftDetail } from "../../../lib/database/seller-center";
import Products from "../center/products";

const button="rounded-lg border border-gray-300 px-4 py-2 text-sm font-semibold disabled:opacity-40";
const primary="rounded-lg bg-black px-4 py-2 text-sm font-semibold text-white disabled:opacity-40";
const field="w-full min-w-0 rounded-lg border border-gray-300 px-3 py-2";
const errors:Record<string,string>={seller_forbidden:"승인받은 독립 검토자만 이용할 수 있습니다.",signed_out:"계정 로그인이 필요합니다.",account_changed:"계정이 바뀌었습니다. 다시 확인하세요.",not_found:"이미 처리되었거나 조회할 수 없는 초안입니다.",review_conflict:"다른 결정이 먼저 반영되었습니다. 최신 초안을 요청하거나 반려하세요.",identity_conflict:"기존 상품의 브랜드·이름·URL·분류가 변경되었습니다. 상품 식별 정보를 별도로 확인하세요.",invalid_request:"공개 URL, 검토 기록 및 확인 항목을 점검하세요.",unavailable:"검토 기능에 연결할 수 없습니다. 다시 시도하세요."};

export default function ReviewPage(){
  const [user,setUser]=useState<AccountUser|null>(null),[allowed,setAllowed]=useState(false);
  const [queue,setQueue]=useState<ReviewQueueItem[]>([]),[page,setPage]=useState(0),[more,setMore]=useState(false);
  const [detail,setDetail]=useState<SellerDraftDetail|null>(null),[reason,setReason]=useState(""),[evidence,setEvidence]=useState("");
  const [confirmed,setConfirmed]=useState(false),[decision,setDecision]=useState<"publish"|"reject">("publish");
  const [busy,setBusy]=useState(true),[message,setMessage]=useState("");
  const pending=useRef(false);
  function clearDetail(){setDetail(null);setReason("");setEvidence("");setConfirmed(false);setDecision("publish");}
  function fail(r:AccountReply){if(["seller_forbidden","signed_out","account_changed"].includes(r.reason??"")){setAllowed(false);setQueue([]);clearDetail();}setMessage(errors[r.reason??""]??"요청을 완료하지 못했습니다.");}
  async function load(account:AccountUser,next=0){
    clearDetail();
    const r=await requestAccount({action:"review_queue",expectedUserId:account.id,offset:next});
    if(!r.ok||!r.queue){fail(r);return false;}
    setQueue(r.queue);setPage(next);setMore(r.hasMore===true);setAllowed(true);return true;
  }
  async function run(task:()=>Promise<void>){if(pending.current)return;pending.current=true;setBusy(true);setMessage("");try{await task();}finally{pending.current=false;setBusy(false);}}
  useEffect(()=>{
    let active=true;let abort:AbortController|null=null;
    async function init(){
      if(pending.current)return;
      pending.current=true;setBusy(true);setAllowed(false);setUser(null);setQueue([]);setDetail(null);setReason("");setEvidence("");setConfirmed(false);setDecision("publish");setMessage("");
      abort=new AbortController();
      const s=await requestAccount({action:"session"},abort.signal);
      if(!active)return;
      if(s.ok&&s.user){
        setUser(s.user);
        const r=await requestAccount({action:"review_queue",expectedUserId:s.user.id,offset:0},abort.signal);
        if(!active)return;
        if(r.ok&&r.queue){setAllowed(true);setQueue(r.queue);setPage(0);setMore(r.hasMore===true);}
        else setMessage(errors[r.reason??""]??"검토 목록을 불러오지 못했습니다.");
      }else setMessage(errors[s.reason??""]??"로그인 상태를 확인할 수 없습니다.");
      pending.current=false;setBusy(false);
    }
    const visible=()=>{if(document.visibilityState==="visible")void init();};
    void init();document.addEventListener("visibilitychange",visible);
    return()=>{active=false;abort?.abort();pending.current=false;document.removeEventListener("visibilitychange",visible);};
  },[]);
  return <main className="mx-auto w-full min-w-0 max-w-4xl space-y-5 px-4 py-8" lang="ko">
    <header className="flex flex-wrap justify-between gap-2"><Link href="/" className="text-xl font-black">FITMATCH</Link><Link href="/seller/operations" className="text-sm underline">공개 상품 운영</Link><Link href="/seller/center" className="text-sm underline">판매자 센터</Link></header>
    <section><h1 className="text-3xl font-bold">상품 실측 검토</h1><p className="mt-2 text-sm text-gray-600">검토자가 실제 상품 식별, 사이즈표 및 데이터 사용 권한을 확인한 뒤 승인합니다. 승인된 실측만 공개 추천에 반영됩니다.</p></section>
    {!user&&<Link className={primary} href="/my-fit/account">계정 로그인</Link>}
    {user&&allowed&&<section className="space-y-3 rounded-xl border p-5">
      <div className="flex justify-between gap-2"><h2 className="text-xl font-bold">검토 대기</h2><button className={button} disabled={busy} onClick={()=>void run(async()=>{await load(user,page);})}>새로고침</button></div>
      {!queue.length&&<p className="text-sm text-gray-600">검토 요청이 없습니다.</p>}
      <ul className="divide-y">{queue.map(row=><li className="space-y-3 py-3" key={row.draft_id}>
        <p className="font-semibold break-words">{row.organization_name} · 상품 {row.product_count}개</p><p className="text-xs text-gray-600">{row.created_at}</p>
        <button className={button} disabled={busy} onClick={()=>void run(async()=>{clearDetail();const r=await requestAccount({action:"review_detail",expectedUserId:user.id,draftId:row.draft_id});if(r.ok&&r.draft)setDetail(r.draft);else fail(r);})}>초안 검토</button>
        {detail?.draft_id===row.draft_id&&<div className="space-y-3 border-t pt-3">
          <Products products={detail.products}/>
          <label className="block text-sm">결정<select className={field} disabled={busy} value={decision} onChange={e=>{setDecision(e.target.value as "publish"|"reject");setConfirmed(false);}}><option value="publish">승인 및 공개</option><option value="reject">반려</option></select></label>
          <label className="block text-sm">{decision==="publish"?"상품 식별·실측표 확인 근거":"반려 사유"}<input className={field} maxLength={500} disabled={busy} value={reason} onChange={e=>{setReason(e.target.value);setConfirmed(false);}}/></label>
          {decision==="publish"&&<label className="block text-sm">저장·재사용·표시 권한 확인 근거<input className={field} maxLength={1000} disabled={busy} value={evidence} onChange={e=>{setEvidence(e.target.value);setConfirmed(false);}}/></label>}
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={confirmed} disabled={busy} onChange={e=>setConfirmed(e.target.checked)}/>{decision==="publish"?"실제 상품과 여섯 부위의 단면·길이 규약, 데이터 사용 권한, 전체 사이즈표를 확인했습니다. 기존 표에서 누락된 사이즈는 공개 추천에서 제외됩니다.":"이 사유로 비공개 초안을 반려하는 데 동의합니다."}</label>
          <button type="button" className={primary} disabled={busy||!confirmed||!reason.trim()||(decision==="publish"&&!evidence.trim())} onClick={()=>void run(async()=>{
            const r=await requestAccount({action:"review_decide",expectedUserId:user.id,draftId:row.draft_id,decision,reason,evidence:decision==="publish"?evidence:"",confirmed:true});
            if(!r.ok){setConfirmed(false);fail(r);return;}
            if(await load(user,page))setMessage(decision==="publish"?"승인된 실측을 공개 추천에 반영했습니다.":"초안을 반려했습니다.");
          })}>{decision==="publish"?"승인 및 공개":"반려 확정"}</button>
        </div>}
      </li>)}</ul>
      <div className="flex gap-2">{page>0&&<button className={button} disabled={busy} onClick={()=>void run(async()=>{await load(user,page-20);})}>이전</button>}{more&&<button className={button} disabled={busy} onClick={()=>void run(async()=>{await load(user,page+20);})}>다음</button>}</div>
    </section>}
    {busy&&<p role="status">처리 중…</p>}{message&&<p role="status" className="rounded-lg bg-gray-100 p-3 text-sm">{message}</p>}
  </main>;
}
