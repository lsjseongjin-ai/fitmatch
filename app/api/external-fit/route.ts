import { configuredSource, externalService, handleExternal } from "@/lib/fit-intake/external-service";

let previous:string|undefined;
let service=externalService(null);
export async function POST(request:Request){
  const raw=process.env.FITMATCH_EXTERNAL_PROVIDER_JSON;
  if(raw!==previous){
    previous=raw;
    service=externalService(configuredSource(raw));
  }
  return handleExternal(request,service);
}
