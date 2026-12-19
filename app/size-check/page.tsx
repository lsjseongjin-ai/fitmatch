import type { Metadata } from "next";
import SizeCheckClient from "./size-check-client";

export const metadata: Metadata = { title: "사이즈 확인 | FITMATCH" };
export default function SizeCheckPage() {
  return <SizeCheckClient />;
}
