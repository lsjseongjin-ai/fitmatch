import { productMeasurementKeys, type MeasurementKey } from "../product-storage";
import { createSearchInput, type SearchInputs } from "../product-search";
export type PersonalCm=Partial<Record<MeasurementKey,number>>;
export type PersonalReference={wardrobe_item_id:string;input_text:string;purchased_size_label:string;measurements_cm:PersonalCm;is_active:boolean};
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function parsePersonalCm(v:unknown):PersonalCm|null{
  if(!record(v)||Object.keys(v).length<3||Object.keys(v).length>6)return null;
  const entries=Object.entries(v);
  if(entries.some(([k,n])=>!productMeasurementKeys.includes(k as MeasurementKey)||typeof n!=="number"||!Number.isFinite(n)||n<=0||n>300))return null;
  return Object.fromEntries(entries);
}
export function parsePersonalReference(v:unknown):PersonalReference|null{
  if(!record(v)||typeof v.wardrobe_item_id!=="string"||!uuid.test(v.wardrobe_item_id)||typeof v.input_text!=="string"||!v.input_text.trim()||v.input_text.length>1000||typeof v.purchased_size_label!=="string"||!v.purchased_size_label.trim()||v.purchased_size_label.length>100||typeof v.is_active!=="boolean")return null;
  const cm=parsePersonalCm(v.measurements_cm);
  return cm?{wardrobe_item_id:v.wardrobe_item_id,input_text:v.input_text,purchased_size_label:v.purchased_size_label,measurements_cm:cm,is_active:v.is_active}:null;
}
export function personalReferenceInputs(ref:PersonalReference):SearchInputs{
  return Object.fromEntries(Object.entries(ref.measurements_cm).map(([key,value])=>[key,createSearchInput(String(value),"cm")]));
}
