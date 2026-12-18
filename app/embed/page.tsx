import { Suspense } from "react";
import FitWidget from "./widget";

export default function EmbedPage() {
  return (
    <Suspense fallback={<p className="p-4">핏 추천을 준비 중입니다.</p>}>
      <FitWidget />
    </Suspense>
  );
}
