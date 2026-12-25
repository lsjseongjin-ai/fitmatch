// Shared mobile browser regression. Uses synthetic measurements only.
import assert from "node:assert/strict";

export async function verifySellerTable(page){
  await page.getByText("사이즈표 붙여넣기",{exact:true}).click();
  const text=page.getByLabel("사이즈표",{exact:true});
  const flat=page.getByRole("checkbox",{name:/원본의 너비가/});
  const apply=page.getByRole("button",{name:"실측 입력란에 적용"});
  await text.fill("사이즈\tS\tM\n허리단면\t14\t15\n밑위\t11\t12\n총장\t40\t41");
  await page.getByLabel("원본 단위").selectOption("inch");
  assert.ok(await apply.isDisabled());
  await flat.check();
  await apply.click();
  await page.getByText(/누락 실측 6개/).waitFor();
  const waist=page.getByLabel("허리 단면 (cm)",{exact:true});
  assert.equal(await waist.first().inputValue(),"35.56");
  assert.equal(await page.getByLabel("엉덩이 단면 (cm)",{exact:true}).first().inputValue(),"");
  const prices=page.getByLabel("가격 (원)",{exact:true});
  await prices.first().fill("45000");
  await page.getByLabel("공통 가격 (원)",{exact:true}).fill("55000");
  await page.getByRole("button",{name:"빈 가격에 적용"}).click();
  assert.equal(await prices.first().inputValue(),"45000");
  assert.equal(await prices.nth(1).inputValue(),"55000");
  await text.fill("사이즈,허리단면,엉덩이단면,허벅지단면,밑위,밑단단면,총장\n27,35,46,29,29,21,99");
  assert.ok(await apply.isDisabled());
  await page.getByLabel("원본 단위").selectOption("cm");
  await flat.check();
  page.once("dialog",dialog=>dialog.dismiss());
  await apply.click();
  assert.equal(await waist.first().inputValue(),"35.56");
  assert.equal(await prices.count(),2);
  page.once("dialog",dialog=>dialog.accept());
  await apply.click();
  assert.equal(await waist.first().inputValue(),"35");
  assert.equal(await prices.count(),1);
  assert.equal(await prices.first().inputValue(),"");
  await page.getByLabel("공통 가격 (원)",{exact:true}).fill("59000");
  await page.getByRole("button",{name:"빈 가격에 적용"}).click();
  assert.equal(await prices.first().inputValue(),"59000");
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth),false);
  console.log("PASS seller table transpose/inch, missing fields, price preservation, explicit replacement, mobile width");
}
