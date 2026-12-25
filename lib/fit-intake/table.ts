import { productMeasurementKeys, type MeasurementKey } from "../product-storage";
import type { Measurements } from "../fit-profile/profile";
import { parseCsv } from "../seller-import/csv";
import { normalizeLabel } from "../catalog/labels";

export const tableExample = "사이즈\t허리단면\t엉덩이단면\t허벅지단면\t밑위\t밑단단면\t총장\nS\t35\t46\t29\t29\t21\t99\nM\t38\t49\t31\t30\t22\t102\nL\t41\t52\t33\t31\t23\t105";
export type TableSize = { sizeLabel: string; measurementsCm: Measurements };
const aliases: Record<string, MeasurementKey | "size"> = {
  사이즈: "size", SIZE: "size", 허리: "waist", 허리단면: "waist", WAIST: "waist", WAISTFLAT: "waist",
  엉덩이: "hip", 엉덩이단면: "hip", HIP: "hip", HIPFLAT: "hip", 허벅지: "thigh", 허벅지단면: "thigh", THIGH: "thigh", THIGHFLAT: "thigh",
  밑위: "rise", 앞밑위: "rise", RISE: "rise", 밑단: "hem", 밑단단면: "hem", HEM: "hem", HEMFLAT: "hem", 총장: "length", 바지총장: "length", LENGTH: "length", OUTSEAM: "length",
};
function normalizedHeader(value: string) {
  return normalizeLabel(value).replace(/\s/g, "");
}
export function parseSizeTable(text: string, unit: "cm" | "inch"): { ok: true; sizes: TableSize[] } | { ok: false; error: string } {
  if (text.length > 50000) return {ok:false,error:"사이즈표가 너무 깁니다."};
  const clean = text.replace(/^\uFEFF/, "").replace(/^(?:[ \t]*\r?\n)+|(?:\r?\n[ \t]*)+$/g, "");
  if (!clean) return {ok:false,error:"사이즈표를 붙여 넣어 주세요."};
  let rows: readonly (readonly string[])[];
  if (clean.includes("\t")) rows = clean.split(/\r?\n/).filter((row)=>row.trim()).map((row)=>row.split("\t"));
  else { const parsed = parseCsv(clean, 101); if(!parsed.ok)return {ok:false,error:"CSV 형식 오류 또는 100개 사이즈 초과"}; rows=parsed.rows.map((row)=>row.fields); }
  const [header,...data] = rows;
  if (!header || data.length < 1 || data.length > 100) return {ok:false,error:"사이즈표 헤더와 1~100개 사이즈가 필요합니다."};
  const keys = header.map((column)=>aliases[normalizedHeader(column)]);
  if (keys.some((key)=>!key) || new Set(keys).size !== keys.length || !keys.includes("size") || keys.length < 4) return {ok:false,error:"사이즈와 3개 이상 실측 헤더를 확인해 주세요. 둘레값은 지원하지 않습니다."};
  const sizes: TableSize[] = [];
  const seen = new Set<string>();
  for (const [index,row] of data.entries()) {
    const error = (message:string)=>({ok:false as const,error:`${index+2}행: ${message}`});
    if (row.length !== keys.length) return error("헤더와 열 수가 다릅니다.");
    const sizeLabel = row[keys.indexOf("size")].trim();
    if (!sizeLabel || seen.has(normalizeLabel(sizeLabel))) return error("사이즈 누락 또는 중복");
    const measurementsCm: Measurements = {};
    for (const key of productMeasurementKeys) {
      const column = keys.indexOf(key); if(column < 0) continue;
      const raw = row[column].trim(); if (raw === "" || raw === "-") continue;
      const value = Number(raw) * (unit === "inch" ? 2.54 : 1);
      if (!/^\d+(?:\.\d+)?$/.test(raw) || !Number.isFinite(value) || value <= 0 || value > 300) return error("잘못된 실측 숫자");
      measurementsCm[key] = Math.round(value * 10000) / 10000;
    }
    if (Object.keys(measurementsCm).length < 3) return error("실측을 최소 3개 확인해 주세요.");
    seen.add(normalizeLabel(sizeLabel)); sizes.push({sizeLabel,measurementsCm});
  }
  return {ok:true,sizes};
}

// Only manual paste accepts a transposed table. External feeds still require
// explicit measurement headers and a source-bound review.
export function parsePastedTable(text:string,unit:"cm"|"inch"){
  const direct=parseSizeTable(text,unit);
  if(direct.ok||text.length>50000)return direct;
  const clean=text.trim();
  const csv=clean.includes("\t")?null:parseCsv(clean,7);
  const rows=csv===null?clean.split(/\r?\n/).map(row=>row.split("\t")):
    csv.ok?csv.rows.map(row=>row.fields):[];
  if(rows.length<4||rows.length>7||rows[0].length<2||rows[0].length>101||
     aliases[normalizedHeader(rows[0][0])]!=="size"||rows.some(row=>row.length!==rows[0].length)||
     rows.slice(1).some(row=>!aliases[normalizedHeader(row[0])])||
     rows.some(row=>row.some(cell=>/[\r\n\t]/.test(cell))))return direct;
  const transposed=rows[0].map((_,i)=>rows.map(row=>row[i]).join("\t")).join("\n");
  return parseSizeTable(transposed,unit);
}
