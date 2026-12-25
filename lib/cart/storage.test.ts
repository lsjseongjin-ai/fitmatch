import assert from "node:assert/strict";
import {test} from "node:test";
import {addCartItem,cartKey,readCart,removeCartItem,safePurchaseUrl,updateCart,type CartItem} from "./storage";
const product:CartItem={kind:"approved",variantId:"variant",sizeId:"size27",brand:"Brand",name:"Denim",sizeLabel:"27",url:"https://example.invalid/item",priceKrw:55000};
test("cart preserves sizes separately, deduplicates same size, removes selected size",()=>{
  const first=addCartItem([],product);
  const second=addCartItem(first,{...product,sizeId:"size29",sizeLabel:"29"});
  const third=addCartItem(second,product);
  assert.equal(third.length,2);
  assert.deepEqual(removeCartItem(third,product).map(item=>item.sizeLabel),["29"]);
  assert.deepEqual(readCart(JSON.stringify(third)),third);
});
test("demo products cannot expose a purchase link or prices",()=>{
  const item=addCartItem([],{...product,kind:"demo"})[0];
  assert.equal(item.url,undefined);
  assert.equal(item.priceKrw,undefined);
  assert.equal(addCartItem([item],product).length,2);
});
test("cart rejects unsafe purchase links and skips invalid entries",()=>{
  for(const value of ["javascript:alert(1)","http://example.invalid","https://user:pass@example.invalid"])assert.equal(safePurchaseUrl(value),undefined);
  assert.equal(readCart(JSON.stringify([null,{}, {...product,url:"javascript:alert(1)"}]))[0].url,undefined);
});
test("storage failure does not overwrite unreadable data or report success",()=>{
  let writes=0;
  const corrupt={getItem:()=>"{",setItem:()=>{writes++;}};
  assert.throws(()=>updateCart(corrupt,items=>addCartItem(items,product)));
  assert.equal(writes,0);
  assert.throws(()=>updateCart({getItem:()=>null,setItem:()=>{throw Error("quota");}},items=>addCartItem(items,product)));
  const data=new Map<string,string>();
  const storage={getItem:(key:string)=>data.get(key)??null,setItem:(key:string,val:string)=>{data.set(key,val);}};
  updateCart(storage,items=>addCartItem(items,product));
  assert.equal(readCart(data.get(cartKey)??null)[0].sizeLabel,"27");
});

test("cart keeps canonical shop ID and strips unsafe links without losing saved option",()=>{
  const url="https://www.morvern.co.kr/shop_view/?idx=98765432";
  assert.equal(addCartItem([],{...product,url})[0].url,url);
  for(const invalid of [url+"&token=secret",url+"&idx=1","https://www.morvern.co.kr/shop_view/"]){
    const saved=addCartItem([],{...product,url:invalid})[0];
    assert.equal(saved.url,undefined);assert.equal(saved.sizeId,product.sizeId);
  }
});
