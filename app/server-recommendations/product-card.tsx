"use client";

import Image from "next/image";
import { useState } from "react";
import { audiences, pantsTypes } from "../../lib/pants/attributes";
import { productImagePath } from "../../lib/database/catalog-presentation";
import type { ServerMatch } from "../../lib/database/recommendation-client";

export function ProductThumbnail({variantId,available,name}:{variantId:string;available?:true;name:string}){
  const [failed,setFailed]=useState(false);
  const url=available&&!failed?productImagePath(variantId):null;
  return <span className="sr-product-photo">{url?<Image src={url} alt={name+" 상품 사진"} width={240} height={280} unoptimized loading="lazy" referrerPolicy="no-referrer" onError={()=>setFailed(true)}/>:<span className="sr-photo-empty">사진 미등록</span>}</span>;
}
export default function ProductCard({match,selected,onSelect}:{match:ServerMatch;selected:boolean;onSelect:()=>void}){
  const p=match.product;
  return <button type="button" className="sr-product-card" aria-pressed={selected} onClick={onSelect}>
    <ProductThumbnail key={p.variantId} variantId={p.variantId} available={p.imageAvailable} name={p.name}/>
    <span className="sr-card-content">
      <span className="sc-meta">{p.brand}</span>
      <strong className="sr-card-name">{p.name}</strong>
      {(p.audience&&p.pantsType||p.color||p.season)&&<span className="sc-meta">{[p.audience&&audiences[p.audience],p.pantsType&&pantsTypes[p.pantsType],p.color,p.season].filter(Boolean).join(" · ")}</span>}
      <span className="sr-card-price">{p.priceKrw===undefined?"가격 미등록":p.priceKrw.toLocaleString("ko-KR")+"원"}</span>
      <span className="sr-card-fit"><span>추천 <strong>{p.sizeLabel}</strong></span><span className="sr-card-score"><strong>{match.score}</strong>점</span></span>
    </span>
  </button>;
}
