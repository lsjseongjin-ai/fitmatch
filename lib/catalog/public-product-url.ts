import { canonicalShopUrl, requiresProductId, shopLink } from "../fit-intake/shop-link";

// Stored/public URLs are exact canonical addresses, not arbitrary URL fetch
// targets. Only the two known shop product-number schemes allow a query.
export function publicProductUrl(value: unknown): string | null {
  if(typeof value!=="string"||!value||value.length>1000||/[\u0000-\u0020\u007f\\@#]/.test(value))return null;
  if(canonicalShopUrl(value))return value;
  if(requiresProductId(value))return null;
  try {
    const url=new URL(value);
    if(url.protocol!=="https:"||url.username||url.password||url.port||url.search||value.includes("?")||
       !url.hostname.includes(".")||/^\d+\.\d+\.\d+\.\d+$/.test(url.hostname)||
       /\.(?:localhost|local|internal)\.?$/i.test(url.hostname))return null;
    return url.href;
  }catch{return null;}
}

// A customer may paste a supported tracking/navigation link. Strip these
// fields locally; never use unsupported fields to identify a product.
export function lookupProductUrl(raw:string):string|null{
  const text=raw.trim();
  return shopLink(text)?.url??publicProductUrl(text);
}

export function matchesProductUrl(approved:string,query:string):boolean{
  if(publicProductUrl(approved)!==approved)return false;
  const url=lookupProductUrl(query);
  if(!url)return false;
  const link=shopLink(url);
  return link?shopLink(approved)?.key===link.key:approved===url;
}
