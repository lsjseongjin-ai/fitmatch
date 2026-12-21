// Volatile same-tab navigation only. Never serialize personal measurements
// into a URL, browser storage, cookie or server session.
import { createSearchInput, type SearchInputs, type SearchUnit } from "../product-search";
import { productMeasurementKeys } from "../product-storage";
import { isServerVariantId, measurementsForServer } from "./recommendation-client";

export type ComparisonHandoff = Readonly<{variantId:string;inputs:SearchInputs;source:string;unit:SearchUnit;expiresAt:number}>;
const ttl=60_000;

export function createComparisonHandoff(variantId:string,inputs:SearchInputs,source:string,unit:SearchUnit,now=Date.now()):ComparisonHandoff|null{
  if(!isServerVariantId(variantId)||!Number.isFinite(now)||(unit!=="cm"&&unit!=="inch"))return null;
  const cm=measurementsForServer(inputs);
  if("status" in cm)return null;
  // Copy the exact normalized snapshot. No account identifier is included.
  const copied:SearchInputs=Object.fromEntries(productMeasurementKeys.flatMap(key=>{
    const value=cm[key];
    return value===undefined?[]:[[key,createSearchInput(String(value),"cm")]];
  }));
  return {variantId:variantId.toLowerCase(),inputs:copied,source:source.slice(0,500),unit,expiresAt:now+ttl};
}
export function createHandoffStore(clock=Date.now){
  let pending:ComparisonHandoff|null=null;
  return {
    stage(variantId:string,inputs:SearchInputs,source:string,unit:SearchUnit){
      pending=createComparisonHandoff(variantId,inputs,source,unit,clock());
    },
    peek(variantId:string){
      if(!pending||pending.expiresAt<=clock()||pending.variantId!==variantId.toLowerCase())return null;
      return pending;
    },
    clear(receipt?:ComparisonHandoff){
      if(!receipt||receipt===pending)pending=null;
    },
  };
}
export const comparisonHandoff=createHandoffStore();
