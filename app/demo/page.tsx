import Link from "next/link";
import type { Metadata } from "next";
export const metadata: Metadata={title:"기능 체험 | FITMATCH",robots:{index:false,follow:false}};
export default function DemoPage(){
  return <main className="mx-auto max-w-3xl space-y-5 px-4 py-8" lang="ko">
    <header className="flex justify-between"><Link href="/" className="text-xl font-black">FITMATCH</Link><Link href="/fit-search" className="underline">서비스 이용하기</Link></header>
    <h1 className="text-3xl font-bold">기능 체험</h1>
    <p className="text-gray-600">예시 및 브라우저에 저장된 로컬 상품으로 기능을 확인합니다. 승인된 서비스 카탈로그와는 분리되어 있으며 구매 가능 여부를 보장하지 않습니다.</p>
    <ul className="divide-y rounded-xl border">
      <li><Link className="block px-4 py-4 font-semibold" href="/demo/fit-search">맞춤 상품 검색 체험 →</Link></li>
      <li><Link className="block px-4 py-4 font-semibold" href="/demo/size-check">구매 전 사이즈 확인 체험 →</Link></li>
      <li><a className="block px-4 py-4 font-semibold" href="/shop-demo.html?preview=1">쇼핑몰 위젯 체험 →</a></li>
      <li><Link className="block px-4 py-4 font-semibold" href="/seller/catalog">판매자 CSV 체험 →</Link></li>
    </ul>
  </main>;
}
