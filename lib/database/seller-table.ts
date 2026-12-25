import { parsePastedTable } from "../fit-intake/table";
import { productMeasurementKeys, type MeasurementKey } from "../product-storage";

export type SellerInputRow = Record<MeasurementKey | "size" | "price", string>;

export const blankSellerRow = (): SellerInputRow => ({size:"",price:"",waist:"",hip:"",thigh:"",rise:"",hem:"",length:""});

/** Client-side aid only. Missing measurements remain empty, and the existing
 * draft preview and server validation still require all six measurements. */
export function sellerTableRows(text:string,unit:"cm"|"inch"):
  {ok:true;rows:SellerInputRow[];missing:number}|{ok:false;error:string}{
  const parsed=parsePastedTable(text,unit);
  if(!parsed.ok)return parsed;
  const rows:SellerInputRow[]=[];
  let missing=0;
  for(const size of parsed.sizes){
    if(size.sizeLabel.length>50||[...size.sizeLabel].some(c=>c.charCodeAt(0)<32||c.charCodeAt(0)===127))
      return {ok:false,error:"사이즈 표기를 확인해 주세요."};
    const row={...blankSellerRow(),size:size.sizeLabel};
    for(const key of productMeasurementKeys){
      const value=size.measurementsCm[key];
      if(value===undefined){missing++;continue;}
      if(!Number.isFinite(value)||value<=0||value>300)
        return {ok:false,error:"실측 숫자를 확인해 주세요."};
      row[key]=String(value);
    }
    rows.push(row);
  }
  return {ok:true,rows,missing};
}

export function applyCommonPrice(rows:readonly SellerInputRow[],text:string):
  {ok:true;rows:SellerInputRow[];filled:number}|{ok:false;error:string}{
  const price=text.trim();
  if(!/^\d+$/.test(price)||!Number.isSafeInteger(Number(price)))
    return {ok:false,error:"공통 가격은 0 이상의 정수(원)로 입력해 주세요."};
  let filled=0;
  const next=rows.map(row=>{
    if(row.price.trim())return row;
    filled++;
    return {...row,price:String(Number(price))};
  });
  return {ok:true,rows:next,filled};
}
