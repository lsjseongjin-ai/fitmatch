import assert from "node:assert/strict";
import {test} from "node:test";
import {canonicalShopUrl,shopLink} from "./shop-link";
const desktop="https://www.anais.co.kr/shop/shopdetail.html?branduid=98765432";
const mobile="https://anais.co.kr/m/product.html?branduid=98765432";
const morvern="https://www.morvern.co.kr/shop_view/?idx=98765432";

test("shop identity keeps product number, not navigation, fragments or tracking data",()=>{
  const original=desktop.replace("?","?GfDT=abc%3D&")+"&mcode=001&scode=&search=&special=1&xcode=011&utm_medium=private#info";
  assert.equal(shopLink(original)?.url,desktop);
  assert.equal(shopLink(original)?.key,shopLink(mobile)?.key);
  assert.equal(shopLink(mobile)?.url,mobile);
  assert.equal(shopLink(morvern+"&utm_source=test")?.url,morvern);
  assert.notEqual(shopLink(morvern)?.key,shopLink(mobile)?.key);
  assert.notEqual(shopLink(desktop)?.key,shopLink(desktop+"1")?.key);
  assert.equal(canonicalShopUrl(original),false);
  assert.equal(canonicalShopUrl(desktop),true);
  assert.equal(canonicalShopUrl(null),false);
});
test("shop identity rejects ambiguous IDs, unknown options, route lookalikes and private query keys",()=>{
  for(const input of [desktop+"&branduid=98765432",desktop+"&branduid=1",desktop+"&idx=1",
    desktop+"&color=red",mobile+"&session=secret",morvern+"&GfDT=value",morvern+"&%69dx=2",
    morvern.replace("idx=","idx=0"),morvern.replace("idx=","idx=-"),morvern+"%20",morvern+"a",
    morvern.replace("www.","user@www."),morvern.replace(".kr/",".kr.evil.invalid/"),
    morvern.replace("https:","http:"),desktop.replace("/shop/","/other/"),desktop+"0".repeat(19),
    "https://www.anais.co.kr/shop/shopdetail.html?utm_source=foo",undefined]){
    assert.equal(shopLink(input),null,String(input));
  }
});
