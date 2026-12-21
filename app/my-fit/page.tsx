"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { createMyFitDraft, isMyFitQueryValid, searchMyFitCatalog, wardrobeSample } from "../../lib/my-fit/catalog";
import { createMyFitStore, myFitStorageKey } from "../../lib/my-fit/storage";

const draftErrors = {
  invalid_query: "브랜드와 상품명 또는 올바른 상품 URL을 입력해 주세요.",
  invalid_size: "구매한 사이즈를 선택하거나 입력해 주세요.",
  invalid_selection: "선택한 상품과 사이즈를 다시 확인해 주세요.",
};

const saveErrors = {
  duplicate: "이미 같은 옷과 사이즈가 옷장에 있습니다.",
  invalid_entry: "등록할 상품과 사이즈를 다시 확인해 주세요.",
  lock_unavailable: "이 브라우저에서는 안전한 동시 저장을 지원하지 않아 등록할 수 없습니다.",
  lock_failed: "저장 잠금을 얻지 못했습니다. 다시 시도해 주세요.",
  write_failed: "브라우저에 저장하지 못했습니다. 입력을 유지했으니 다시 시도해 주세요.",
};

const fieldClass = "w-full rounded-xl border border-gray-200 bg-gray-50 px-4 py-3 outline-none focus:border-black";
const buttonClass = "rounded-xl bg-black px-5 py-3 font-semibold text-white hover:bg-gray-800 disabled:cursor-not-allowed disabled:opacity-50";
const errorClass = "mt-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700";

type Feedback = { kind: "error" | "success"; text: string };

export default function MyFitPage() {
  const [store] = useState(() => createMyFitStore(
    () => window.localStorage,
    () => window.navigator.locks,
  ));
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getServerSnapshot);
  const [query, setQuery] = useState("");
  const [submittedQuery, setSubmittedQuery] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState("");
  const [sizeId, setSizeId] = useState("");
  const [manualSize, setManualSize] = useState("");
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const saving = useRef(false);

  useEffect(() => {
    function onStorage(event: StorageEvent) {
      if (event.key === myFitStorageKey || event.key === null) store.reload();
    }
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [store]);

  const candidates = submittedQuery === null ? [] : searchMyFitCatalog(submittedQuery);
  const selectedCandidate = candidates.find((candidate) => candidate.variantId === selectedId);
  const useManualSize = candidates.length === 0 || selectedId === "manual";

  function changeQuery(value: string) {
    setQuery(value);
    setSubmittedQuery(null);
    setSelectedId("");
    setSizeId("");
    setManualSize("");
    setFeedback(null);
  }

  function handleSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving.current) return;
    if (!isMyFitQueryValid(query)) {
      setFeedback({ kind: "error", text: draftErrors.invalid_query });
      return;
    }
    setSubmittedQuery(query);
    setFeedback(null);
  }

  function selectCandidate(id: string) {
    setSelectedId(id);
    setSizeId("");
    setFeedback(null);
  }

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving.current || snapshot.status !== "ready" || submittedQuery === null) return;
    if (!selectedCandidate && !useManualSize) return;

    const result = createMyFitDraft(selectedCandidate
      ? { query: submittedQuery, variantId: selectedCandidate.variantId, sizeId }
      : { query: submittedQuery, purchasedSizeLabel: manualSize });
    if (!result.ok) {
      setFeedback({ kind: "error", text: draftErrors[result.reason] });
      return;
    }

    saving.current = true;
    setIsSaving(true);
    setFeedback(null);
    try {
      const saved = await store.add(result.draft);
      if (saved === "blocked") return;
      if (saved !== "saved") {
        setFeedback({ kind: "error", text: saveErrors[saved] });
        return;
      }

      changeQuery("");
      setFeedback({ kind: "success", text: "MY FIT 옷장에 추가했습니다." });
    } finally {
      saving.current = false;
      setIsSaving(false);
    }
  }

  return (
    <main lang="ko" className="min-h-screen bg-[#f8f8f8] text-black">
      <header className="border-b border-gray-200 bg-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-6 py-5">
          <span className="text-2xl font-black tracking-tight">
            FITMATCH
          </span>
          <Link href="/" className="rounded-full border border-black px-5 py-2 text-sm">
            홈으로
          </Link>
        </div>
      </header>

      <div className="mx-auto max-w-3xl space-y-6 px-6 py-10 md:py-14">
        <div>
          <h1 className="text-4xl font-bold tracking-tight">MY FIT</h1>
          <p className="mt-3 text-gray-600">잘 맞는 옷의 실측을 기준으로 설정하고 새 상품을 비교하세요.</p>
          <p className="mt-1 text-sm text-gray-600">계정 옷장과 이 브라우저의 기록은 별도로 관리됩니다.</p>
          <Link href="/my-fit/account" className="mt-4 mr-2 inline-block rounded-lg border border-black px-4 py-2 text-sm font-semibold">계정 옷장</Link>
          <Link href="/my-fit/profile" className="mt-4 inline-block rounded-lg border border-black px-4 py-2 text-sm font-semibold">내 핏 프로필 관리</Link>
          <Link href="/my-fit/import" className="ml-2 mt-4 inline-block rounded-lg bg-black px-4 py-2 text-sm font-semibold text-white">기준 옷 실측 등록</Link>
          <Link href="/fit-search" className="ml-2 mt-4 inline-block rounded-lg border border-black px-4 py-2 text-sm font-semibold">맞춤 상품 검색</Link>
          <Link href="/my-fit/feedback" className="ml-2 mt-4 inline-block rounded-lg border border-black px-4 py-2 text-sm font-semibold">착용 기록</Link>
        </div>

        <section aria-labelledby="my-fit-register" className="rounded-2xl border border-gray-200 bg-white p-6 md:p-8">
          <h2 id="my-fit-register" className="text-2xl font-bold">구매 사이즈 기록 (로컬)</h2>
          <form onSubmit={handleSearch} className="mt-5">
            <label htmlFor="my-fit-query" className="mb-2 block text-sm font-semibold">
              브랜드·상품명 또는 상품 URL
            </label>
            <div className="flex gap-2 sm:gap-3">
              <input
                id="my-fit-query"
                type="text"
                value={query}
                disabled={isSaving}
                onChange={(event) => changeQuery(event.target.value)}
                placeholder="예: 루프웨어 데일리"
                className={`${fieldClass} min-w-0 flex-1`}
              />
              <button type="submit" disabled={isSaving} className={buttonClass}>검색</button>
            </div>
            <p className="mt-2 text-sm text-gray-600">데님, 슬랙스, 코튼, 치노, 카고 등으로 검색할 수 있습니다. 검색 결과는 기능 확인을 위한 합성 상품입니다.</p>
          </form>

          {submittedQuery !== null && (
            <form onSubmit={handleSave} className="mt-6 border-t border-gray-200 pt-5">
              <fieldset disabled={isSaving}>
                {candidates.length > 0 ? (
                  <fieldset>
                    <legend className="mb-3 text-sm font-semibold">상품 후보</legend>
                    <div className="space-y-2">
                      {candidates.map((candidate) => (
                        <label key={candidate.variantId} className="flex cursor-pointer items-start gap-3 rounded-xl border border-gray-200 px-4 py-3 has-checked:border-black has-checked:bg-gray-50">
                          <input
                            type="radio"
                            name="my-fit-candidate"
                            value={candidate.variantId}
                            checked={selectedId === candidate.variantId}
                            onChange={() => selectCandidate(candidate.variantId)}
                            className="mt-1 accent-black"
                          />
                          <span>
                            <span className="block font-semibold">{candidate.brand} {candidate.modelName}</span>
                            <span className="block text-sm text-gray-600">{candidate.pantsLabel ?? candidate.categoryLabel} · {candidate.variantLabel}</span>
                          </span>
                        </label>
                      ))}
                      <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-gray-200 px-4 py-3 text-sm has-checked:border-black has-checked:bg-gray-50">
                        <input
                          type="radio"
                          name="my-fit-candidate"
                          value="manual"
                          checked={selectedId === "manual"}
                          onChange={() => selectCandidate("manual")}
                          className="accent-black"
                        />
                        입력한 내용으로 저장
                      </label>
                    </div>
                  </fieldset>
                ) : (
                  <p className="text-sm text-gray-600">예시 카탈로그에서 찾지 못했습니다. 입력한 내용과 구매 사이즈로 저장할 수 있습니다.</p>
                )}

                {(selectedCandidate || useManualSize) && (
                  <div className="mt-5">
                    <label htmlFor="my-fit-size" className="mb-2 block text-sm font-semibold">구매 사이즈</label>
                    {selectedCandidate ? (
                      <select id="my-fit-size" className={fieldClass} value={sizeId} onChange={(event) => setSizeId(event.target.value)}>
                        <option value="">구매 사이즈 선택</option>
                        {selectedCandidate.sizes.map((size) => <option key={size.id} value={size.id}>{size.label}</option>)}
                      </select>
                    ) : (
                      <input
                        id="my-fit-size"
                        type="text"
                        placeholder="예: M, 28, 프리사이즈"
                        value={manualSize}
                        onChange={(event) => setManualSize(event.target.value)}
                        className={fieldClass}
                      />
                    )}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={snapshot.status !== "ready" || (!selectedCandidate && !useManualSize)}
                  className={`${buttonClass} mt-5 w-full`}
                >
                  {isSaving ? "저장 중…" : "옷장에 추가"}
                </button>
              </fieldset>
            </form>
          )}

          {snapshot.status === "blocked" && (
            <p role="alert" className={errorClass}>
              저장된 MY FIT 데이터를 읽을 수 없어 등록을 중단했습니다. 기존 데이터와 현재 입력은 보존됩니다.
            </p>
          )}
          {feedback && (
            <p role={feedback.kind === "error" ? "alert" : "status"} className={feedback.kind === "error" ? errorClass : "mt-4 rounded-lg bg-gray-100 px-4 py-3 text-sm"}>
              {feedback.text}
            </p>
          )}
        </section>

        <section aria-labelledby="my-fit-wardrobe" className="rounded-2xl border border-gray-200 bg-white p-6 md:p-8">
          <h2 id="my-fit-wardrobe" className="text-2xl font-bold">이 브라우저의 옷장 기록</h2>
          {snapshot.status === "loading" && <p role="status" className="mt-3 text-sm text-gray-600">옷장을 불러오는 중입니다.</p>}
          {snapshot.status === "ready" && snapshot.entries.length === 0 && (
            <p className="mt-3 text-sm text-gray-600">등록한 옷이 없습니다.</p>
          )}
          {snapshot.entries.length > 0 && (
            <ul className="mt-3 divide-y divide-gray-200">
              {snapshot.entries.map((entry) => (
                <li key={entry.id} className="py-4">
                  <h3 className="font-semibold [overflow-wrap:anywhere]">{entry.selection?.modelName ?? entry.query}</h3>
                  <p className="mt-1 text-sm text-gray-600 [overflow-wrap:anywhere]">
                    {entry.selection?.brand ?? "브랜드 미확인"}{entry.selection && ` · ${entry.selection.variantLabel}`} · 구매 사이즈 {entry.purchasedSizeLabel}
                  </p>
                  <p className="mt-1 text-sm text-gray-600">
                    {entry.selection ? "사용자가 선택함 · 합성 상품" : "상품 미확정"} · {wardrobeSample(entry)
                      ? "추천 화면에서 예시 실측으로 선택할 수 있습니다."
                      : "실측 미확보"}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </main>
  );
}
