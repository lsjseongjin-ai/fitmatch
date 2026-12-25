// Only these exact shop routes use query-based product IDs. A provider's
// allowed origins are checked independently; no arbitrary URL is fetched.
export type ShopLink={shop:string;id:string;key:string;url:string};
const tracking=new Set(["utm_source","utm_medium","utm_campaign","utm_content","utm_term","fbclid","gclid"]);
const navigation=new Set(["GfDT","mcode","scode","search","special","xcode"]);
function productField(host:string,path:string){
  const anais=["www.anais.co.kr","anais.co.kr"].includes(host)&&
    ["/shop/shopdetail.html","/m/product.html"].includes(path);
  const morvern=["www.morvern.co.kr","morvern.co.kr"].includes(host)&&path==="/shop_view/";
  return anais?"branduid":morvern?"idx":null;
}

export function requiresProductId(raw:string):boolean{
  try{
    const url=new URL(raw);
    return !!productField(url.hostname,url.pathname);
  }catch{return false;}
}

export function shopLink(raw:unknown):ShopLink|null{
  if(typeof raw!=="string")return null;
  const text=raw.trim();
  if(text.length>1000||/[\u0000-\u001f\\]/.test(text))return null;
  const parts=/^https:\/\/([a-z0-9.-]+)(\/[^?#]*)\?([^#]+)(?:#.*)?$/i.exec(text);
  if(!parts)return null;
  const host=parts[1].toLowerCase(),path=parts[2];
  const field=productField(host,path);
  if(!field)return null;
  const anais=field==="branduid";
  let id="";
  for(const pair of parts[3].split("&")){
    const index=pair.indexOf("=");
    if(index<1)return null;
    const name=pair.slice(0,index),value=pair.slice(index+1);
    if(name===field){
      if(id||!(/^[1-9][0-9]{0,17}$/).test(value))return null;
      id=value;
    }else if(!tracking.has(name)&&!(anais&&navigation.has(name)))return null;
  }
  if(!id)return null;
  return {shop:anais?"아나이스":"모번",id,key:(anais?"anais:":"morvern:")+id,
    url:"https://"+host+path+"?"+field+"="+id};
}

// Only sanitized URLs may cross a provider boundary or be returned as links.
export function canonicalShopUrl(value:unknown):boolean{
  const link=shopLink(value);
  return !!link&&link.url===value;
}
