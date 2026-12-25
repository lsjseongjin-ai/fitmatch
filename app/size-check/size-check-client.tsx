"use client";

import Link from "next/link";
import { useState } from "react";
import { findCatalogProducts, type CatalogSearchResult, type ProductLookup } from "../../lib/fit-intake/lookup";
import { getEmbedProduct } from "../../lib/embed/recommendation";
import { SizeForm } from "../embed/widget";

export default function SizeCheckClient() {
  const [query, setQuery] = useState("");
  const [matches, setMatches] = useState<ProductLookup[] | null>(null);
  const [chosen, setChosen] = useState("");
  const [searchStatus, setSearchStatus] = useState<CatalogSearchResult["status"] | null>(null);
  const model = getEmbedProduct(chosen);
  function find(raw: string) {
    setChosen("");
    const result = findCatalogProducts(raw);
    setMatches(result.products);
    setSearchStatus(result.status);
    if (result.products.length === 1) setChosen(result.products[0].modelKey);
  }

  return <main className="sc-page">
    <header className="sc-header">
      <div className="sc-header-inner">
        <Link href="/" className="sc-logo">FITMATCH</Link>
        <nav className="sc-nav"><Link href="/my-fit">MY FIT</Link><Link href="/cart">장바구니</Link><Link href="/demo/fit-search">상품 찾기</Link></nav>
      </div>
    </header>
    <div className="sc-main">
      <section>
        <h1 className="sc-page-title">구매 전 사이즈 확인 체험</h1>
        <p className="sc-description">예시·로컬 카탈로그를 이용해 비교합니다. 실제 승인 상품과 분리되어 있습니다.</p>
        <Link className="sr-mode-link" href="/size-check">승인 상품 비교로 이동 →</Link>
        <form className="sc-search" onSubmit={(e) => { e.preventDefault(); find(query); }}>
          <label htmlFor="check-query" className="sc-search-label">브랜드·상품명 또는 상품 URL</label>
          <input id="check-query" value={query} onChange={(e) => { setQuery(e.target.value); setMatches(null); setChosen(""); setSearchStatus(null); }} placeholder="예: Basic Straight Denim" required className="sc-search-input" />
          <button type="submit" className="sc-search-button">검색</button>
        </form>
        <div className="sc-quick">
          {["Basic Straight Denim", "데님", "DEMO STORE"].map((name) => <button type="button" key={name} onClick={() => { setQuery(name); find(name); }} className="sc-button">{name}</button>)}
        </div>
        <p className="sc-search-note">현재 등록된 상품만 검색합니다. 외부 쇼핑몰을 실시간 조회하지 않습니다.</p>
      </section>
      {matches !== null && <section aria-live="polite" className="sc-matches">
        <h2 className="sc-match-heading">검색 결과 {matches.length}개</h2>
        {!matches.length && <div className="sc-empty">{searchStatus === "invalid_query" ? "상품명 또는 올바른 HTTPS 상품 링크를 입력해 주세요." : searchStatus === "identity_conflict" ? "상품 식별 정보가 충돌해 비교할 수 없습니다. 다른 상품을 선택해 주세요." : "등록된 상품이 없습니다. 다른 상품명으로 검색하거나 예시 상품으로 체험해 보세요."}</div>}
        {matches.length > 1 && <p className="sc-search-note">비교하려는 상품을 선택해 주세요.</p>}
        {matches.map((item) => <button type="button" key={item.modelKey} onClick={() => setChosen(item.modelKey)} aria-pressed={chosen === item.modelKey} className="sc-match">
          <span className="sc-match-name"><span className="sc-meta">{item.brand} · {item.kind === "demo" ? "예시 상품" : "판매자 제공"}</span><strong className="sc-match-title">{item.name}</strong></span>
          <span className="sc-count">{item.sizes.length}개 사이즈 {chosen === item.modelKey ? "✓" : "→"}</span>
        </button>)}
      </section>}
      {model && <section className="sc-check-panel"><SizeForm key={model.modelKey} model={model} showExample={false} standalone /></section>}
    </div>
  </main>;
}
