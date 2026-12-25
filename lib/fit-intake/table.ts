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

// A pasted line is accepted only if every token belongs to one size.
// Never infer a missing column by position or treat a circumference as width.
const lineLabels:Record<string,MeasurementKey>={
  허리단면:"waist",힙단면:"hip",엉덩이단면:"hip",허벅지단면:"thigh",
  밑단단면:"hem",밑단:"hem",밑위:"rise",앞밑위:"rise",총장:"length",총길이:"length",
};
function parseLabeledLines(text:string,unit:"cm"|"inch"):ReturnType<typeof parseSizeTable>{
  const sizes:TableSize[]=[];
  const seen=new Set<string>();
  const lines=text.split(/\r?\n/);
  const pair=/([가-힣]+(?:\s+단면)?)\s*:?\s*(\d+(?:\.\d+)?)(?:\s*(cm|inch))?/iy;
  const separator=/(?:\s*[/|│ㅣ,]\s*|\s+)/y;
  for(const [index,raw] of lines.entries()){
    const error=(reason:string)=>({ok:false as const,error:`${index+1}행: ${reason}`});
    if(!raw.trim())continue;
    if(sizes.length>=100||raw.length>1000)return error("사이즈 수 또는 한 줄의 길이를 확인해 주세요.");
    const line=raw.normalize("NFKC").trim();
    const prefix=/^([a-z]{1,6}|\d{1,3})(?:\s*\(\s*~?\d{2,3}\s*\))?(?:\s*[:_\-│|]\s*|\s+)/i.exec(line);
    if(!prefix)return error("줄 앞에 구매 사이즈가 있는지 확인해 주세요.");
    const sizeLabel=prefix[1];
    if(seen.has(normalizeLabel(sizeLabel)))return error("같은 사이즈가 두 번 나왔어요.");
    const suffix=/\s*\((cm|inch)\)$/i.exec(line);
    if(suffix&&suffix[1].toLowerCase()!==unit)return error("선택한 단위와 원문의 단위가 달라요.");
    const body=line.slice(0,suffix?.index);
    let cursor=prefix[0].length;
    const measurementsCm:Measurements={};
    while(cursor<body.length){
      pair.lastIndex=cursor;
      const match=pair.exec(body);
      if(!match)return error("부위명과 숫자를 확인해 주세요. 범위나 둘레는 사용할 수 없어요.");
      const label=match[1].replace(/\s/g,"");
      const key=lineLabels[label];
      if(!key)return error(`‘${label}’ 부위명을 확인해 주세요. 너비는 단면으로 표시해 주세요.`);
      if(measurementsCm[key]!==undefined)return error("같은 부위가 두 번 나왔어요.");
      if(match[3]&&match[3].toLowerCase()!==unit)return error("선택한 단위와 원문의 단위가 달라요.");
      const cm=Number(match[2])*(unit==="inch"?2.54:1);
      const rounded=Math.round(cm*10000)/10000;
      if(!Number.isFinite(cm)||cm>300||rounded<=0)return error("실측 숫자를 확인해 주세요.");
      measurementsCm[key]=rounded;
      cursor=pair.lastIndex;
      if(cursor===body.length)break;
      separator.lastIndex=cursor;
      if(!separator.exec(body)||separator.lastIndex===body.length)return error("부위 사이를 공백이나 /로 구분해 주세요.");
      cursor=separator.lastIndex;
    }
    if(Object.keys(measurementsCm).length<3)return error("한 사이즈에 실측을 3개 이상 입력해 주세요.");
    seen.add(normalizeLabel(sizeLabel));
    sizes.push({sizeLabel,measurementsCm});
  }
  return sizes.length?{ok:true,sizes}:{ok:false,error:"실측을 붙여 넣어 주세요."};
}

// Only manual paste accepts a transposed table. External feeds still require
// explicit measurement headers and a source-bound review.
export function parsePastedTable(text:string,unit:"cm"|"inch"){
  const direct=parseSizeTable(text,unit);
  if(direct.ok||text.length>50000)return direct;
  const clean=text.trim();
  if(/(?:허리|힙|엉덩이|허벅지|밑단|밑위|총장|총길이)(?: *단면)? *:? *[0-9]/.test(clean))
    return parseLabeledLines(text,unit);
  // Some size charts annotate the header with matching illustration letters.
  const lines=clean.split(/\r?\n/);
  if(/^사이즈\s*[\t,|]/.test(lines[0])&&!clean.includes('"')){
    const delim=lines[0].includes("\t")?"\t":lines[0].includes("|")?"|":",";
    const columns=lines[0].split(delim).map(cell=>cell.trim().replace(/^[a-f]\.\s*/i,"")
      .replace(/^총길이$/,"총장").replace(/^힙단면$/,"엉덩이단면"));
    if(columns.length>=4&&columns.every(cell=>aliases[normalizedHeader(cell)])){
      const data=lines.slice(1).map(row=>row.split(delim).join("\t"));
      return parseSizeTable([columns.join("\t"),...data].join("\n"),unit);
    }
  }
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
