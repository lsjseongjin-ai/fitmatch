begin;
create extension if not exists pgtap with schema extensions;
set local search_path = pg_catalog, public, extensions;
select plan(10);
insert into auth.users(id,email) values
 ('12000000-0000-0000-0000-000000000001','account-a@example.invalid'),
 ('12000000-0000-0000-0000-000000000002','account-b@example.invalid');
set local role authenticated;
set local request.jwt.claim.sub='12000000-0000-0000-0000-000000000001';
select is((select result from public.fitmatch_import_wardrobe('[{"legacy_key":"my-fit-v1","legacy_id":"a","input_kind":"name","input_text":"A jeans","purchased_size_label":"27"}]',true)),'inserted','public import allowed');
select is((select input_text from public.fitmatch_list_wardrobe(0)),'A jeans','own listing');
select is((select count(*)::int from public.fitmatch_list_wardrobe(1)),0,'offset works');
select throws_ok($$select * from public.fitmatch_list_wardrobe(-1)$$,'22023',null,'invalid offset');
select throws_ok($$select * from public.fitmatch_import_wardrobe('[]',false)$$,'22023',null,'explicit confirmation required');
reset role;
-- Capture the other account's identifier without giving the caller ownership.
select set_config('fitmatch.test_other_id',(select id::text from fitmatch.wardrobe_items where input_text='A jeans'),true);
set local role authenticated;
set local request.jwt.claim.sub='12000000-0000-0000-0000-000000000002';
select is((select count(*)::int from public.fitmatch_list_wardrobe(0)),0,'other account list isolated');
select is(public.fitmatch_delete_wardrobe(current_setting('fitmatch.test_other_id')::uuid),false,'other account cannot delete');
reset role;
set local role authenticated;
set local request.jwt.claim.sub='12000000-0000-0000-0000-000000000001';
select is(public.fitmatch_delete_wardrobe(current_setting('fitmatch.test_other_id')::uuid),true,'owner can delete');
select is((select result from public.fitmatch_import_wardrobe('[{"legacy_key":"my-fit-v1","legacy_id":"a","input_kind":"name","input_text":"A jeans","purchased_size_label":"27"}]',true)),'deleted','deleted item not restored by retry');
reset role;
set local role anon;
select throws_ok($$select * from public.fitmatch_list_wardrobe(0)$$,'42501',null,'anonymous cannot list');
reset role;
select * from finish();
rollback;
