import type { Metadata } from "next";
import ServerPageShell from "../../server-recommendations/page-shell";
import ServerComparison from "../../server-recommendations/comparison";
export const metadata: Metadata={title:"서버 맞춤 상품 검색 | FITMATCH"};
export default function ServerFitSearchPage(){
  return <ServerPageShell mode="search"><div className="sc-check-panel"><ServerComparison/></div></ServerPageShell>;
}
