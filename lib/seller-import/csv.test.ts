import assert from "node:assert/strict";
import { test } from "node:test";
import { parseCsv } from "./csv";

test("UTF-8 BOM과 여러 줄바꿈 형식을 처리하고 실제 행 번호를 기록한다", () => {
  assert.deepEqual(parseCsv('\uFEFFbrand,name\r\n루프웨어,티셔츠\r\n\r재킷,패딩\r밤숲,스커트\n'), {
    ok: true,
    rows: [
      { line: 1, fields: ["brand", "name"] },
      { line: 2, fields: ["루프웨어", "티셔츠"] },
      { line: 4, fields: ["재킷", "패딩"] },
      { line: 5, fields: ["밤숲", "스커트"] },
    ],
  });
});

test("따옴표 안의 쉼표, 이스케이프된 따옴표, 여러 종류의 줄바꿈을 보존한다", () => {
  assert.deepEqual(parseCsv('"티셔츠, 여름용","검정 ""기본""\r\n첫 줄\n둘째 줄\r끝",42\n 다음 상품 ,\uFEFF값'), {
    ok: true,
    rows: [
      { line: 1, fields: ["티셔츠, 여름용", '검정 "기본"\r\n첫 줄\n둘째 줄\r끝', "42"] },
      { line: 5, fields: [" 다음 상품 ", "\uFEFF값"] },
    ],
  });
});

test("빈 줄은 건너뛰고 쉼표, 따옴표, 공백으로 표현한 빈 필드는 남긴다", () => {
  assert.deepEqual(parseCsv('\uFEFF\n,"",\r\n\r""\n \n,'), {
    ok: true,
    rows: [
      { line: 2, fields: ["", "", ""] },
      { line: 4, fields: [""] },
      { line: 5, fields: [" "] },
      { line: 6, fields: ["", ""] },
    ],
  });
  assert.deepEqual(parseCsv("\uFEFF\n\r\n"), { ok: true, rows: [] });
});

test("값 내부 표기 오류와 닫는 따옴표 뒤 문자를 발견하면 행 번호와 함께 중단한다", () => {
  assert.deepEqual(parseCsv('brand,name\n루프웨어,티"셔츠'), {
    ok: false,
    line: 2,
    code: "unexpected_quote",
  });
  assert.deepEqual(parseCsv('brand,name\r\n루프웨어,"긴\r\n상품명" 설명'), {
    ok: false,
    line: 3,
    code: "unexpected_character_after_quote",
  });
});

test("닫히지 않은 따옴표는 해당 필드가 시작된 실제 줄을 보고한다", () => {
  assert.deepEqual(parseCsv('brand,product,size\n"가상\n브랜드","재킷\n미디엄'), {
    ok: false,
    line: 3,
    code: "unclosed_quote",
  });
});

test("헤더를 포함한 행 한도를 넘으면 해당 레코드의 첫 줄을 보고하고 뒤의 구문은 읽지 않는다", () => {
  const withinLimit = 'brand,name\r\n\r\n"가상\r\n브랜드",티셔츠\r\n';
  assert.deepEqual(parseCsv(withinLimit, 2), {
    ok: true,
    rows: [
      { line: 1, fields: ["brand", "name"] },
      { line: 3, fields: ["가상\r\n브랜드", "티셔츠"] },
    ],
  });
  const firstExcess = '"가상\r\n브랜드",재킷';
  const expected = { ok: false, line: 5, code: "row_limit" };
  assert.deepEqual(parseCsv(`${withinLimit}${firstExcess}`, 2), expected);
  assert.deepEqual(parseCsv(`${withinLimit}${firstExcess}\r\n닫히지 않은,"`, 2), expected);
});
