import assert from "node:assert/strict";
import { test } from "node:test";
import { handleAccountRequest } from "./account-pilot";
import { handleSellerAction, sellerCsvHeader, sellerCsvRow, sellerCsvMaxBytes } from "./seller-center";
import { previewSellerDraft } from "./seller-draft";

const org="22000000-0000-0000-0000-000000000001";
const actor="12000000-0000-0000-0000-000000000001";
const draft="33000000-0000-0000-0000-000000000001";
const feed="shop-a";
const csv=[sellerCsvHeader,sellerCsvRow([feed,"one","Brand","Denim, Black","women","denim","27",59000,35,46,29,29,21,99,"https://example.invalid/one"])].join("\n");
const product=previewSellerDraft(csv,feed);
assert.ok(product.ok);
const base={expectedUserId:actor,organizationId:org};
const submit={...base,action:"seller_submit",feedKey:feed,csv,confirmed:true};
const config={origin:"http://127.0.0.1:3000",key:"sb_publishable_fixture"};
const request=(body:object, cookie=true)=>new Request(config.origin+"/api/account",{method:"POST",headers:{"Content-Type":"application/json",Origin:config.origin,...(cookie?{Cookie:"fitmatch_account_pilot=aaa.bbb.ccc"}:{})},body:JSON.stringify(body)});
const never=async()=>{assert.fail("must not call seller RPC");};

test("seller draft submission requires explicit confirmation, matching CSV and strict scope",async()=>{
  for(const invalid of [{...submit,confirmed:false},{...submit,feedKey:"shop-b"},{...submit,csv:"x".repeat(sellerCsvMaxBytes+1)},{...submit,organizationId:"bad"},{...submit,verification:"approved"},{...submit,csv:csv.replace(",\"35\"",",\"0\"")}]){
    assert.equal((await handleSellerAction(invalid,never)).status,400);
  }
});
test("seller submit revalidates and calls only narrow RPC with no client approval flag",async()=>{
  const result=await handleSellerAction(submit,async(name,args)=>{
    assert.equal(name,"fitmatch_submit_seller_draft");
    assert.deepEqual(args,{p_organization_id:org,p_feed_key:feed,p_products:product.products,p_confirmed:true});
    return {ok:true,status:200,data:[{draft_id:draft,result:"unchanged",secret:"hidden"}]};
  });
  assert.deepEqual(result,{status:200,body:{ok:true,receipt:{draft_id:draft,result:"unchanged"}}});
});
test("RPC permission rejection is not converted to a successful write",async()=>{
  assert.deepEqual(await handleSellerAction(submit,async()=>({ok:false,status:403,data:{message:"private"}})),{status:403,body:{ok:false,reason:"seller_forbidden"}});
});
test("organization listing strips extra fields and identifies read-only members",async()=>{
  const result=await handleSellerAction({action:"seller_organizations",expectedUserId:actor,offset:0},async(name,args)=>{
    assert.equal(name,"fitmatch_list_seller_organizations");assert.deepEqual(args,{p_offset:0});
    return {ok:true,status:200,data:[{organization_id:org,name:"Shop",role:"viewer",feed_key:feed,secret:"private"}]};
  });
  assert.deepEqual(result.body,{ok:true,organizations:[{organization_id:org,name:"Shop",role:"viewer",feed_key:feed}],hasMore:false});
});
test("draft detail parses exact stored rows and drops unknown upstream fields",async()=>{
  const result=await handleSellerAction({...base,action:"seller_get",draftId:draft},async(name,args)=>{
    assert.equal(name,"fitmatch_get_seller_draft");assert.deepEqual(args,{p_organization_id:org,p_draft_id:draft});
    return {ok:true,status:200,data:[{draft_id:draft,created_at:"2026-12-21",feed_key:feed,products:product.products,private:"hidden"}]};
  });
  assert.deepEqual(result.body,{ok:true,draft:{draft_id:draft,created_at:"2026-12-21",feed_key:feed,products:product.products}});
  assert.equal((await handleSellerAction({...base,action:"seller_get",draftId:draft},async()=>({ok:true,status:200,data:[]}))).status,404);
});
test("seller actions inherit verified account and Origin guard before RPC",async()=>{
  assert.equal((await handleAccountRequest(request(submit,false),config,never)).status,401);
  const upstream=async(path:string,opts:RequestInit)=>{
    assert.equal((opts.headers as Record<string,string>).Authorization,"Bearer aaa.bbb.ccc");
    if(path==="/auth/v1/user")return Response.json({id:actor,email:"seller@example.invalid"});
    assert.equal(path,"/rest/v1/rpc/fitmatch_submit_seller_draft");
    return Response.json([{draft_id:draft,result:"inserted"}]);
  };
  assert.equal((await handleAccountRequest(request({...submit,expectedUserId:org}),config,async path=>{assert.equal(path,"/auth/v1/user");return Response.json({id:actor,email:"seller@example.invalid"});})).status,409);
  const reply=await handleAccountRequest(request(submit),config,upstream);
  assert.equal(reply.status,200);assert.equal(reply.headers.get("cache-control"),"no-store");
  assert.deepEqual(await reply.json(),{ok:true,receipt:{draft_id:draft,result:"inserted"}});
});

test("seller review request only permits confirmed request/cancel and exact organization scope",async()=>{
  const req={...base,action:"seller_review_request",draftId:draft,request:"request",confirmed:true};
  for(const bad of [{...req,confirmed:false},{...req,request:"publish"},{...req,product:product.products}]){
    assert.equal((await handleSellerAction(bad,never)).status,400);
  }
  const r=await handleSellerAction(req,async(name,args)=>{
    assert.equal(name,"fitmatch_request_seller_review");
    assert.deepEqual(args,{p_organization_id:org,p_draft_id:draft,p_action:"request",p_confirmed:true});
    return {ok:true,status:200,data:"pending"};
  });
  assert.deepEqual(r.body,{ok:true,reviewResult:"pending"});
});
test("review decision requires explicit evidence and prevents client-supplied product data",async()=>{
  const req={action:"review_decide",expectedUserId:actor,draftId:draft,decision:"publish",reason:"checked",evidence:"seller rights",confirmed:true};
  for(const bad of [{...req,confirmed:false},{...req,evidence:" "},{...req,products:product.products}]){
    assert.equal((await handleSellerAction(bad,never)).status,400);
  }
  const r=await handleSellerAction(req,async(name,args)=>{
    assert.equal(name,"fitmatch_decide_seller_review");
    assert.deepEqual(args,{p_draft_id:draft,p_action:"publish",p_reason:"checked",p_evidence:"seller rights",p_confirmed:true});
    return {ok:true,status:200,data:"published"};
  });
  assert.deepEqual(r.body,{ok:true,reviewResult:"published"});
  assert.equal((await handleSellerAction(req,async()=>({ok:true,status:200,data:"conflict"}))).status,409);
  assert.equal((await handleSellerAction(req,async()=>({ok:false,status:403,data:{code:"42501"}}))).status,403);
});
test("review queue returns only allowed summary fields",async()=>{
  const result=await handleSellerAction({action:"review_queue",expectedUserId:actor,offset:0},async(name,args)=>{
    assert.equal(name,"fitmatch_review_queue");assert.deepEqual(args,{p_offset:0});
    return {ok:true,status:200,data:[{draft_id:draft,created_at:"2026-12-21",organization_id:org,organization_name:"Fixture",product_count:1,secret:"private"}]};
  });
  assert.deepEqual(result.body,{ok:true,queue:[{draft_id:draft,created_at:"2026-12-21",organization_id:org,organization_name:"Fixture",product_count:1}],hasMore:false});
});

test("managed operations validate precise fields, stock and compare-and-set",async()=>{
  const req={action:"managed_update",expectedUserId:actor,productId:org,draftId:draft,revision:3,operation:"offer",sizeId:actor,price:49000,stock:"sold_out",reason:"stock update",confirmed:true};
  for(const bad of [{...req,price:-1},{...req,price:3.5},{...req,stock:"available"},{...req,revision:-1},{...req,confirmed:false},{...req,operation:"hold"},{...req,measurements:{}}]){
    assert.equal((await handleSellerAction(bad,never)).status,400);
  }
  assert.equal((await handleSellerAction(req,async(name,args)=>{
    assert.equal(name,"fitmatch_update_managed_product");
    assert.deepEqual(args,{p_product_id:org,p_draft_id:draft,p_revision:3,p_action:"offer",p_size_id:actor,p_price:49000,p_stock:"sold_out",p_reason:"stock update",p_confirmed:true});
    return {ok:true,status:200,data:"updated"};
  })).status,200);
  assert.equal((await handleSellerAction(req,async()=>({ok:true,status:200,data:"conflict"}))).status,409);
});
test("managed listing scopes reviewer separately and strips private metadata",async()=>{
  const req={action:"managed_list",expectedUserId:actor,organizationId:null,reviewer:true,offset:0};
  assert.equal((await handleSellerAction({...req,organizationId:org},never)).status,400);
  const clean={product_id:org,draft_id:draft,organization_name:"Shop",brand:"Brand",name:"Denim",seller_paused:false,reviewer_hold:true,revision:1,publication_state:"published",sizes:[{size_id:actor,size_label:"27",price_krw:49000,stock_status:"unknown"}]};
  const r=await handleSellerAction(req,async()=>({ok:true,status:200,data:[{...clean,secret:"private"}]}));
  assert.deepEqual(r.body,{ok:true,managed:[clean],hasMore:false});
});
