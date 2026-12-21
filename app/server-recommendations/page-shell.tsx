import Link from "next/link";
import type { ReactNode } from "react";
import "../embed/size-check.css";
import "./server-recommendations.css";

export default function ServerPageShell({mode,children}:{mode:"search"|"check";children:ReactNode}) {
  return <main className="sc-page">
    <header className="sc-header"><div className="sc-header-inner">
      <Link href="/" className="sc-logo">FITMATCH</Link>
      <nav className="sc-nav"><Link href="/my-fit">MY FIT</Link><Link href={mode==="search"?"/size-check/server":"/fit-search/server"}>{mode==="search"?"서버 사이즈 확인":"서버 상품 검색"}</Link></nav>
    </div></header>
    <div className="sc-main">
      <section>
        <h1 className="sc-page-title">{mode==="search"?"서버 맞춤 상품 검색":"서버 사이즈 확인"}</h1>
        <p className="sc-description">게시 승인된 서버 상품의 의류 실측을 기준으로 비교합니다. 로컬 예시 상품과 별개입니다.</p>
        <Link className="sr-mode-link" href={mode==="search"?"/fit-search":"/size-check"}>기존 로컬 체험으로 돌아가기</Link>
      </section>
      {children}
    </div>
  </main>;
}
