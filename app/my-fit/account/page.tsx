"use client";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { previewWardrobeImport, selectWardrobeImport, wardrobeImportKey, type WardrobeImportPreview } from "../../../lib/database/wardrobe-import";
import type { AccountUser, AccountItem } from "../../../lib/database/account-pilot";
import { requestAccount as request, type AccountReply as Reply } from "../../../lib/database/account-client";
import ReferenceEditor from "./reference-editor";

const button="rounded-lg border border-gray-300 px-4 py-3 text-sm font-semibold disabled:opacity-40";
const primary="rounded-lg bg-black px-4 py-3 text-sm font-semibold text-white disabled:opacity-40";
const field="w-full rounded-lg border border-gray-300 px-3 py-3";
const errors:Record<string,string>={
  unavailable:"계정 기능에 연결할 수 없습니다. 기존 로컬 옷장은 계속 사용할 수 있습니다.",
  signed_out:"로그인해 주세요. 세션이 만료되었을 수 있습니다.",
  invalid_credentials:"유효한 이메일과 8자 이상 비밀번호를 입력해 주세요.",
  auth_failed:"가입 또는 로그인에 실패했습니다. 입력을 확인해 주세요.",
  rate_limited:"요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.",
  invalid_request:"요청 또는 옷 정보를 확인해 주세요.",
  account_changed:"다른 계정으로 변경되었습니다. 다시 로그인한 뒤 확인해 주세요.",
};
const resultText:Record<string,string>={inserted:"추가 완료",unchanged:"이미 저장됨",conflict:"기존 값과 충돌 · 원본 유지",deleted:"삭제된 옷 · 복원하지 않음"};

export default function AccountPage(){
  const [user,setUser]=useState<AccountUser|null>(null);
  const [busy,setBusy]=useState(true);
  const [available,setAvailable]=useState(true);
  const [email,setEmail]=useState("");
  const [password,setPassword]=useState("");
  const [message,setMessage]=useState("");
  const [items,setItems]=useState<AccountItem[]>([]);
  const [offset,setOffset]=useState(0);
  const [more,setMore]=useState(false);
  const [preview,setPreview]=useState<WardrobeImportPreview|null>(null);
  const [selected,setSelected]=useState<string[]>([]);
  const [confirmed,setConfirmed]=useState(false);
  const [results,setResults]=useState<Record<string,string>>({});
  const [deleting,setDeleting]=useState<string|null>(null);
  const [editing,setEditing]=useState<string|null>(null);
  const pending=useRef(true);
  const currentUser=useRef<string|null>(null);
  function clearPrivate(){
    setItems([]);setOffset(0);setMore(false);setPreview(null);setSelected([]);setConfirmed(false);setResults({});setDeleting(null);setEditing(null);
  }
  function assign(next:AccountUser|null){
    if(currentUser.current!==next?.id){clearPrivate();currentUser.current=next?.id??null;}
    setUser(next);
  }
  function handleError(reply:Reply){
    if(reply.reason==="signed_out"||reply.reason==="account_changed")assign(null);
    if(reply.reason==="unavailable")setAvailable(false);
    setMessage(errors[reply.reason??""]??"요청을 완료하지 못했습니다.");
  }
  async function list(account:AccountUser,page=0){
    const reply=await request({action:"list",expectedUserId:account.id,offset:page});
    if(!reply.ok||!Array.isArray(reply.items)){handleError(reply);return;}
    setItems(reply.items);setOffset(page);setMore(reply.hasMore===true);setAvailable(true);
  }
  useEffect(()=>{
    let active=true;
    async function initialize(){
      pending.current=true;setBusy(true);
      const reply=await request({action:"session"});
      if(!active)return;
      const next=reply.ok&&reply.user?reply.user:null;
      if(currentUser.current!==next?.id){
        setItems([]);setOffset(0);setMore(false);setPreview(null);setSelected([]);setConfirmed(false);setResults({});setDeleting(null);setEditing(null);
      }
      currentUser.current=next?.id??null;setUser(next);
      if(next){
        const loaded=await request({action:"list",expectedUserId:next.id,offset:0});
        if(!active)return;
        if(loaded.ok&&Array.isArray(loaded.items)){setItems(loaded.items);setOffset(0);setMore(loaded.hasMore===true);setAvailable(true);}
        else{
          setMessage(errors[loaded.reason??""]??"목록을 읽지 못했습니다.");
          if(loaded.reason==="signed_out"||loaded.reason==="account_changed"){
            currentUser.current=null;setUser(null);setItems([]);setPreview(null);setSelected([]);setConfirmed(false);setResults({});setDeleting(null);setEditing(null);
          }
        }
      }else if(reply.reason!=="signed_out"){setAvailable(false);setMessage(errors[reply.reason??""]??"연결에 실패했습니다.");}
      pending.current=false;setBusy(false);
    }
    function onVisible(){if(document.visibilityState==="visible"&&!pending.current)void initialize();}
    void initialize();
    document.addEventListener("visibilitychange",onVisible);
    return()=>{active=false;document.removeEventListener("visibilitychange",onVisible);};
  },[]);
  async function run(task:()=>Promise<void>){
    if(pending.current)return;
    pending.current=true;setBusy(true);setMessage("");
    try{await task();}finally{pending.current=false;setBusy(false);}
  }
  function auth(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    const submitter=(event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement|null;
    const action=submitter?.value==="signup"?"signup":"login";
    void run(async()=>{
      const reply=await request({action,email:email.trim(),password});setPassword("");
      if(!reply.ok){handleError(reply);return;}
      setAvailable(true);
      if(action==="signup"){assign(null);setMessage("가입 요청을 완료했습니다. 이메일 확인이 필요할 수 있습니다. 로그인해 주세요.");return;}
      if(reply.user){assign(reply.user);await list(reply.user);}
    });
  }
  function makePreview(){
    try{const next=previewWardrobeImport(window.localStorage);setPreview(next);setSelected([]);setConfirmed(false);setResults({});setMessage(next.status==="blocked"?"로컬 옷장을 안전하게 읽을 수 없습니다. 원본은 변경하지 않았습니다.":"옮길 옷을 선택하세요.");}
    catch{setMessage("이 브라우저에서 옷장을 읽을 수 없습니다.");}
  }
  function submitImport(){
    if(!user||!preview)return;
    const selection=selectWardrobeImport(preview,selected,confirmed);
    if(!selection.ok){setMessage("옷 선택과 저장 동의가 필요합니다.");return;}
    const account=user;
    void run(async()=>{
      const reply=await request({action:"import",expectedUserId:account.id,items:selection.args.p_items,confirmed:true});
      if(!reply.ok||!reply.rows){handleError(reply);return;}
      setResults(Object.fromEntries(reply.rows.map(row=>[JSON.stringify([row.legacy_key,row.legacy_id]),resultText[row.result]??"확인 필요"])));
      setConfirmed(false);setMessage("저장 결과를 확인하세요. 이 브라우저의 원래 옷장은 그대로 유지됩니다.");await list(account);
    });
  }
  return <main className="mx-auto max-w-3xl space-y-5 px-4 py-8">
    <header className="flex flex-wrap items-center justify-between gap-3"><Link href="/" className="text-xl font-black">FITMATCH</Link><Link href="/my-fit" className="text-sm underline">MY FIT 로컬 옷장</Link></header>
    <section><h1 className="text-3xl font-bold">계정 옷장</h1><p className="mt-2 text-sm text-gray-600">로그인하면 선택한 옷 정보를 계정에 보관할 수 있습니다. 개발용 계정에서 옷 정보와 직접 확인한 바지 실측을 보관하고 추천 기준으로 사용할 수 있습니다.</p></section>
    {!user?<section className="rounded-xl border border-gray-200 bg-white p-5">
      {!available&&<p className="mb-4 text-sm">계정 연결이 꺼져 있거나 연결되지 않았습니다. 실제 개인정보 대신 테스트 계정을 사용하세요.</p>}
      <form onSubmit={auth} className="space-y-3">
        <label className="block text-sm font-semibold">이메일<input type="email" required autoComplete="email" value={email} onChange={e=>setEmail(e.target.value)} className={field} disabled={busy}/></label>
        <label className="block text-sm font-semibold">비밀번호<input type="password" required minLength={8} maxLength={128} autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)} className={field} disabled={busy}/></label>
        <div className="flex gap-2"><button className={primary} disabled={busy} value="login">로그인</button><button className={button} disabled={busy} value="signup">테스트 계정 가입</button></div>
      </form>
    </section>:<>
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-gray-200 bg-white p-5"><p className="text-sm break-all">로그인: <strong>{user.email}</strong></p><button className={button} disabled={busy} onClick={()=>void run(async()=>{const reply=await request({action:"logout"});if(reply.ok){assign(null);setMessage("로그아웃했습니다.");}else handleError(reply);})}>로그아웃</button></section>
      <section className="space-y-3 rounded-xl border border-gray-200 bg-white p-5">
        <h2 className="text-xl font-bold">이 브라우저의 옷 가져오기</h2><p className="text-sm text-gray-600">선택한 이름·상품 링크 및 구매 사이즈만 전송합니다. 실측은 가져온 옷에서 별도로 확인·저장할 수 있으며 원본은 삭제하지 않습니다.</p>
        <button className={button} disabled={busy} onClick={makePreview}>옮길 옷 미리보기</button>
        {preview?.status==="ready"&&<>
          {preview.skipped.length>0&&<p className="text-sm">안전하게 옮길 수 없는 {preview.skipped.length}개 항목은 제외했습니다.</p>}
          {!preview.rows.length?<p className="text-sm">가져올 수 있는 옷이 없습니다.</p>:<>
            <ul className="divide-y">{preview.rows.map(row=>{const key=wardrobeImportKey(row);return <li key={key} className="py-3"><label className="flex gap-3 text-sm"><input type="checkbox" disabled={busy} checked={selected.includes(key)} onChange={e=>{setConfirmed(false);setSelected(old=>e.target.checked?[...old,key]:old.filter(x=>x!==key));}}/><span className="min-w-0 break-all">{row.input_text} · {row.purchased_size_label}{results[key]&&<span className="block text-xs text-gray-600">{results[key]}</span>}</span></label></li>;})}</ul>
            <label className="flex items-start gap-2 text-sm"><input type="checkbox" disabled={busy||!selected.length} checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/> 선택한 {selected.length}개를 현재 로그인한 계정에 저장하는 데 동의합니다.</label>
            <button className={primary} disabled={busy||!selected.length||!confirmed} onClick={submitImport}>선택한 옷 저장</button>
          </>}
        </>}
      </section>
      <section className="space-y-3 rounded-xl border border-gray-200 bg-white p-5">
        <div className="flex justify-between gap-2"><h2 className="text-xl font-bold">계정에 저장한 옷</h2><button className="text-sm underline disabled:opacity-40" disabled={busy} onClick={()=>void run(()=>list(user,offset))}>새로고침</button></div>
        {!items.length&&<p className="text-sm text-gray-600">저장된 옷이 없습니다.</p>}
        <ul className="divide-y">{items.map(row=><li className="space-y-2 py-3" key={row.id}><p className="break-all font-semibold">{row.input_text} · {row.purchased_size_label}</p><p className="text-xs text-gray-600">의류 실측 확인 후 추천 기준으로 설정할 수 있습니다.</p><button className={button} disabled={busy} onClick={()=>{setEditing(row.id);setDeleting(null);}}>개인 실측 확인·설정</button>{editing===row.id&&<ReferenceEditor key={user.id+":"+row.id} item={row} userId={user.id} onClose={()=>setEditing(null)} onError={handleError}/>}{deleting===row.id?<div className="flex flex-wrap gap-2"><button className={primary} disabled={busy} onClick={()=>void run(async()=>{const reply=await request({action:"delete",expectedUserId:user.id,id:row.id});setDeleting(null);setEditing(null);if(!reply.ok)handleError(reply);else{setMessage(reply.deleted?"계정 옷장에서 삭제했습니다.":"이미 삭제되었거나 없는 항목입니다.");await list(user);}})}>삭제 확인</button><button className={button} disabled={busy} onClick={()=>setDeleting(null)}>취소</button></div>:<button className="text-sm underline" disabled={busy} onClick={()=>setDeleting(row.id)}>계정에서 삭제</button>}</li>)}</ul>
        <div className="flex flex-wrap gap-2"><Link href="/fit-search/server" className={button}>맞춤 상품 찾기</Link><Link href="/size-check/server" className={button}>구매 전 사이즈 확인</Link></div>
        <div className="flex gap-2">{offset>0&&<button className={button} disabled={busy} onClick={()=>void run(()=>list(user,offset-100))}>이전</button>}{more&&<button className={button} disabled={busy} onClick={()=>void run(()=>list(user,offset+100))}>다음</button>}</div>
      </section>
    </>}
    {busy&&<p role="status" className="text-sm">처리 중…</p>}
    {message&&<p role="status" className="rounded-lg bg-gray-100 p-3 text-sm">{message}</p>}
  </main>;
}
