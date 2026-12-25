import { audiences, pantsTypes, type Audience, type PantsType } from "../pants/attributes";

export type CatalogPresentation={audience?:Audience;pantsType?:PantsType;imageAvailable?:true};
export function validPresentation(value:Record<string,unknown>):boolean{
  const {audience,pantsType,imageAvailable}=value;
  return (audience===undefined&&pantsType===undefined||
    typeof audience==="string"&&Object.hasOwn(audiences,audience)&&typeof pantsType==="string"&&Object.hasOwn(pantsTypes,pantsType))&&
    (imageAvailable===undefined||imageAvailable===true);
}
export function presentationFields(value:CatalogPresentation):CatalogPresentation{
  return {...(value.audience&&value.pantsType?{audience:value.audience,pantsType:value.pantsType}:{}),...(value.imageAvailable?{imageAvailable:true as const}:{})};
}
export type CatalogFilters={audience:Audience|"all";pantsType:PantsType|"all"};
export const allCatalogFilters:CatalogFilters={audience:"all",pantsType:"all"};
export function filterCatalogMatches<T extends {product:CatalogPresentation}>(matches:readonly T[],filters:CatalogFilters):T[]{
  return matches.filter(({product})=>(filters.audience==="all"||product.audience===filters.audience)&&
    (filters.pantsType==="all"||product.pantsType===filters.pantsType));
}
export function productImagePath(variantId:string):string|null{
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(variantId)?"/api/product-image/"+variantId.toLowerCase():null;
}
