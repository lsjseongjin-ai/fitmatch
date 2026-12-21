import type { Metadata } from "next";
import SizeCheckClient from "../../size-check/size-check-client";
export const metadata: Metadata={title:"사이즈 확인 체험 | FITMATCH",robots:{index:false,follow:false}};
export default function DemoSizeCheckPage(){return <SizeCheckClient/>;}
