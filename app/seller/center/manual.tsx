"use client";

import { useState } from "react";
import { audiences, pantsTypes } from "../../../lib/pants/attributes";
import { productMeasurementKeys } from "../../../lib/product-storage";
import { sellerCsvHeader, sellerCsvRow } from "../../../lib/database/seller-center";

import { blankSellerRow as blank, sellerTableRows, applyCommonPrice } from "../../../lib/database/seller-table";
import { shopLink } from "../../../lib/fit-intake/shop-link";
import { tableExample } from "../../../lib/fit-intake/table";
export const measurementLabels={waist:"허리 단면",hip:"엉덩이 단면",thigh:"허벅지 단면",rise:"밑위",hem:"밑단 단면",length:"총장"};
const field="w-full min-w-0 rounded-lg border border-gray-300 px-3 py-2";
const button="rounded-lg border border-gray-300 px-3 py-2 text-sm font-semibold disabled:opacity-40";

export default function ManualProduct({feedKey,disabled,onPreview,onEdit}:{feedKey:string;disabled:boolean;onPreview:(csv:string)=>void;onEdit:()=>void}){
  const [rows,setRows]=useState([blank()]);
  const [pasted,setPasted]=useState("");
  const [unit,setUnit]=useState<"cm"|"inch">("cm");
  const [flat,setFlat]=useState(false);
  const [price,setPrice]=useState("");
  const [notice,setNotice]=useState("");
  const [error,setError]=useState(false);

  function importTable(){
    if(!flat)return;
    const parsed=sellerTableRows(pasted,unit);
    if(!parsed.ok){setError(true);setNotice(parsed.error);return;}
    if(rows.some(row=>Object.values(row).some(value=>value.trim()))&&
       !window.confirm("현재 작성한 사이즈·가격·실측을 붙여넣은 표로 교체할까요? 상품 정보는 유지됩니다."))return;
    onEdit();setRows(parsed.rows);setError(false);
    setNotice(`${parsed.rows.length}개 사이즈를 입력했습니다.${parsed.missing? ` 누락 실측 ${parsed.missing}개를 직접 채워 주세요.`:""} 가격과 원본 실측을 확인해 주세요.`);
  }
  function fillPrices(){
    const result=applyCommonPrice(rows,price);
    if(!result.ok){setError(true);setNotice(result.error);return;}
    if(result.filled){onEdit();setRows(result.rows);}
    setError(false);setNotice(result.filled?`${result.filled}개 빈 가격을 입력했습니다.`:"비어 있는 가격이 없습니다.");
  }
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
        <label className="text-sm sm:col-span-2">상품 URL (선택)<input type="url" name="url" className={field} maxLength={1000} placeholder="https://..." onBlur={e=>{const clean=shopLink(e.target.value)?.url;if(clean&&clean!==e.target.value){e.target.value=clean;onEdit();}}}/></label>
      </div>
      <details className="space-y-3 rounded-lg border border-gray-200 p-3">
        <summary className="cursor-pointer text-sm font-bold">사이즈표 붙여넣기</summary>
        <p className="text-sm text-gray-600">등록 권한이 있는 상품의 표 또는 사이즈별 실측 문장을 복사해 주세요. 없는 치수는 추정하지 않습니다.</p>
        <div><label htmlFor="seller-size-table" className="block text-sm">사이즈표</label><textarea id="seller-size-table" rows={4} maxLength={50000} className={field+" text-xs"} value={pasted} placeholder={tableExample} onChange={e=>{setPasted(e.target.value);setFlat(false);setNotice("");}}/></div>
        <label className="block text-sm">원본 단위<select className={field} value={unit} onChange={e=>{setUnit(e.target.value==="inch"?"inch":"cm");setFlat(false);setNotice("");}}><option value="cm">cm</option><option value="inch">inch</option></select></label>
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={flat} onChange={e=>setFlat(e.target.checked)}/> 원본의 너비가 둘레가 아닌 의류 단면 실측이며 선택한 단위가 맞습니다.</label>
        <button type="button" className={button} disabled={!pasted.trim()||!flat} onClick={importTable}>실측 입력란에 적용</button>
      </details>
      <div className="flex flex-wrap items-end gap-2">
        <label className="min-w-0 flex-1 text-sm">공통 가격 (원)<input className={field} inputMode="numeric" maxLength={32} value={price} onChange={e=>{setPrice(e.target.value);setNotice("");}}/></label>
        <button type="button" className={button} disabled={!price.trim()} onClick={fillPrices}>빈 가격에 적용</button>
      </div>
      {notice&&<p role={error?"alert":"status"} className={`break-words text-sm ${error?"text-red-700":"text-gray-700"}`}>{notice}</p>}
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
