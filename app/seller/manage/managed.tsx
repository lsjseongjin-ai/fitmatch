"use client";
import Link from "next/link";
import {useEffect,useRef,useState} from "react";
import {requestAccount,type AccountReply} from "../../../lib/database/account-client";
import type {ManagedProduct,ManagedSize,SellerOrganization,StockStatus} from "../../../lib/database/seller-center";
import type {AccountUser} from "../../../lib/database/account-pilot";
const btn="rounded-lg border px-3 py-2 text-sm font-semibold disabled:opacity-40";
const field="w-full rounded-lg border px-3 py-2";
const stockLabels={unknown:"재고 미확인",in_stock:"재고 있음",sold_out:"품절"};
type Edit={product:ManagedProduct;operation:"pause"|"resume"|"hold"|"release"|"offer";size?:ManagedSize};
export default function ManagedCatalog({reviewer}:{reviewer:boolean}){
  const [user,setUser]=useState<AccountUser|null>(null),[orgs,setOrgs]=useState<SellerOrganization[]>([]),[org,setOrg]=useState("");
  const [rows,setRows]=useState<ManagedProduct[]>([]),[page,setPage]=useState(0),[more,setMore]=useState(false),[orgPage,setOrgPage]=useState(0),[orgMore,setOrgMore]=useState(false);
  const [busy,setBusy]=useState(true),[message,setMessage]=useState(""),[edit,setEdit]=useState<Edit|null>(null);
  const [price,setPrice]=useState(""),[stock,setStock]=useState<StockStatus>("unknown"),[reason,setReason]=useState(""),[confirmed,setConfirmed]=useState(false);
  const lock=useRef(false);
  function fail(r:AccountReply){
    setRows([]);setEdit(null);
    if(["signed_out","account_changed","seller_forbidden"].includes(r.reason??"")){setUser(null);setOrgs([]);setOrg("");}
    setMessage(r.reason==="review_conflict"?"다른 변경이 먼저 반영되었습니다. 새로고침 후 다시 시도하세요.":"권한 또는 연결 상태를 확인하고 다시 시도하세요.");
  }
  async function run(fn:()=>Promise<void>){if(lock.current)return;lock.current=true;setBusy(true);setMessage("");try{await fn();}finally{lock.current=false;setBusy(false);}}
  async function load(account:AccountUser,id:string,next=0){
    setRows([]);setEdit(null);
    const r=await requestAccount({action:"managed_list",expectedUserId:account.id,organizationId:reviewer?null:id,reviewer,offset:next});
    if(r.ok&&r.managed){setRows(r.managed);setMore(r.hasMore===true);setPage(next);return true;}fail(r);return false;
  }
  async function organizations(account:AccountUser,next:number){
    setOrg("");setRows([]);setEdit(null);setOrgs([]);
    const r=await requestAccount({action:"seller_organizations",expectedUserId:account.id,offset:next});
    if(r.ok&&r.organizations){setOrgs(r.organizations);setOrgPage(next);setOrgMore(r.hasMore===true);}else fail(r);
  }
  useEffect(()=>{
    let active=true;let abort:AbortController|null=null;
    async function init(){
      if(lock.current)return;
      lock.current=true;setBusy(true);setUser(null);setRows([]);setOrgs([]);setOrg("");setEdit(null);setMessage("");
      abort=new AbortController();
      const s=await requestAccount({action:"session"},abort.signal);
      if(!active)return;
      if(s.ok&&s.user){
        const r=await requestAccount(reviewer?{action:"managed_list",expectedUserId:s.user.id,organizationId:null,reviewer:true,offset:0}:{action:"seller_organizations",expectedUserId:s.user.id,offset:0},abort.signal);
        if(!active)return;
        if(r.ok){setUser(s.user);if(reviewer){setRows(r.managed??[]);setPage(0);setMore(r.hasMore===true);}else{setOrgs(r.organizations??[]);setOrgPage(0);setOrgMore(r.hasMore===true);}}
        else setMessage("이 페이지를 이용할 권한이 없거나 연결되지 않았습니다.");
      }else setMessage("로그인 상태를 확인해 주세요.");
      lock.current=false;setBusy(false);
    }
    const visible=()=>{if(document.visibilityState==="visible")void init();};
    void init();document.addEventListener("visibilitychange",visible);return()=>{active=false;abort?.abort();lock.current=false;document.removeEventListener("visibilitychange",visible);};
  },[reviewer]);
  function open(e:Edit){setEdit(e);setReason("");setPrice(String(e.size?.price_krw??""));setStock(e.size?.stock_status??"unknown");setConfirmed(false);}
  const canEdit=reviewer||orgs.find(o=>o.organization_id===org)?.role!=="viewer";
  const actions={pause:"판매 중단",resume:"판매 재개",hold:"관리자 차단",release:"관리자 차단 해제",offer:"가격·재고 수정"};
  return <main className="mx-auto max-w-4xl space-y-5 px-4 py-8" lang="ko">
    <header className="flex flex-wrap justify-between"><Link href="/" className="text-xl font-black">FITMATCH</Link><Link href={reviewer?"/seller/review":"/seller/center"} className="underline">{reviewer?"검토자 페이지":"판매자 센터"}</Link></header>
    <h1 className="text-3xl font-bold">{reviewer?"공개 상품 운영":"공개 상품 관리"}</h1>
    <p className="text-sm text-gray-600">실측 변경은 새 검토 요청이 필요합니다. 재고는 판매자가 직접 등록한 상태이며 실시간 연동이 아닙니다.</p>
    {!user&&<Link href="/my-fit/account" className={btn}>계정 로그인</Link>}
    {user&&!reviewer&&<section className="space-y-2"><label className="block">판매 조직<select className={field} value={org} disabled={busy} onChange={e=>{const id=e.target.value;setOrg(id);setRows([]);setEdit(null);if(id)void run(()=>load(user,id).then(()=>{}));}}><option value="">조직 선택</option>{orgs.map(o=><option key={o.organization_id} value={o.organization_id}>{o.name} · {o.role}</option>)}</select></label>
      <button className={btn} disabled={busy||orgPage===0} onClick={()=>void run(()=>organizations(user,orgPage-100))}>이전 조직</button> <button className={btn} disabled={busy||!orgMore} onClick={()=>void run(()=>organizations(user,orgPage+100))}>다음 조직</button></section>}
    {user&&(reviewer||org)&&<section className="space-y-3"><button className={btn} disabled={busy} onClick={()=>void run(async()=>{await load(user,org,page);})}>새로고침</button>
      {!rows.length&&!busy&&<p>표시할 승인 상품이 없습니다.</p>}
      {rows.map(p=><article key={p.product_id} className="space-y-3 rounded-xl border p-4">
        <h2 className="text-lg font-bold break-words">{p.brand} · {p.name}</h2><p className="text-sm">{p.organization_name} · {p.seller_paused?"판매 중단":"판매자 중단 없음"} · {p.reviewer_hold?"관리자 차단":"관리자 차단 없음"} · {p.publication_state==="published"?"실측 승인":"비공개"}</p>
        {canEdit&&<button className={btn} disabled={busy} onClick={()=>open({product:p,operation:reviewer?(p.reviewer_hold?"release":"hold"):(p.seller_paused?"resume":"pause")})}>{reviewer?(p.reviewer_hold?actions.release:actions.hold):(p.seller_paused?actions.resume:actions.pause)}</button>}
        <ul className="divide-y">{p.sizes.map(s=><li key={s.size_id} className="flex flex-wrap items-center justify-between gap-2 py-2"><span>{s.size_label} · {s.price_krw.toLocaleString("ko-KR")}원 · {stockLabels[s.stock_status]}</span>{!reviewer&&canEdit&&<button className={btn} disabled={busy} onClick={()=>open({product:p,operation:"offer",size:s})}>가격·재고 수정</button>}</li>)}</ul>
        {edit?.product.product_id===p.product_id&&<div className="space-y-2 border-t pt-3"><h3 className="font-semibold">{actions[edit.operation]} {edit.size?.size_label}</h3>
          {edit.operation==="offer"&&<><label className="block">가격(원)<input className={field} inputMode="numeric" value={price} onChange={e=>{setPrice(e.target.value);setConfirmed(false);}}/></label><label className="block">재고<select aria-label="재고" className={field} value={stock} onChange={e=>{setStock(e.target.value as StockStatus);setConfirmed(false);}}>{Object.entries(stockLabels).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label></>}
          <label className="block">변경 사유<input className={field} maxLength={500} value={reason} onChange={e=>{setReason(e.target.value);setConfirmed(false);}}/></label>
          <label className="flex gap-2"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>추천 노출에 영향을 줄 수 있는 변경임을 확인했습니다.</label>
          <button className={btn} disabled={busy||!reason.trim()||!confirmed||(edit.operation==="offer"&&(!/^\d+$/.test(price)||!Number.isSafeInteger(Number(price))))} onClick={()=>void run(async()=>{
            const r=await requestAccount({action:"managed_update",expectedUserId:user.id,productId:p.product_id,draftId:p.draft_id,revision:p.revision,operation:edit.operation,sizeId:edit.size?.size_id??null,price:edit.operation==="offer"?Number(price):null,stock:edit.operation==="offer"?stock:null,reason,confirmed:true});
            if(!r.ok){fail(r);return;}if(await load(user,org,page))setMessage("변경이 저장되었습니다.");
          })}>변경 저장</button> <button className={btn} disabled={busy} onClick={()=>setEdit(null)}>취소</button>
        </div>}
      </article>)}
      <button className={btn} disabled={busy||page===0} onClick={()=>void run(async()=>{await load(user,org,page-20);})}>이전</button> <button className={btn} disabled={busy||!more} onClick={()=>void run(async()=>{await load(user,org,page+20);})}>다음</button>
    </section>}
    <p role="status">{busy?"불러오는 중…":message}</p>
  </main>;
}
