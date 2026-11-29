"use client";

import Link from "next/link";
import { useRef, useState, type FormEvent } from "react";
import {
  previewSellerCsv,
  sellerCsvHeaders,
  sellerCsvMaxPrice,
  sellerCsvMaxRows,
  type SellerCsvPreview,
} from "../../../lib/seller-import/preview";

const maxFileBytes = 1024 * 1024;
const fieldClass = "w-full rounded-xl border border-gray-200 bg-gray-50 px-4 py-3 outline-none focus:border-black";
const cardClass = "rounded-2xl border border-gray-200 bg-white p-5 sm:p-8";

const fieldLabels: Record<(typeof sellerCsvHeaders)[number], string> = {
  product_id: "상품 ID",
  brand: "브랜드",
  product_name: "상품명",
  option_id: "옵션 ID",
  option_name: "옵션명",
  size: "사이즈",
  price: "가격",
};

type ReadyPreview = Extract<SellerCsvPreview, { ok: true }>;
type FileError = Extract<SellerCsvPreview, { ok: false }>["error"];
type RowIssue = ReadyPreview["rows"][number]["issues"][number];
type Feedback = { kind: "reading" } | { kind: "error"; message: string } | { kind: "preview"; result: ReadyPreview };

const fileMessages: Record<FileError["code"], string> = {
  invalid_context: "판매자 식별자와 출처 식별자를 입력해 주세요.",
  csv_syntax: "CSV 형식이 잘못되었습니다.",
  empty_file: "빈 CSV 파일입니다.",
  invalid_header: "CSV 헤더가 FITMATCH 표준 열과 일치하지 않습니다. 예시 파일의 헤더를 확인해 주세요.",
  no_data_rows: "헤더 아래에 상품 행을 추가해 주세요.",
  row_limit: `한 파일에 상품 행을 ${sellerCsvMaxRows.toLocaleString("ko-KR")}개까지 넣을 수 있습니다.`,
};

const syntaxMessages = {
  unexpected_quote: "필드 중간의 큰따옴표를 확인해 주세요.",
  unexpected_character_after_quote: "닫는 큰따옴표 다음에는 쉼표 또는 줄바꿈이 와야 합니다.",
  unclosed_quote: "큰따옴표가 닫히지 않았습니다.",
};

const rowMessages: Record<RowIssue["code"], string> = {
  column_count: "헤더와 열 개수가 다릅니다.",
  required: "필수 값을 입력해 주세요.",
  invalid_price: `가격은 통화 기호나 쉼표 없이 0 이상 ${sellerCsvMaxPrice} 이하의 십진수로 입력해 주세요.`,
  incomplete_option: "옵션 ID와 옵션명은 함께 입력하거나 둘 다 비워 주세요.",
  mixed_option_structure: "이 상품에는 이름이 있는 옵션이 있습니다. 이 행의 옵션 ID와 옵션명을 확인해 주세요.",
  product_id_conflict: "같은 상품 ID에 서로 다른 브랜드 또는 상품명이 연결되어 있습니다.",
  option_id_conflict: "같은 상품의 옵션 ID에 서로 다른 옵션명이 연결되어 있습니다.",
  duplicate_size: "같은 상품·옵션에 같은 사이즈가 여러 번 나옵니다.",
};

function formatFileError(error: FileError) {
  const location = "line" in error ? `${error.line}행 · ` : "";
  const detail = error.code === "csv_syntax" ? ` ${syntaxMessages[error.syntaxCode]}` : "";
  return `${location}${fileMessages[error.code]}${detail}`;
}

function PreviewResults({ result }: { result: ReadyPreview }) {
  const rejectedRows = result.rows.filter((row) => row.issues.length > 0);
  const hasExtraFields = result.rows.some(({ raw }) => raw.fields.length > result.rawHeader.fields.length);

  return (
    <div className="space-y-6">
      <section aria-labelledby="seller-import-products" className={cardClass}>
        <h2 id="seller-import-products" className="text-2xl font-bold">상품 후보</h2>
        <p role="status" className="mt-2 text-sm text-gray-600">
          상품 {result.products.length}개 · 검토 가능 {result.rows.length - rejectedRows.length}행 · 오류 {rejectedRows.length}행
        </p>
        <dl className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-sm [overflow-wrap:anywhere]">
          <div className="flex gap-2"><dt className="font-semibold">판매자</dt><dd>{result.source.sellerId}</dd></div>
          <div className="flex gap-2"><dt className="font-semibold">출처</dt><dd>{result.source.sourceId}</dd></div>
          <div className="flex gap-2"><dt className="font-semibold">파일</dt><dd>{result.source.fileName}</dd></div>
        </dl>
        <p className="mt-2 text-sm text-gray-600">판매자 제공 CSV · 신원 및 출처 미검증 · 이용 허가 미확인</p>

        {result.products.length === 0 ? (
          <p className="mt-5 text-sm text-gray-600">검토할 상품 후보가 없습니다. 행 오류를 확인한 뒤 파일을 다시 선택해 주세요.</p>
        ) : (
          <ul className="mt-6 space-y-4">
            {result.products.map((product) => (
              <li key={product.productId} className="rounded-xl border border-gray-200 p-4 [overflow-wrap:anywhere]">
                <h3 className="font-semibold">{product.brand} · {product.productName}</h3>
                <p className="mt-1 text-sm text-gray-600">상품 ID {product.productId}</p>
                <ul className="mt-3 divide-y divide-gray-200">
                  {product.options.map((option) => (
                    <li key={option.optionId ?? ""} className="py-3">
                      <h4 className="text-sm font-semibold">{option.optionName ?? "기본 옵션"}</h4>
                      {option.optionId !== null && <p className="text-sm text-gray-600">옵션 ID {option.optionId}</p>}
                      <table className="mt-2 w-full text-left text-sm">
                        <caption className="sr-only">{product.productId} {option.optionName ?? "기본 옵션"} 사이즈 및 가격</caption>
                        <thead className="text-gray-600">
                          <tr><th scope="col" className="pr-2">사이즈</th><th scope="col" className="pr-2">가격</th><th scope="col">원본 행</th></tr>
                        </thead>
                        <tbody>
                          {option.sizes.map(({ size, price, line }) => (
                            <tr key={line}><td className="pr-2">{size}</td><td className="pr-2">{price}</td><td>{line}</td></tr>
                          ))}
                        </tbody>
                      </table>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        )}
      </section>

      {rejectedRows.length > 0 && (
        <section aria-labelledby="seller-import-row-issues" className={cardClass}>
          <h2 id="seller-import-row-issues" className="text-2xl font-bold">행 오류</h2>
          <p className="mt-2 text-sm text-gray-600">아래 행은 상품 후보에서 제외했습니다. 행 번호는 CSV 원본의 줄 번호입니다.</p>
          <ul className="mt-4 divide-y divide-gray-200">
            {rejectedRows.map(({ raw, issues }) => (
              <li key={raw.line} className="py-3 text-sm">
                <h3 className="font-semibold">{raw.line}행</h3>
                <ul className="mt-1 space-y-1 text-red-700">
                  {issues.map(({ code, field }) => (
                    <li key={`${code}-${field ?? ""}`}>{field && `${fieldLabels[field]} · `}{rowMessages[code]}</li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </section>
      )}

      <details className={cardClass}>
        <summary className="cursor-pointer text-lg font-semibold">원본 행</summary>
        <p className="mt-2 text-sm text-gray-600">공백 정리와 가격 변환 전의 셀 값입니다.</p>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <caption className="sr-only">원본 CSV 셀 값</caption>
            <thead>
              <tr className="bg-gray-50">
                <th scope="col" className="p-2">행</th>
                {result.rawHeader.fields.map((field) => <th key={field} scope="col" className="p-2">{field}</th>)}
                {hasExtraFields && <th scope="col" className="p-2">추가 열</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
              {result.rows.map(({ raw }) => (
                <tr key={raw.line}>
                  <th scope="row" className="p-2 align-top">{raw.line}</th>
                  {result.rawHeader.fields.map((header, index) => (
                    <td key={header} className="max-w-48 whitespace-pre-wrap p-2 align-top [overflow-wrap:anywhere]">{raw.fields[index]}</td>
                  ))}
                  {hasExtraFields && (
                    <td className="max-w-48 p-2 align-top [overflow-wrap:anywhere]">
                      {raw.fields.length > result.rawHeader.fields.length && JSON.stringify(raw.fields.slice(result.rawHeader.fields.length))}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}

export default function SellerImportPage() {
  const [sellerId, setSellerId] = useState("");
  const [sourceId, setSourceId] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const reading = feedback?.kind === "reading";

  function changeFile(nextFile: File | null) {
    setFile(nextFile);
    setFeedback(null);
  }

  function chooseAnotherFile() {
    changeFile(null);
    if (fileInput.current) {
      fileInput.current.value = "";
      fileInput.current.focus();
      fileInput.current.click();
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file || reading) return;
    if (!sellerId.trim() || !sourceId.trim()) {
      setFeedback({ kind: "error", message: fileMessages.invalid_context });
      return;
    }
    if (file.size > maxFileBytes) {
      setFeedback({ kind: "error", message: "1 MiB 이하의 CSV 파일을 선택해 주세요." });
      return;
    }

    setFeedback({ kind: "reading" });
    let bytes: ArrayBuffer;
    try {
      bytes = await file.arrayBuffer();
    } catch {
      setFeedback({ kind: "error", message: "파일을 읽지 못했습니다. 파일을 다시 선택해 주세요." });
      return;
    }

    let text: string;
    try {
      text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
    } catch {
      setFeedback({ kind: "error", message: "UTF-8로 저장한 CSV 파일을 선택해 주세요." });
      return;
    }

    const result = previewSellerCsv(text, { sellerId, sourceId, fileName: file.name });
    setFeedback(result.ok ? { kind: "preview", result } : { kind: "error", message: formatFileError(result.error) });
  }

  return (
    <main lang="ko" className="min-h-screen bg-[#f8f8f8] text-black">
      <header className="border-b border-gray-200 bg-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-6 py-5">
          <span className="text-2xl font-black tracking-tight">FITMATCH</span>
          <Link href="/" className="rounded-full border border-black px-5 py-2 text-sm">홈으로</Link>
        </div>
      </header>

      <div className="mx-auto max-w-5xl space-y-6 px-6 py-10 md:py-14">
        <section aria-labelledby="seller-import-title" className={cardClass}>
          <h1 id="seller-import-title" className="text-3xl font-bold tracking-tight sm:text-4xl">판매자 CSV 미리보기</h1>
          <p className="mt-3 text-gray-600">파일은 이 브라우저에서만 읽습니다. 미리보기에서 상품과 사이즈를 확인할 수 있으며, 저장과 공개는 진행되지 않습니다.</p>
          <a href="/fitmatch-seller-sample.csv" download className="mt-4 inline-block text-sm font-semibold underline underline-offset-4">예시 CSV 다운로드</a>

          <form onSubmit={handleSubmit} className="mt-6">
            <fieldset disabled={reading} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="seller-import-seller" className="mb-2 block text-sm font-semibold">판매자 식별자</label>
                  <input id="seller-import-seller" type="text" required value={sellerId} placeholder="예: sample-seller" className={fieldClass}
                    onChange={(event) => { setSellerId(event.target.value); setFeedback(null); }} />
                </div>
                <div>
                  <label htmlFor="seller-import-source" className="mb-2 block text-sm font-semibold">출처 식별자</label>
                  <input id="seller-import-source" type="text" required value={sourceId} placeholder="예: sample-store" className={fieldClass}
                    onChange={(event) => { setSourceId(event.target.value); setFeedback(null); }} />
                </div>
              </div>
              <div>
                <label htmlFor="seller-import-file" className="mb-2 block text-sm font-semibold">CSV 파일</label>
                <input id="seller-import-file" type="file" accept=".csv,text/csv" ref={fileInput} required aria-describedby="seller-import-format" className={fieldClass}
                  onChange={(event) => changeFile(event.target.files?.[0] ?? null)} />
                <p id="seller-import-format" className="mt-2 text-sm text-gray-600">FITMATCH 표준 UTF-8 CSV · 최대 1 MiB, {sellerCsvMaxRows.toLocaleString("ko-KR")}개 상품 행</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="submit" disabled={!file || reading} className="rounded-xl bg-black px-5 py-3 font-semibold text-white hover:bg-gray-800 disabled:cursor-not-allowed disabled:opacity-50">
                  {reading ? "파일을 읽는 중…" : "미리보기"}
                </button>
                {file && <button type="button" onClick={chooseAnotherFile} className="rounded-xl border border-gray-200 px-5 py-3 font-semibold hover:bg-gray-50">파일 다시 선택</button>}
              </div>
            </fieldset>
          </form>

          {feedback?.kind === "error" && (
            <p role="alert" className="mt-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">파일 오류 · {feedback.message}</p>
          )}
        </section>

        {feedback?.kind === "preview" && <PreviewResults result={feedback.result} />}
      </div>
    </main>
  );
}
