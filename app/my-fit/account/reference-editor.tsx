"use client";
import {useEffect,useRef,useState} from "react";
import {productMeasurementKeys,type MeasurementKey} from "../../../lib/product-storage";
import {parsePersonalCm,type PersonalCm,type PersonalReference} from "../../../lib/database/account-reference";
import {requestAccount,type AccountReply} from "../../../lib/database/account-client";
import type {AccountItem} from "../../../lib/database/account-pilot";
import {fitReferencesKey,parseReferences} from "../../../lib/fit-intake/references";
import {readFitProfile} from "../../../lib/fit-profile/profile";

const labels:Record<MeasurementKey,string>={waist:"허리 단면",hip:"엉덩이 단면",thigh:"허벅지 단면",rise:"밑위",hem:"밑단 단면",length:"총장"};
const button="rounded-lg border border-gray-300 px-3 py-2 text-sm font-semibold disabled:opacity-40";
const primary="rounded-lg bg-black px-4 py-3 text-sm font-semibold text-white disabled:opacity-40";
const draft=(cm:PersonalCm={})=>Object.fromEntries(productMeasurementKeys.map(k=>[k,cm[k]?.toString()??""])) as Record<MeasurementKey,string>;

export default function ReferenceEditor({item,userId,onClose,onError}:{item:AccountItem;userId:string;onClose:()=>void;onError:(reply:AccountReply)=>void}){
  const [reference,setReference]=useState<PersonalReference|null>(null);
  const [values,setValues]=useState(draft());
  const [confirmed,setConfirmed]=useState(false);
  const [busy,setBusy]=useState(true);
  const [ready,setReady]=useState(false);
  const [message,setMessage]=useState("");
  const [remove,setRemove]=useState(false);
  const pending=useRef(true);
  const controller=useRef<AbortController|null>(null);
  const onErrorRef=useRef(onError);
  // Keep the editor intentionally tied to the selected account and item.
  useEffect(()=>{onErrorRef.current=onError;},[onError]);
  useEffect(()=>{
    const c=new AbortController();controller.current=c;pending.current=true;
    void requestAccount({action:"reference_get",expectedUserId:userId,id:item.id},c.signal).then(reply=>{
      if(c.signal.aborted)return;
      if(reply.ok){setReference(reply.reference??null);setValues(draft(reply.reference?.measurements_cm));setReady(true);}
      else{setMessage("저장된 실측을 확인하지 못했습니다. 다시 열어 주세요.");onErrorRef.current(reply);}
      pending.current=false;setBusy(false);
    });
    return()=>controller.current?.abort();
  },[userId,item.id]);
  function fill(cm:PersonalCm,note:string){setValues(draft(cm));setConfirmed(false);setMessage(note);}
  function loadLocal(){
    try{
      const matches=parseReferences(localStorage.getItem(fitReferencesKey))?.filter(r=>r.name===item.input_text&&r.sizeLabel===item.purchased_size_label)??[];
      if(matches.length!==1){setMessage("이 옷과 이름·사이즈가 정확히 일치하는 확인된 로컬 실측이 한 벌이어야 합니다.");return;}
      const cm=parsePersonalCm(matches[0].measurementsCm);
      if(!cm){setMessage("확인된 실측을 사용할 수 없습니다.");return;}
      fill(cm,"로컬 실측을 불러왔습니다. 실제로 동일한 바지와 구매 사이즈인지 확인해 주세요.");
    }catch{setMessage("로컬 옷장을 읽을 수 없습니다.");}
  }
  function loadProfile(){
    try{
    const profile=readFitProfile(localStorage);
    const cm=profile?.confirmed?parsePersonalCm(profile.measurementsCm):null;
    if(!cm){setMessage("확인된 로컬 핏 프로필이 없습니다.");return;}
    fill(cm,"저장된 의류 실측입니다. 선택한 바지의 실측인지 확인해 주세요.");
    }catch{setMessage("로컬 핏 프로필을 읽을 수 없습니다.");}
  }
  async function run(action:"reference_save"|"reference_activate"|"reference_remove"){
    if(pending.current||!ready)return;
    let extra={};
    if(action==="reference_save"){
      const cm=parsePersonalCm(Object.fromEntries(productMeasurementKeys.filter(k=>values[k].trim()).map(k=>[k,Number(values[k])])));
      if(!confirmed||!cm){setMessage("의류 실측 3개 이상과 확인 동의가 필요합니다.");return;}
      extra={measurementsCm:cm,confirmed:true};
    }
    pending.current=true;setBusy(true);setMessage("");
    controller.current?.abort();const c=new AbortController();controller.current=c;
    try{
      const reply=await requestAccount({action,expectedUserId:userId,id:item.id,...extra},c.signal);
      if(c.signal.aborted)return;
      if(!reply.ok){onError(reply);setMessage("변경하지 못했습니다. 다시 시도해 주세요.");return;}
      const loaded=await requestAccount({action:"reference_get",expectedUserId:userId,id:item.id},c.signal);
      if(c.signal.aborted)return;
      if(loaded.ok){setReference(loaded.reference??null);setValues(draft(loaded.reference?.measurements_cm));setConfirmed(false);setRemove(false);setMessage(action==="reference_remove"?"개인 실측을 삭제했습니다.":"계정 추천 기준으로 저장했습니다.");}
      else{setReady(false);onError(loaded);setMessage("저장 상태를 다시 확인해 주세요.");}
    }finally{if(!c.signal.aborted){pending.current=false;setBusy(false);}}
  }
  return <section className="space-y-3 rounded-lg border border-gray-300 bg-gray-50 p-3" aria-label="개인 바지 실측 편집">
    <h3 className="font-semibold">개인 바지 실측 · {item.purchased_size_label}</h3>
    <p className="text-xs text-gray-600">내가 확인한 단면·길이(cm)만 저장합니다. 신체 치수나 공식 쇼핑몰 실측으로 취급하지 않습니다.</p>
    {reference&&<p className="text-sm font-semibold">{reference.is_active?"현재 계정 추천 기준":"저장된 개인 실측"}</p>}
    <div className="flex flex-wrap gap-2"><button type="button" className={button} disabled={busy||!ready} onClick={loadLocal}>동일한 로컬 옷 실측</button><button type="button" className={button} disabled={busy||!ready} onClick={loadProfile}>로컬 핏 불러오기</button></div>
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">{productMeasurementKeys.map(key=><label key={key} className="text-sm">{labels[key]} (cm)<input type="number" min="0.01" max="300" step="any" inputMode="decimal" value={values[key]} disabled={busy||!ready} className="w-full rounded border bg-white p-2" onChange={e=>{setValues(old=>({...old,[key]:e.target.value}));setConfirmed(false);}}/></label>)}</div>
    <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={confirmed} disabled={busy||!ready} onChange={e=>setConfirmed(e.target.checked)}/> 이 옷은 바지이며 위 숫자가 내 구매 사이즈의 의류 실측임을 확인하고 계정에 저장하는 데 동의합니다.</label>
    <div className="flex flex-wrap gap-2"><button type="button" className={primary} disabled={busy||!ready||!confirmed} onClick={()=>void run("reference_save")}>실측 저장 및 기준 설정</button>
      {reference&&!reference.is_active&&<button type="button" className={button} disabled={busy||!ready} onClick={()=>void run("reference_activate")}>저장된 실측을 기준으로 선택</button>}
      {reference&&!remove&&<button type="button" className={button} disabled={busy||!ready} onClick={()=>setRemove(true)}>개인 실측 삭제</button>}
      {remove&&<button type="button" className={button} disabled={busy||!ready} onClick={()=>void run("reference_remove")}>실측 삭제 확인</button>}
      <button type="button" className={button} disabled={busy} onClick={onClose}>닫기</button>
    </div>
    {message&&<p role="status" className="text-sm">{message}</p>}
  </section>;
}
