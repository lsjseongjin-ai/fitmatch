"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { feedMaxBytes, parseSellerFeed } from "../../../lib/seller-catalog/feed";
import { publishedSellerModels } from "../../../lib/pants/seller-catalog";

export default function SellerCatalogPage() {
  const [preview, setPreview] = useState<ReturnType<typeof parseSellerFeed> | null>(null);
  const [fileName, setFileName] = useState("");
  const revision = useRef(0);
  return <main className="mx-auto w-full max-w-4xl space-y-5 px-4 py-8" lang="ko">
    <header className="flex flex-wrap items-center justify-between gap-2"><h1 className="text-2xl font-bold">판매자 실측 CSV 체험</h1><div className="flex gap-3"><Link href="/seller/center" className="text-sm font-semibold underline">판매자 센터</Link><Link href="/" className="text-sm underline">홈</Link></div></header>
    <section className="rounded-xl border border-gray-200 bg-white p-5"><h2 className="font-bold">CSV 검증</h2><p className="mt-2 text-sm text-gray-600">판매자별 상품 ID와 사이즈별 치수를 표준 CSV에 입력하세요. 각 행은 하나의 사이즈이며 치수는 cm 기준입니다. 상품 URL(product_url)은 선택 항목이며, 입력 시 URL로 실측을 조회할 수 있습니다. 잘못된 행이 있으면 파일 전체의 게시를 차단합니다.</p>
      <a href="/fitmatch-measurement-feed-example.csv" download className="mt-3 inline-block text-sm font-semibold underline">예시 CSV 다운로드 (합성 데이터)</a>
      <label className="mt-4 block text-sm font-medium">실측 CSV 선택<input type="file" accept=".csv,text/csv" className="mt-2 block w-full text-sm" onChange={async (event) => {
        const id = ++revision.current; const file = event.target.files?.[0]; setPreview(null); setFileName(file?.name ?? ""); if (!file) return;
        if (file.size > feedMaxBytes) {setPreview({ok:false, errors:["파일은 1MB 이하여야 합니다."]});return;}
        try {const text = await file.text();if(revision.current === id)setPreview(parseSellerFeed(text, "demo"));} catch {if(revision.current === id)setPreview({ok:false,errors:["파일을 읽을 수 없습니다."]});}
      }} /></label>
      {preview && <div className="mt-4" role="status"><p className="text-sm font-semibold [overflow-wrap:anywhere]">{fileName}</p>{preview.ok ? <><p className="mt-2 text-sm text-green-800">검증 통과 · 상품 {preview.models.length}개</p><ul className="mt-2 divide-y divide-gray-100 text-sm">{preview.models.map((m)=><li key={m.modelKey} className="py-2 [overflow-wrap:anywhere]">{m.brand} · {m.name} ({m.options.map((o)=>o.sizeLabel).join(", ")})</li>)}</ul></> : <ul className="mt-2 space-y-1 text-sm text-red-700">{preview.errors.slice(0,50).map((error,i)=><li key={i}>{error}</li>)}</ul>}</div>}
      <p className="mt-4 text-xs text-gray-600">미리보기에서는 데이터를 게시하지 않습니다. 실제 사용 허가를 확인한 로컬 관리자가 게시 명령을 실행해야 추천에 반영됩니다.</p>
    </section>
    <section className="rounded-xl border border-gray-200 bg-white p-5"><h2 className="font-bold">게시된 상품 · {publishedSellerModels.length}개</h2>
      {publishedSellerModels.length === 0 ? <p className="mt-2 text-sm text-gray-600">아직 게시된 실측 CSV가 없습니다.</p> : <ul className="mt-3 divide-y divide-gray-200">{publishedSellerModels.map((model)=><li key={model.modelKey} className="py-3"><p className="font-semibold [overflow-wrap:anywhere]">{model.brand} · {model.name}</p><p className="text-xs text-gray-600">{model.dataKind === "demo" ? "합성 예시" : "판매자 제공 · 착용 정확도 미검증"} · {model.options.length}개 사이즈</p><Link className="mt-2 inline-block text-sm underline" href={`/embed?product=${encodeURIComponent(model.modelKey)}`}>추천 위젯 열기</Link></li>)}</ul>}
    </section>
  </main>;
}
