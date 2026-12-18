import { productMeasurementKeys, type MeasurementKey } from "../product-storage";
import { createSearchInput, searchProducts } from "../product-search";
import type { FitProfile, Measurements } from "../fit-profile/profile";
import type { PantsOption } from "../pants/catalog";

export const fitFeedbackKey = "fitmatch-wear-feedback:v1";
export const outcomes = { tight:"작아요", good:"잘 맞아요", loose:"커요" } as const;
export type Outcome = keyof typeof outcomes;
export const dispositions = { kept:"계속 입어요", exchanged:"교환했어요", returned:"반품했어요", undecided:"아직 미정" } as const;
export type Disposition = keyof typeof dispositions;
export type CandidateSource = "demo" | "seller_provided" | "user_confirmed";
export type FeedbackCandidate = { modelKey: string; optionKey:string; name:string; sizeLabel:string; source:CandidateSource; measurementsCm:Measurements };
export type WearFeedback = { id:string; recordedAt:string; version:1; candidate:FeedbackCandidate; outcome:Outcome; disposition:Disposition; parts:Partial<Record<MeasurementKey,Outcome>>; body?:{heightCm?:number;weightKg?:number}; referenceCm?:Measurements; referenceScore?:number; mode:"demo"|"actual" };
const record = (value:unknown):value is Record<string,unknown> => value!==null && typeof value==="object" && !Array.isArray(value);
const positive = (value:unknown,max:number):value is number=>typeof value==="number"&&Number.isFinite(value)&&value>0&&value<=max;
const validOutcome=(value:unknown):value is Outcome=>typeof value==="string"&&Object.hasOwn(outcomes,value);
const validDisposition=(value:unknown):value is Disposition=>typeof value==="string"&&Object.hasOwn(dispositions,value);
function validMeasurements(value:unknown):value is Measurements {return record(value)&&Object.keys(value).length>=3&&Object.keys(value).every((key)=>productMeasurementKeys.includes(key as MeasurementKey)&&positive(value[key],300));}
function validCandidate(value:unknown):value is FeedbackCandidate {return record(value)&&["modelKey","optionKey","name","sizeLabel"].every((key)=>typeof value[key]==="string"&&(value[key] as string).trim().length>0)&&["demo","seller_provided","user_confirmed"].includes(String(value.source))&&validMeasurements(value.measurementsCm);}
function validRecord(value:unknown):value is WearFeedback {
 if(!record(value)||value.version!==1||typeof value.id!=="string"||typeof value.recordedAt!=="string"||!Number.isFinite(Date.parse(value.recordedAt))||!validCandidate(value.candidate)||!validOutcome(value.outcome)||!validDisposition(value.disposition)||!record(value.parts)||!Object.keys(value.parts).every((key)=>productMeasurementKeys.includes(key as MeasurementKey)&&validOutcome((value.parts as Record<string,unknown>)[key])))return false;
 if(value.mode!==(value.candidate.source==="demo"?"demo":"actual"))return false;
 if(value.body!==undefined&&(!record(value.body)||Object.keys(value.body).some((key)=>key!=="heightCm"&&key!=="weightKg")||(value.body.heightCm!==undefined&&!positive(value.body.heightCm,300))||(value.body.weightKg!==undefined&&!positive(value.body.weightKg,500))))return false;
 if(value.referenceCm!==undefined&&!validMeasurements(value.referenceCm))return false;
 if(value.referenceScore!==undefined&&(!value.referenceCm||!Number.isInteger(value.referenceScore)||Number(value.referenceScore)<0||Number(value.referenceScore)>100))return false;
 return true;
}
export function readFeedback(raw:string|null):WearFeedback[]|null {if(raw===null)return [];try{const list:unknown=JSON.parse(raw);return Array.isArray(list)&&list.length<=1000&&list.every(validRecord)?list:null;}catch{return null;}}
export function catalogFeedbackCandidate(option:PantsOption):FeedbackCandidate {return {modelKey:option.modelKey,optionKey:option.optionKey,name:`${option.brand} ${option.name}`,sizeLabel:option.sizeLabel??"미표기",source:option.sellerDataKind==="seller_provided"?"seller_provided":"demo",measurementsCm:{...option.measurements}};}
export function createWearFeedback(input:{id:string;recordedAt:string;candidate:FeedbackCandidate;outcome:Outcome;disposition:Disposition;parts:WearFeedback["parts"];profile:FitProfile|null;includeBody:boolean;includeReference:boolean;triedOn:boolean}):WearFeedback|null {
 const {candidate,profile}=input;if(!input.triedOn&&candidate.source!=="demo")return null;
 const result:WearFeedback={version:1,id:input.id,recordedAt:input.recordedAt,candidate:{...candidate,measurementsCm:{...candidate.measurementsCm}},outcome:input.outcome,disposition:input.disposition,parts:{...input.parts},mode:candidate.source==="demo"?"demo":"actual"};
 if(input.includeBody&&profile&&result.mode==="actual"){const {heightCm,weightKg}=profile.body;if(heightCm!==undefined||weightKg!==undefined)result.body={heightCm,weightKg};}
 if(input.includeReference&&profile?.confirmed&&validMeasurements(profile.measurementsCm)&&result.mode==="actual"){
 result.referenceCm={...profile.measurementsCm};
 if(productMeasurementKeys.every((key)=>positive(candidate.measurementsCm[key],300))){const inputs=Object.fromEntries(Object.entries(result.referenceCm).map(([key,value])=>[key,createSearchInput(String(value),"cm")]));const search=searchProducts(inputs,[{id:0,brand:"",name:candidate.name,price:0,measurements:candidate.measurementsCm as Record<MeasurementKey,number>}]);if(search.status==="success")result.referenceScore=search.results[0].score;}}
 return validRecord(result)?result:null;
}
