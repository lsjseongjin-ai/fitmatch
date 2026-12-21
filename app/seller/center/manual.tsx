"use client";

import { useState } from "react";
import { audiences, pantsTypes } from "../../../lib/pants/attributes";
import { productMeasurementKeys } from "../../../lib/product-storage";
import { sellerCsvHeader, sellerCsvRow } from "../../../lib/database/seller-center";

const blank=()=>({size:"",price:"",waist:"",hip:"",thigh:"",rise:"",hem:"",length:""});
export const measurementLabels={waist:"허리 단면",hip:"엉덩이 단면",thigh:"허벅지 단면",rise:"밑위",hem:"밑단 단면",length:"총장"};
const field="w-full min-w-0 rounded-lg border border-gray-300 px-3 py-2";
const button="rounded-lg border border-gray-300 px-3 py-2 text-sm font-semibold disabled:opacity-40";

export default function ManualProduct({feedKey,disabled,onPreview,onEdit}:{feedKey:string;disabled:boolean;onPreview:(csv:string)=>void;onEdit:()=>void}){
  const [rows,setRows]=useState([blank()]);
  return <form className="min-w-0 space-y-3" onChange={onEdit} onSubmit={event=>{
    event.preventDefault();
    const data=new FormData(event.currentTarget);
    const value=(key:string)=>String(data.get(key)??"");
    const csv=[sellerCsvHeader,...rows.map(row=>sellerCsvRow([feedKey,value("product"),value("brand"),value("name"),value("audience"),value("pants"),row.size,row.price,...productMeasurementKeys.map(k=>row[k]),value("url")]))].join("\n");
    onPreview(csv);
  }}>
    <fieldset disabled={disabled} className="min-w-0 space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm">상품 ID<input name="product" className={field} required maxLength={64} pattern={"[A-Za-z0-9_\\-]+"} placeholder="denim-001"/></label>
        <label className="text-sm">브랜드<input name="brand" className={field} required maxLength={120}/></label>
        <label className="text-sm sm:col-span-2">상품명<input name="name" className={field} required maxLength={200}/></label>
        <label className="text-sm">대상<select name="audience" className={field}>{Object.entries(audiences).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
        <label className="text-sm">바지 종류<select name="pants" className={field}>{Object.entries(pantsTypes).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
        <label className="text-sm sm:col-span-2">상품 URL (선택)<input type="url" name="url" className={field} maxLength={1000} placeholder="https://..."/></label>
      </div>
      <p className="text-sm text-gray-600">바지를 평평하게 놓고 측정한 cm 값으로 작성하세요. 사이즈별 가격과 여섯 부위가 모두 필요합니다.</p>
      {rows.map((row,index)=><fieldset key={index} className="min-w-0 space-y-2 rounded-lg border border-gray-200 p-3">
        <legend className="px-1 text-sm font-bold">사이즈 {index+1}</legend>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {([["size","사이즈"],["price","가격 (원)"],...productMeasurementKeys.map(k=>[k,measurementLabels[k]+" (cm)"])] as [keyof typeof row,string][]).map(([key,label])=><label key={key} className="text-sm">{label}<input className={field} value={row[key]} required maxLength={key==="size"?50:32} inputMode={key==="size"?"text":key==="price"?"numeric":"decimal"} onChange={e=>setRows(old=>old.map((r,i)=>i===index?{...r,[key]:e.target.value}:r))}/></label>)}
        </div>
        {rows.length>1&&<button type="button" className={button} onClick={()=>{onEdit();setRows(old=>old.filter((_,i)=>i!==index));}}>이 사이즈 삭제</button>}
      </fieldset>)}
      <div className="flex flex-wrap gap-2"><button type="button" className={button} disabled={rows.length>=100} onClick={()=>{onEdit();setRows(old=>[...old,blank()]);}}>사이즈 추가</button><button className="rounded-lg bg-black px-4 py-2 text-sm font-semibold text-white">실측 미리보기</button></div>
    </fieldset>
  </form>;
}
