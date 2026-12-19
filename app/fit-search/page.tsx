import type { Metadata } from "next";
import FitSearch from "../fit-search-client";

export const metadata: Metadata = {
  title: "맞춤 상품 검색 | FITMATCH",
};

export default function FitSearchPage() {
  return <FitSearch />;
}
