import assert from "node:assert/strict";
import { test } from "node:test";
import { demoInputs, demoProductKey, demoReference } from "./demo";
import { recommendEmbedSize } from "./recommendation";

test("홈 예시와 위젯이 동일한 합성 기준 옷의 사이즈를 추천한다", () => {
  assert.equal(demoReference.optionKey, "demo-pants-navy-28");
  const result = recommendEmbedSize(demoProductKey, demoInputs);
  assert.equal(result.status, "success");
  if (result.status !== "success") return;
  assert.equal(result.results[0].product.sizeLabel, "27");
  assert.equal(result.results[0].score, 96);
  assert.equal(result.results[0].differences.waist, 0);
  assert.equal(result.results[0].differences.length, 0);
});
