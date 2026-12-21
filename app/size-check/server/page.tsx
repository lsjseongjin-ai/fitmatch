import type { Metadata } from "next";
import { Suspense } from "react";
import ServerPageShell from "../../server-recommendations/page-shell";
import { ServerSizeCheckQuery } from "../../server-recommendations/catalog";
export const metadata: Metadata={title:"서버 사이즈 확인 | FITMATCH"};
export default function ServerSizeCheckPage(){
  return <ServerPageShell mode="check"><Suspense fallback={<p role="status">상품을 준비하고 있습니다.</p>}><ServerSizeCheckQuery/></Suspense></ServerPageShell>;
}
