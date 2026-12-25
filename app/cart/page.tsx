"use client";

import Link from "next/link";
import { useSyncExternalStore,useState } from "react";
import { cartIdentity,cartKey,readCart,removeCartItem,updateCart,type CartItem } from "../../lib/cart/storage";
import "../embed/size-check.css";

function subscribe(notify:()=>void){
  window.addEventListener("storage",notify);
  window.addEventListener("fitmatch-cart",notify);
  return ()=>{window.removeEventListener("storage",notify);window.removeEventListener("fitmatch-cart",notify);};
}
function snapshot(){try{return window.localStorage.getItem(cartKey);}catch{return "unavailable";}}
function serverSnapshot(){return null;}
export default function CartPage(){
  const raw=useSyncExternalStore(subscribe,snapshot,serverSnapshot);
  const [error,setError]=useState("");
  let items:CartItem[]=[];
  let unreadable=false;
  try{items=readCart(raw);}catch{unreadable=true;}
  function remove(item:CartItem){
    try{updateCart(window.localStorage,old=>removeCartItem(old,item));window.dispatchEvent(new Event("fitmatch-cart"));setError("");}
    catch{setError("장바구니를 변경하지 못했습니다.");}
  }
  return <main className="sc-page">
    <header className="sc-header"><div className="sc-header-inner"><Link href="/" className="sc-logo">FITMATCH</Link><nav className="sc-nav"><Link href="/fit-search">맞춤 상품 검색</Link><Link href="/size-check">사이즈 확인</Link></nav></div></header>
    <div className="sc-main">
      <section><h1 className="sc-page-title">장바구니</h1><p className="sc-description">고른 상품과 사이즈를 모아두세요. 구매와 결제는 각 쇼핑몰에서 진행됩니다.</p></section>
      {unreadable?<p className="sc-empty" role="alert">장바구니를 읽을 수 없습니다. 기존 데이터는 변경하지 않았습니다.</p>:items.length===0?<div className="sc-empty">담긴 상품이 없습니다. <Link className="sc-block-link" href="/fit-search">내 핏에 맞는 상품 찾기 →</Link></div>:<ul className="sc-matches">{items.map(item=><li key={cartIdentity(item)} className="sc-empty">
        <p className="sc-meta">{item.brand} {item.kind==="demo"?"· 체험 상품":""}</p><h2 className="sc-match-title">{item.name}</h2>
        <p className="sc-product">{item.color?item.color+" · ":""}선택 사이즈 <strong>{item.sizeLabel}</strong>{item.priceKrw!==undefined?" · 저장 가격 "+item.priceKrw.toLocaleString("ko-KR")+"원":""}</p>
        <div className="sc-result-links">{item.kind==="approved"&&item.url?<a className="sc-link" href={item.url} target="_blank" rel="noopener noreferrer">구매처 확인 ↗</a>:<span className="sc-muted">구매 연동 없음</span>}<button className="sc-link" type="button" onClick={()=>remove(item)}>삭제</button></div>
      </li>)}</ul>}
      {error&&<p role="alert" className="sc-error">{error}</p>}
      <p className="sc-disclaimer">이 브라우저에만 저장됩니다. 가격·재고·사이즈 선택은 구매처에서 다시 확인해 주세요.</p>
    </div>
  </main>;
}
