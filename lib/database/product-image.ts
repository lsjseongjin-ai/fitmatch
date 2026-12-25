import { productImagePath } from "./catalog-presentation";
export const maxProductImageBytes=262144;
const head=[137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82];
export function validProductPng(value:unknown):value is Uint8Array{
  if(!(value instanceof Uint8Array)||value.length<33||value.length>maxProductImageBytes||!head.every((n,i)=>value[i]===n))return false;
  const data=new DataView(value.buffer,value.byteOffset,value.byteLength);
  const w=data.getUint32(16),h=data.getUint32(20);
  return w>0&&h>0&&w<=1024&&h<=1024;
}
export async function handleProductImage(id:string,read:(id:string)=>Promise<unknown>):Promise<Response>{
  const headers={"Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Cross-Origin-Resource-Policy":"same-origin"};
  if(!productImagePath(id))return new Response(null,{status:404,headers});
  try{
    const bytes=await read(id.toLowerCase());
    if(!validProductPng(bytes))return new Response(null,{status:404,headers});
    return new Response(Uint8Array.from(bytes),{headers:{...headers,"Content-Type":"image/png"}});
  }catch{return new Response(null,{status:503,headers});}
}
