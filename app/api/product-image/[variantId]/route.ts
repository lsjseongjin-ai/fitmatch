import { readProductImage } from "@/lib/database/recommendation-db-server";
import { handleProductImage } from "@/lib/database/product-image";
export async function GET(_request:Request,{params}:{params:Promise<{variantId:string}>}){
  return handleProductImage((await params).variantId,readProductImage);
}
