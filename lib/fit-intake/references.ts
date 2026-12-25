import { parseFitProfile, type Measurements } from "../fit-profile/profile";
export const fitReferencesKey="fitmatch-confirmed-references:v1";
export type FitReference={id:string;name:string;sizeLabel:string;source:"url"|"name"|"image"|"table";sourceUrl?:string;variantId?:string;measurementsCm:Measurements};
export function parseReferences(raw:string|null):FitReference[]|null {
  if(raw===null)return [];
  try {const value:unknown=JSON.parse(raw);if(!Array.isArray(value)||value.length>200)return null;
    if(!value.every((item)=>item&&typeof item.id==="string"&&typeof item.name==="string"&&item.name.trim()&&typeof item.sizeLabel==="string"&&item.sizeLabel.trim()&&["url","name","image","table"].includes(item.source)&&!!parseFitProfile({version:1,body:{},measurementsCm:item.measurementsCm,confirmed:true})&&Object.keys(item.measurementsCm).length>=3))return null;
    return value;
  }catch{return null;}
}
