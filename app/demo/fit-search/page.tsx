import type { Metadata } from "next";
import FitSearch from "../../fit-search-client";
export const metadata: Metadata={title:"맞춤 상품 검색 체험 | FITMATCH",robots:{index:false,follow:false}};
export default function DemoFitSearchPage(){return <FitSearch/>;}
