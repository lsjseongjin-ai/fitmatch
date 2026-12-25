// Synthetic browser regression; no seller media or external requests.
import assert from "node:assert/strict";
import { sampleModels } from "../lib/pants/catalog.ts";
import { runRecommendation } from "../lib/database/recommendation-service.ts";
import { handleProductImage } from "../lib/database/product-image.ts";

export async function verifyCatalogPresentation({browser,baseUrl}) {
  const model=sampleModels.find(item=>item.name==="Basic Straight Denim");
  const mapping={waist:"waist_flat_width",hip:"hip_flat_width",thigh:"thigh_flat_width",rise:"rise",hem:"hem_flat_width",length:"pants_length"};
  const uuid=(group,n)=>group+"0000000-0000-0000-0000-"+String(n).padStart(12,"0");
  const variants=[
    {name:"Synthetic denim",audience:"women",pants_type:"denim",image_available:true},
    {name:"Synthetic slacks",audience:"women",pants_type:"slacks",image_available:true},
    {name:"Synthetic unclassified",audience:null,pants_type:null,image_available:false}
  ];
  const rows=variants.flatMap((v,i)=>model.options.flatMap((size,j)=>Object.entries(mapping).map(([key,measurement_key])=>({
    ...v,product_id:uuid("2",i+1),variant_id:uuid("1",i+1),size_id:uuid("3",i*10+j+1),
    measurement_set_id:uuid("4",i*10+j+1),model_name:v.name,brand_name:"Synthetic",
    size_label:size.sizeLabel,color:"blue",season:null,table_version:"v1",product_url:"https://example.invalid/"+i,
    original_unit:"cm",protocol_version:"garment-v1",measurement_key,
    method:key==="rise"||key==="length"?"linear_length":"flat_width",raw_unit:"cm",
    raw_value:String(size.measurements[key]),normalized_cm:String(size.measurements[key]),
    publication_state:"published",measurement_status:"verified",source_status:"verified",store_permission:"allowed",
    reuse_permission:"allowed",display_permission:"allowed",permission_confirmed:true,price_krw:"49000",stock_status:"in_stock"
  }))));
  const page=await browser.newPage({viewport:{width:390,height:844}});
  try{
    const errors=[];page.on("pageerror",e=>errors.push(String(e)));
    await page.route("**/api/recommendations",async route=>{
      const payload=route.request().postDataJSON();
      const result=await runRecommendation(payload,async id=>id?rows.filter(row=>row.variant_id===id):rows);
      await route.fulfill({json:result});
    });
    await page.route("**/api/product-image/*",async route=>{
      const id=new URL(route.request().url()).pathname.split("/").at(-1);
      const response=await handleProductImage(id,async()=>id===uuid("1",1)?Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jLtcAAAAASUVORK5CYII=","base64"):null);
      await route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer())});
    });
    await page.goto(baseUrl+"/fit-search",{waitUntil:"networkidle"});
    await page.getByRole("button",{name:"예시 기준 옷 불러오기"}).click();
    await page.getByRole("button",{name:"맞춤 상품 찾기",exact:true}).click();
    await page.getByRole("heading",{name:"맞춤 상품 3개"}).waitFor();
    const denim=page.locator(".sr-product-card").filter({hasText:"Synthetic denim"});
    await denim.locator("img").scrollIntoViewIfNeeded();
    await page.waitForFunction(()=>Array.from(document.images).some(img=>img.alt==="Synthetic denim 상품 사진"&&img.naturalWidth>0));
    const slacks=page.locator(".sr-product-card").filter({hasText:"Synthetic slacks"});
    await slacks.scrollIntoViewIfNeeded();
    await slacks.getByText("사진 미등록").waitFor();
    await page.getByLabel("상품 대상").selectOption("women");
    await page.getByRole("heading",{name:"맞춤 상품 2개"}).waitFor();
    await page.getByLabel("바지 종류").selectOption("denim");
    await page.getByRole("heading",{name:"맞춤 상품 1개"}).waitFor();
    assert.equal(await page.locator(".sc-score").textContent(),"96점");
    await page.getByLabel("상품 대상").selectOption("men");
    await page.getByRole("heading",{name:"맞춤 상품 0개"}).waitFor();
    assert.equal(await page.locator(".sc-score").count(),0);
    await page.getByRole("button",{name:"필터 초기화"}).click();
    await page.getByRole("heading",{name:"맞춤 상품 3개"}).waitFor();
    await slacks.click();
    assert.equal(await slacks.getAttribute("aria-pressed"),"true");
    assert.ok((await page.getByRole("link",{name:"이 상품 사이즈별 비교"}).getAttribute("href")).endsWith(uuid("1",2)));
    await page.getByRole("button",{name:"27 사이즈 장바구니 담기"}).click();
    await page.getByRole("link",{name:"장바구니 보기 →"}).click();
    await page.waitForURL("**/cart");
    await page.getByText("Synthetic slacks",{exact:false}).first().waitFor();
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    assert.deepEqual(errors,[]);
    console.log("PASS catalog cards, synthetic image and missing fallback, combined filter, empty state, selection and cart");
  }finally{await page.close();}
}
