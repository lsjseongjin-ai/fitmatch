"use client";

import Link from "next/link";
import { useState } from "react";
import { bodyFields, createFitProfile, emptyProfile, fitProfileKey, profileDraft, readFitProfile } from "../../../lib/fit-profile/profile";
import { productMeasurementKeys, type MeasurementKey } from "../../../lib/product-storage";

const bodyLabels = { heightCm: "키 (cm)", weightKg: "몸무게 (kg)", shoeMm: "신발 사이즈 (mm)" };
const labels: Record<MeasurementKey, string> = { waist: "허리 단면", hip: "엉덩이 단면", thigh: "허벅지 단면", rise: "앞밑위", hem: "밑단 단면", length: "총장" };
const field = "mt-1 w-full min-w-0 rounded-lg border border-gray-300 px-3 py-2";
const button = "rounded-lg border border-gray-300 px-4 py-2 text-sm font-semibold";

export default function FitProfilePage() {
  const [draft, setDraft] = useState(emptyProfile);
  const [feedback, setFeedback] = useState("");
  function load() {
    try {
      const saved = readFitProfile(window.localStorage);
      if (!saved) { setFeedback("저장된 프로필이 없거나 읽을 수 없습니다."); return; }
      setDraft(profileDraft(saved));
      setFeedback("저장된 프로필을 불러왔습니다.");
    } catch { setFeedback("브라우저 저장소에 접근할 수 없습니다."); }
  }
  return <main className="mx-auto w-full max-w-2xl px-4 py-8 text-neutral-900" lang="ko">
    <header className="mb-6 flex flex-wrap items-center justify-between gap-2"><h1 className="text-3xl font-bold">내 핏 프로필</h1><Link href="/my-fit" className="text-sm underline">MY FIT</Link></header>
    <p className="mb-4 text-sm text-gray-600">잘 맞는 바지의 치수를 한 번 저장하면 홈과 쇼핑몰 위젯에서 반복 입력할 필요가 없습니다.</p>
    <form className="space-y-5 rounded-xl border border-gray-200 bg-white p-5" onSubmit={(event) => {
      event.preventDefault();
      const saved = createFitProfile(draft);
      if (!saved) { setFeedback("양수인 신체 정보 또는 확인된 바지 실측 3개 이상을 입력하고 실측 확인에 체크해 주세요."); return; }
      try { window.localStorage.setItem(fitProfileKey, JSON.stringify(saved)); setFeedback("이 브라우저에 저장했습니다. 홈 또는 위젯에서 내 핏 불러오기를 이용하세요."); }
      catch { setFeedback("저장에 실패했습니다. 입력값은 유지됩니다."); }
    }}>
      <section><h2 className="font-bold">신체 정보 (선택)</h2><p className="mt-1 text-xs text-gray-600">현재 추천에는 사용하지 않으며, 이 기기에서만 보관됩니다.</p><div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
        {bodyFields.map((key) => <label key={key} className="text-sm">{bodyLabels[key]}<input className={field} type="number" min="0.1" step="any" value={draft.body[key]} onChange={(e) => {setDraft((old) => ({...old, body: {...old.body, [key]: e.target.value}}));setFeedback("");}} /></label>)}
      </div></section>
      <section className="border-t border-gray-200 pt-4"><h2 className="font-bold">내가 잘 입는 바지 실측 (cm)</h2><p className="mt-1 text-xs text-gray-600">직접 확인한 의류 치수를 입력하세요. 허리·엉덩이·허벅지·밑단은 단면 기준입니다.</p>
        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">{productMeasurementKeys.map((key) => <label key={key} className="text-sm">{labels[key]}<input className={field} type="number" min="0.1" step="any" value={draft.measurements[key]} onChange={(e) => {setDraft((old) => ({...old, confirmed: false, measurements: {...old.measurements, [key]: e.target.value}}));setFeedback("");}} /></label>)}</div>
        <label className="mt-4 flex items-start gap-2 text-sm"><input type="checkbox" checked={draft.confirmed} onChange={(e) => setDraft((old) => ({...old, confirmed: e.target.checked}))} /><span>위 치수는 실제로 잘 맞는 내 바지에서 확인한 값입니다.</span></label>
      </section>
      <p className="text-xs text-gray-600">프로필은 서버로 전송되지 않습니다. 다른 기기나 외부 쇼핑몰에서는 브라우저의 저장소 정책에 따라 불러오지 못할 수 있습니다. 저장 시 이전 프로필을 교체합니다.</p>
      <div className="flex flex-wrap gap-2"><button type="button" className={button} onClick={load}>저장된 프로필 불러오기</button><button type="submit" className="rounded-lg bg-black px-4 py-2 text-sm font-semibold text-white">내 프로필 저장</button><button type="button" className={button} onClick={() => {try {window.localStorage.removeItem(fitProfileKey); setDraft(emptyProfile()); setFeedback("이 브라우저의 프로필을 삭제했습니다.");} catch {setFeedback("삭제하지 못했습니다.");}}}>프로필 삭제</button></div>
      <p role="status" className="text-sm text-gray-700">{feedback}</p>
    </form>
    <Link href="/fit-search#search" className="mt-5 inline-block text-sm font-semibold underline">핏 검색으로 돌아가기</Link>
  </main>;
}
