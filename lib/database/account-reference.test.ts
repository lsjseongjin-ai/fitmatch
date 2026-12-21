import assert from "node:assert/strict";
import {test} from "node:test";
import {parsePersonalCm,parsePersonalReference,personalReferenceInputs} from "./account-reference";
import {handleAccountRequest} from "./account-pilot";
import {measurementsForServer} from "./recommendation-client";
const id="10000000-0000-0000-0000-000000000001",user={id,email:"a@example.invalid"};
const cm={waist:35,hip:47,thigh:29,rise:28.5,hem:21,length:99};
const ref={wardrobe_item_id:id,input_text:"Private jeans",purchased_size_label:"28",measurements_cm:cm,is_active:true};
const config={origin:"http://127.0.0.1:3000",key:"sb_publishable_fixture"};
const req=(payload:object)=>new Request(config.origin+"/api/account",{method:"POST",headers:{"Content-Type":"application/json",Origin:config.origin,Cookie:"fitmatch_account_pilot=aaa.bbb.ccc"},body:JSON.stringify(payload)});
const json=(v:unknown)=>Response.json(v);
test("personal inputs require 3 to 6 known positive cm measurements and no body or identity data",()=>{
  for(const v of [null,[],{waist:35,hip:47},{...cm,body:70},{...cm,waist:"35"},{...cm,waist:301},{...cm,waist:0}])assert.equal(parsePersonalCm(v),null);
  assert.deepEqual(parsePersonalCm(cm),cm);
  const parsed=parsePersonalReference({...ref,owner_id:id})!;
  assert.deepEqual(parsed,ref);
  assert.deepEqual(measurementsForServer(personalReferenceInputs(parsed)),cm);
});
test("reference save rejects missing consent, changed account and extra fields before RPC",async()=>{
  let calls=0;const upstream=async()=>{calls++;return json(user);};
  const base={action:"reference_save",expectedUserId:id,id,measurementsCm:cm,confirmed:true};
  for(const body of [{...base,confirmed:false},{...base,expectedUserId:"different"},{...base,measurementSetId:id},{...base,measurementsCm:{waist:35,hip:47}}]){
    const reply=await handleAccountRequest(req(body),config,upstream);
    assert.ok([400,409].includes(reply.status));
  }
  assert.equal(calls,4);
});
test("save sends only validated personal cm and the selected wardrobe ID",async()=>{
  const reply=await handleAccountRequest(req({action:"reference_save",expectedUserId:id,id,measurementsCm:cm,confirmed:true}),config,async(path,opts)=>{
    if(path==="/auth/v1/user")return json(user);
    assert.equal(path,"/rest/v1/rpc/fitmatch_save_personal_reference");
    assert.deepEqual(JSON.parse(String(opts.body)),{p_id:id,p_measurements_cm:cm,p_confirmed:true});
    return json(true);
  });
  assert.deepEqual(await reply.json(),{ok:true,saved:true});
});
test("active reference read checks shape and private scope; absent reference distinct",async()=>{
  const body={action:"reference_get",expectedUserId:id,id:null};
  const run=(data:unknown)=>handleAccountRequest(req(body),config,async path=>json(path==="/auth/v1/user"?user:data));
  assert.deepEqual(await (await run([{...ref,owner_id:id}])).json(),{ok:true,reference:ref});
  assert.deepEqual(await (await run([])).json(),{ok:true,reference:null});
  assert.equal((await run([{...ref,is_active:false}])).status,503);
  assert.equal((await run([{...ref,measurements_cm:{waist:35}}])).status,503);
});
