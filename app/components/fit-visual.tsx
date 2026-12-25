"use client";

import { useState } from "react";
import Link from "next/link";
import { addCartItem, updateCart, type CartItem } from "../../lib/cart/storage";
import { productMeasurementKeys, type MeasurementKey } from "../../lib/product-storage";
import "./fit-visual.css";

type Measurements=Partial<Record<MeasurementKey,number>>;
type VisualMatch={product:{sizeLabel?:string;measurements:Measurements};score:number;differences:Measurements};
export const fitLabels:Record<MeasurementKey,string>={waist:"허리",hip:"엉덩이",thigh:"허벅지",rise:"밑위",hem:"밑단",length:"총장"};
function difference(value:number) { return value===0?"0.0":(value>0?"+":"")+value.toFixed(1); }
function direction(key:MeasurementKey,value:number) {
  if(Math.abs(value)<0.05)return "동일";
  return key==="length"||key==="rise" ? value>0?"길어요":"짧아요" : value>0?"넓어요":"좁아요";
}
const points:Record<MeasurementKey, {side:"left"|"right";top:string}> = {
  waist:{side:"left",top:"29%"},hip:{side:"right",top:"38%"},rise:{side:"left",top:"45%"},
  thigh:{side:"right",top:"57%"},hem:{side:"left",top:"88%"},length:{side:"right",top:"87%"},
};
export function FitVisual({match,reference,recommended,children}:{match:VisualMatch;reference:Measurements;recommended:boolean;children?:React.ReactNode}) {
  return <div className="fv-panel">
    <div className="sc-recommendation fv-heading">
      <div><p className="sc-label">{recommended?"추천 사이즈":"선택 사이즈"}</p><p className="sc-size">{match.product.sizeLabel??"미표기"}</p></div>
      <div className="sc-right"><p className="sc-score">{match.score}<span className="sc-label">점</span></p><p className="sc-muted">실측 유사도</p></div>
    </div>
    <div className="fv-diagram" aria-label="내 옷과 선택 사이즈의 실측 차이">
      <div className="fv-body" aria-hidden="true">
        <div className="fv-torso"/><div className="fv-arm fv-arm-left"/><div className="fv-arm fv-arm-right"/>
        <div className="fv-pants"/><div className="fv-waist"/><div className="fv-fly"/><div className="fv-pocket fv-pocket-left"/><div className="fv-pocket fv-pocket-right"/>
        <div className="fv-shoe fv-shoe-left"/><div className="fv-shoe fv-shoe-right"/>
      </div>
      {productMeasurementKeys.map(key=>{
        const value=match.differences[key];
        return <div key={key} className={`fv-callout fv-${points[key].side}`} style={{top:points[key].top}}>
          <span>{fitLabels[key]}</span>
          <strong className={value===undefined?"fv-unknown":Math.abs(value)<0.05?"fv-same":""}>{value===undefined?"미비교":difference(value)}{value!==undefined&&<small> cm</small>}</strong>
          {value!==undefined&&<span>{direction(key,value)}</span>}
        </div>;
      })}
    </div>
    <p className="fv-caption">내 옷 대비 실측 차이 · 단면 기준 (허리·엉덩이·허벅지·밑단)<br/>실루엣은 부위 안내용이며 실제 착용 모습이 아닙니다.</p>
    {children}
    <details className="fv-details"><summary>상세 실측표 보기</summary>
      <div className="sc-table-wrap"><table className="sc-table"><caption className="sc-table-caption">부위별 비교 (cm)</caption>
      <thead className="sc-table-head"><tr><th className="sc-left">부위</th><th className="sc-right">내 옷</th><th className="sc-right">상품</th><th className="sc-right">차이</th></tr></thead>
      <tbody>{productMeasurementKeys.filter(key=>match.differences[key]!==undefined).map(key=><tr key={key} className="sc-table-row"><th scope="row" className="sc-left">{fitLabels[key]}{["waist","hip","thigh","hem"].includes(key)?" 단면":""}</th><td className="sc-right">{reference[key]?.toFixed(1)}</td><td className="sc-right">{match.product.measurements[key]?.toFixed(1)}</td><td className="sc-right">{difference(match.differences[key]!)}</td></tr>)}</tbody>
      </table></div>
    </details>
  </div>;
}
export function FitSizeOptions({matches,selected,onSelect}:{matches:readonly VisualMatch[];selected:number;onSelect:(index:number)=>void}) {
  return <div className="fv-size-options" aria-label="사이즈별 비교">
    <p>사이즈 선택</p>
    <div className="fv-size-grid">{matches.map((match,index)=><button key={index} type="button" aria-pressed={selected===index} onClick={()=>onSelect(index)}><span>{match.product.sizeLabel??"미표기"}</span><small>{index===0?"추천 · ":""}{match.score}점</small></button>)}</div>
  </div>;
}
export function AddToCart({item}:{item:CartItem}) {
  const [status,setStatus]=useState<"idle"|"saved"|"error">("idle");
  function add(){
    try{updateCart(window.localStorage,items=>addCartItem(items,item));setStatus("saved");}
    catch {setStatus("error");}
  }
  return <div className="fv-cart-action"><button className="sc-submit" type="button" onClick={add}>{item.sizeLabel} 사이즈 장바구니 담기</button>
    {status==="saved"&&<div className="fv-cart-message" role="status">장바구니에 담았어요. <Link href="/cart">장바구니 보기 →</Link></div>}
    {status==="error"&&<p className="sc-error" role="alert">장바구니를 저장하지 못했어요. 브라우저 저장 설정을 확인해 주세요.</p>}
  </div>;
}
