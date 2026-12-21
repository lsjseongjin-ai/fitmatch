"use client";

import ServerCatalog from "../server-recommendations/catalog";
import { useState } from "react";
import "./size-check.css";
import Link from "next/link";
import { createMyFitStore } from "../../lib/my-fit/storage";
import { confirmedReferences, wardrobeReferences, type FitChoice } from "../../lib/embed/references";
import { fitReferencesKey } from "../../lib/fit-intake/references";
import { readFitProfile, profileSearchInputs } from "../../lib/fit-profile/profile";
import { useSearchParams } from "next/navigation";
import { getEmbedProduct, recommendEmbedSize } from "../../lib/embed/recommendation";
import { demoInputs, demoValues } from "../../lib/embed/demo";
import { createSearchInput, type SearchInputs } from "../../lib/product-search";
import { productMeasurementKeys, type MeasurementKey } from "../../lib/product-storage";

const labels: Record<MeasurementKey, string> = {
  waist: "허리 단면", hip: "엉덩이 단면", thigh: "허벅지 단면",
  rise: "밑위", hem: "밑단 단면", length: "총장",
};
const empty = { waist: "", hip: "", thigh: "", rise: "", hem: "", length: "" };
const example = demoValues;

export default function FitWidget() {
  const params = useSearchParams();
  if (params.get("data") === "server") return <ServerCatalog variantId={params.get("variant") ?? ""} embedded example={params.get("example") === "1"} />;
  const key = params.get("product");
  const showExample = params.get("example") === "1";
  const model = getEmbedProduct(key);
  if (!model) return <main className="p-4 text-sm" role="alert">등록된 상품을 찾을 수 없습니다. 상품 식별자를 확인해 주세요.</main>;
  return <SizeForm key={model.modelKey + (showExample ? ":example" : "")} model={model} showExample={showExample} />;
}

export function SizeForm({ model, showExample, standalone = false }: { model: NonNullable<ReturnType<typeof getEmbedProduct>>; showExample: boolean; standalone?: boolean }) {
  const [values, setValues] = useState(showExample ? example : empty);
  const [source, setSource] = useState(showExample ? "합성 예시 · 데일리 팬츠 28" : "");
  const [message, setMessage] = useState("");
  const [manual, setManual] = useState(false);
  const [references, setReferences] = useState<FitChoice[] | null>(null);
  const [result, setResult] = useState<ReturnType<typeof recommendEmbedSize> | null>(() => showExample ? recommendEmbedSize(model.modelKey, demoInputs) : null);

  function compare(inputs: SearchInputs, label: string) {
    setValues(Object.fromEntries(productMeasurementKeys.map((key) => [key, inputs[key]?.raw ?? ""])) as typeof empty);
    setSource(label);
    setMessage("");
    setManual(false);
    setResult(recommendEmbedSize(model.modelKey, inputs));
  }

  function loadFitProfile() {
    try {
      const profile = profileSearchInputs(readFitProfile(window.localStorage));
      if (!profile) { setMessage("확인된 바지 실측 프로필이 없습니다. MY FIT에 내 옷을 등록하거나 예시로 체험해 주세요."); return; }
      compare(profile, "저장된 핏 프로필 · 확인된 의류 실측");
    } catch { setMessage("이 브라우저에서 프로필을 읽을 수 없습니다."); }
  }

  function loadWardrobe() {
    const store = createMyFitStore(() => window.localStorage, () => undefined);
    store.reload();
    const snapshot = store.getSnapshot();
    let confirmed: ReturnType<typeof confirmedReferences> = null;
    try { confirmed = confirmedReferences(window.localStorage.getItem(fitReferencesKey)); } catch { /* Storage unavailable */ }
    const available = [...(confirmed ?? []), ...(snapshot.status === "ready" ? wardrobeReferences(snapshot.entries) : [])];
    setReferences(available);
    setMessage(snapshot.status !== "ready" || confirmed === null ? "일부 저장 데이터를 읽을 수 없습니다." : available.length ? "" : "비교 가능한 실측이 연결된 옷이 없습니다. MY FIT에 등록하거나 핏 프로필을 이용해 주세요.");
  }

  function update(key: MeasurementKey, value: string) {
    setValues((old) => ({ ...old, [key]: value }));
    setSource("");
    setMessage("");
    setResult(null);
  }

  function reset() {
    setValues(empty); setResult(null); setSource(""); setMessage(""); setManual(false); setReferences(null);
  }

  const best = result?.status === "success" ? result.results[0] : undefined;
  const button = "sc-button";
  return (
    <div className="sc-widget" lang="ko">
      <div className="sc-widget-header">
        <p className="sc-meta">FITMATCH · {"dataKind" in model && model.dataKind === "seller_provided" ? "판매자 제공 실측" : "예시 상품"}</p>
        <h2 className="sc-title">나에게 맞는 사이즈 찾기</h2>
        <p className="sc-product">{model.brand} · {model.name}</p>
      </div>
      <p className="sc-prompt">비교할 내 옷을 선택하세요.</p>
      <div className="sc-choices">
        <button type="button" className={button} onClick={loadWardrobe}>MY FIT 옷장에서 선택</button>
        <button type="button" className={button} onClick={loadFitProfile}>저장된 핏으로 비교</button>
        <button type="button" className={button} onClick={() => compare(demoInputs, "합성 예시 · 데일리 팬츠 28")}>예시로 바로 비교</button>
        <button type="button" className={button} aria-expanded={manual} aria-controls="manual-measurements" onClick={() => setManual(!manual)}>실측 직접 입력 {manual ? "−" : "+"}</button>
      </div>
      {references && references.length > 0 && <div className="sc-references">
        {references.map((reference) => <button className="sc-reference" key={reference.id} onClick={() => compare(reference.inputs, reference.label + (reference.kind === "demo" ? " · 예시 실측" : " · 확인된 실측"))}>{reference.label} <span className="sc-muted">· {reference.kind === "demo" ? "예시 실측" : "확인된 실측"}</span></button>)}
      </div>}
      {message && <div role="status" className="sc-message">{message}{standalone && <Link href="/my-fit/import" className="sc-block-link">내 옷 등록하기</Link>}</div>}
      {manual && <form id="manual-measurements" className="sc-manual" onSubmit={(event) => {
        event.preventDefault();
        const inputs: SearchInputs = Object.fromEntries(productMeasurementKeys.map((key) => [key, createSearchInput(values[key], "cm")]));
        setSource("직접 입력한 바지 실측"); setResult(recommendEmbedSize(model.modelKey, inputs)); setMessage("");
      }}>
        <p className="sc-manual-hint">잘 맞는 바지의 실측을 최소 3개 입력하세요. 허리·엉덩이·허벅지·밑단은 단면입니다.</p>
        <div className="sc-fields">
          {productMeasurementKeys.map((key) => <label key={key} className="sc-field">
            {labels[key]} (cm)
            <input className="sc-input" type="number" min="0.1" step="any" inputMode="decimal" value={values[key]} onChange={(e) => update(key, e.target.value)} />
          </label>)}
        </div>
        <button type="submit" className="sc-submit">사이즈 비교</button>
      </form>}
      <div aria-live="polite">
        {result?.status === "error" && <p className="sc-error" role="alert">3개 이상의 올바른 실측값을 입력해 주세요.</p>}
        {best && result?.status === "success" && <section className="sc-results">
          <p className="sc-muted">비교 기준: {source}</p>
          <div className="sc-recommendation">
            <div><p className="sc-label">실측 기준 추천 사이즈</p><p className="sc-size">{best.product.sizeLabel}</p></div>
            <div className="sc-right"><p className="sc-score">{best.score}<span className="sc-label">점</span></p><p className="sc-muted">실측 유사도</p></div>
          </div>
          <div className="sc-table-wrap">
            <table className="sc-table">
              <caption className="sc-table-caption">부위별 비교 (cm)</caption>
              <thead className="sc-table-head"><tr><th className="sc-left">부위</th><th className="sc-right">내 옷</th><th className="sc-right">상품</th><th className="sc-right">차이</th></tr></thead>
              <tbody>{productMeasurementKeys.filter((key) => best.differences[key] !== undefined).map((key) => <tr className="sc-table-row" key={key}><th scope="row" className="sc-left">{labels[key]}</th><td className="sc-right">{result.measurementsCm[key]?.toFixed(1)}</td><td className="sc-right">{best.product.measurements[key].toFixed(1)}</td><td className="sc-right">{best.differences[key]! > 0 ? "+" : ""}{best.differences[key]!.toFixed(1)}</td></tr>)}</tbody>
            </table>
          </div>
          <h3 className="sc-rank-heading">사이즈별 유사도</h3>
          <ul className="sc-ranking">{result.results.map((item) => <li key={item.product.optionKey} className="sc-rank"><span>{item.product.sizeLabel}{item === best ? " · 추천" : ""}</span><span className="sc-numeric">{item.score}점</span></li>)}</ul>
          <div className="sc-result-links"><a className="sc-link" href={`/my-fit/feedback?product=${encodeURIComponent(best.product.modelKey)}&size=${encodeURIComponent(best.product.optionKey)}`}>착용 결과 기록</a><button type="button" onClick={reset} className="sc-link">다시 비교</button></div>
        </section>}
      </div>
      <p className="sc-disclaimer">점수는 의류 실측 유사도이며 실제 착용 적합성을 보장하지 않습니다. 저장된 데이터는 이 사이트에서 읽을 수 있는 경우에만 불러옵니다.</p>
    </div>
  );
}
