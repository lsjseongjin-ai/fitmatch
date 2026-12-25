"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { evaluateSellerPilot, pilotMaxBytes, type PilotResult } from "../../../lib/database/seller-pilot";
import { pilotExample } from "../../../lib/database/seller-pilot-example";

const button="rounded-lg border border-gray-300 px-4 py-2 text-sm font-semibold disabled:opacity-40";
const primary="rounded-lg bg-black px-4 py-2 text-sm font-semibold text-white disabled:opacity-40";
const labels={identity:"상품 URL 확인",duplicate_identity:"상품 식별 중복",missing_inventory:"옵션 목록 미확보",flat_unconfirmed:"단면 기준 미확인",missing_table:"표 미확보",parse_failed:"표 인식 실패",size_mismatch:"사이즈 목록 불일치",missing_measurements:"실측 누락",missing_price:"가격 누락",reference_missing:"독립 대조 미완료",reference_mismatch:"실측 대조 불일치",draft_invalid:"초안 양식 오류"};
const ratio=(n:number,d:number)=>d?`${n}/${d} (${Math.round(n/d*100)}%)`:"측정 대상 없음";
function download(name:string,data:string,type:string){
  const url=URL.createObjectURL(new Blob([data],{type}));
  const a=document.createElement("a");a.href=url;a.download=name;a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}

export default function SellerPilot(){
  const [result,setResult]=useState<PilotResult|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const revision=useRef(0);
  async function loadFile(file:File){
    const current=++revision.current;setResult(null);setError("");setBusy(true);
    try{
      if(file.size>pilotMaxBytes)throw new Error("1MB 이하 JSON 파일을 선택해 주세요.");
      const raw=new TextDecoder("utf-8",{fatal:true}).decode(await file.arrayBuffer());
      if(current===revision.current)setResult(evaluateSellerPilot(raw));
    }catch(e){if(current===revision.current)setError(e instanceof Error&&e.message.startsWith("1MB")?e.message:"UTF-8 JSON 파일을 읽지 못했습니다.");}
    finally{if(current===revision.current)setBusy(false);}
  }
  const metrics=result?.ok?result.metrics:null;
  return <main lang="ko" className="mx-auto w-full min-w-0 max-w-4xl space-y-5 px-4 py-8">
    <header className="flex flex-wrap items-center justify-between gap-3"><Link href="/seller/center" className="text-sm underline">판매자 센터</Link><Link href="/" className="text-lg font-black">FITMATCH</Link></header>
    <div><h1 className="text-3xl font-bold">상품 데이터 파일럿</h1><p className="mt-2 text-sm text-gray-600">제공받은 사이즈표와 별도로 대조한 실측을 검사합니다. 파일은 이 브라우저에서만 처리하며 초안 저장·공개를 실행하지 않습니다.</p></div>
    <section className="space-y-3 rounded-xl border p-4">
      <div className="flex flex-wrap gap-2"><button type="button" className={button} onClick={()=>{revision.current++;setBusy(false);setError("");setResult(evaluateSellerPilot(JSON.stringify(pilotExample)));}}>합성 예시 검사</button><button className={button} type="button" onClick={()=>download("fitmatch-pilot-example.json",JSON.stringify(pilotExample,null,2),"application/json")}>예시 양식 다운로드</button></div>
      <label className="block text-sm font-semibold">권한 확인한 파일럿 JSON (1MB 이하)<input className="mt-2 block w-full min-w-0 text-sm" type="file" accept=".json,application/json" onChange={e=>{const file=e.target.files?.[0];e.target.value="";if(file)void loadFile(file);}}/></label>
      <p className="text-xs text-gray-600">실제 자료는 판매자의 저장·재사용·표시 권한 및 증빙 참조를 확인한 뒤 사용하세요. 원본과 독립 대조 결과는 비공개로 관리하세요.</p>
      {busy&&<p role="status" className="text-sm">검사 중…</p>}
      {(error||result&&!result.ok)&&<p role="alert" className="text-sm text-red-700">{error||(result&&!result.ok?result.error:"")}</p>}
    </section>
    {result?.ok&&metrics&&<section className="space-y-4 rounded-xl border p-4" aria-label="파일럿 결과">
      <h2 className="text-xl font-bold">{result.mode==="synthetic"?"합성 예시 결과":"제공 자료 검사 결과"}</h2>
      <dl className="grid grid-cols-2 gap-3 rounded-lg bg-gray-50 p-3 sm:grid-cols-3">
        {[
          ["표 인식 상품",ratio(metrics.parsedProducts,metrics.attempts)],
          ["전체 실측 인식",ratio(metrics.completeProducts,metrics.attempts)],
          ["초안 준비 상품",ratio(metrics.readyProducts,metrics.attempts)],
          ["실측 칸 확보",ratio(metrics.recognizedCells,metrics.expectedSizes*6)],
          ["독립 대조 범위",ratio(metrics.comparedCells,metrics.expectedSizes*6)],
          ["대조값 일치",ratio(metrics.matchingCells,metrics.comparedCells)],
          ["옵션 목록 확보",ratio(metrics.knownInventoryProducts,metrics.attempts)],
          ["입력 소요 시간",metrics.meanSeconds===null?"미측정":`평균 ${metrics.meanSeconds}초 (${metrics.timedProducts}/${metrics.attempts}개)`],
        ].map(([label,value])=><div key={label}><dt className="text-xs text-gray-600">{label}</dt><dd className="mt-1 break-words text-base font-bold">{value}</dd></div>)}
      </dl>
      <p className="text-xs text-gray-600">실측 칸의 분모는 확인한 옵션 목록만 포함합니다. 일치율은 독립 대조에 실제로 사용된 값만 기준으로 하며 착용 적합도나 판매자 실측 정확도를 뜻하지 않습니다.</p>
      <ul className="space-y-2">{result.rows.map(row=><li key={row.attempt} className="rounded-lg border p-3 text-sm">
        <div className="flex flex-wrap justify-between gap-1"><strong>상품 {row.attempt} · {row.ready?"초안 준비":"보완 필요"}</strong><span>옵션 {row.parsedSizes}/{row.expectedSizes} · 실측 {row.recognizedCells}/{row.expectedSizes*6}</span></div>
        {row.reasons.length>0&&<p className="mt-1 text-gray-600">{row.reasons.map(r=>labels[r]).join(" · ")}</p>}
      </li>)}</ul>
      {result.csv?<><p className="text-sm">전체 상품 검사를 통과했습니다. 판매자 센터에서 CSV를 미리 본 뒤 비공개 초안으로 저장하고 별도 검토를 요청하세요.</p><button className={primary} type="button" onClick={()=>download("fitmatch-pilot-draft.csv",result.csv!,"text/csv;charset=utf-8")}>비공개 초안용 CSV 다운로드</button></>:
        <p className="rounded-lg bg-gray-100 p-3 text-sm">{result.exportBlocked==="synthetic"?"합성 예시는 상품 등록용 CSV를 만들지 않습니다.":result.exportBlocked==="incomplete"?"보완이 필요한 상품이 있어 전체 CSV 생성을 중단했습니다.": "등록 한도 또는 초안 형식을 확인해 주세요."}</p>}
      <button className={button} type="button" onClick={()=>download("fitmatch-pilot-report.json",JSON.stringify({mode:result.mode,metrics,rows:result.rows,exportBlocked:result.exportBlocked},null,2),"application/json")}>검사 요약 다운로드</button>
    </section>}
  </main>;
}
