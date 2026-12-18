import { parseSizeTable, type TableSize } from "./table";
export type OcrToken = { text: string; x: number; y: number; width: number; height: number; confidence: number };
export function isOcrTokens(value:unknown): value is OcrToken[] {
  return Array.isArray(value) && value.length<=1200 && value.every((item)=>item && typeof item.text==="string" && item.text.length<=200 && [item.x,item.y,item.width,item.height,item.confidence].every((number)=>typeof number==="number" && Number.isFinite(number) && number>=0 && number<=1));
}
export function tokenRows(tokens: readonly OcrToken[]): string[][] {
  const rows: {y:number;height:number;tokens:OcrToken[]}[]=[];
  for(const token of [...tokens].sort((a,b)=>b.y-a.y || a.x-b.x)) {
    const row=rows.find((r)=>Math.abs(r.y-token.y)<=Math.max(0.003,Math.min(r.height,token.height)*0.55));
    if(row)row.tokens.push(token); else rows.push({y:token.y,height:token.height,tokens:[token]});
  }
  return rows.map((row)=>row.tokens.sort((a,b)=>a.x-b.x).map((token)=>token.text));
}
const headerRow=(row:string[])=>row.reduce<string[]>((out,word)=>{if(word==="단면" && /^(허리|엉덩이|허벅지|밑단)$/.test(out.at(-1)??""))out[out.length-1]+="단면";else out.push(word.replace(/\((?:cm|inch)\)$/i,""));return out;},[]);
export function extractOcrTable(tokens:readonly OcrToken[],unit:"cm"|"inch"): {raw:string;table:string;sizes:TableSize[]|null} {
  const rows=tokenRows(tokens); const raw=rows.map((r)=>r.join("\t")).join("\n");
  // Only accept a recognizable header and a contiguous block of complete rows. Never invent cells.
  const candidates:{table:string;sizes:TableSize[]}[]=[];
  for(let i=0;i<rows.length-1;i++) {
    const header=headerRow(rows[i]);
    if (!header.some((word)=>/^(SIZE|사이즈)$/i.test(word)))continue;
    const rowsAfter:string[][]=[];
    for(let j=i+1;j<rows.length;j++) {const row=rows[j]; if(row.length!==header.length)break;rowsAfter.push(row);}
    if(!rowsAfter.length)continue;
    const table=[header,...rowsAfter].map((r)=>r.join("\t")).join("\n");const parsed=parseSizeTable(table,unit);if(parsed.ok)candidates.push({table,sizes:parsed.sizes});
  }
  return candidates.length===1?{raw,...candidates[0]}:{raw,table:raw,sizes:null};
}
