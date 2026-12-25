import Link from "next/link";
import type { ReactNode } from "react";
import "../embed/size-check.css";
import "./server-recommendations.css";

export default function ServerPageShell({mode,children}:{mode:"search"|"check";children:ReactNode}) {
  return <main className="sc-page">
    <header className="sc-header"><div className="sc-header-inner">
      <Link href="/" className="sc-logo">FITMATCH</Link>
      <nav className="sc-nav"><Link href="/my-fit">MY FIT</Link><Link href="/cart">장바구니</Link><Link href={mode==="search"?"/size-check":"/fit-search"}>{mode==="search"?"사이즈 확인":"맞춤 상품 검색"}</Link></nav>
    </div></header>
    <div className="sc-main">
      <section>
        <h1 className="sc-page-title">{mode==="search"?"맞춤 상품 검색":"구매 전 사이즈 확인"}</h1>
        <p className="sc-description">승인된 상품의 의류 실측을 기준으로 비교합니다.</p>
        <Link className="sr-mode-link" href={mode==="search"?"/demo/fit-search":"/demo/size-check"}>예시·로컬 카탈로그로 체험하기</Link>
      </section>
      {children}
    </div>
  </main>;
}
