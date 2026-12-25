begin;
create extension if not exists pgtap with schema extensions;
set local search_path = pg_catalog, public, extensions;
select plan(20);
insert into auth.users(id,email) values
 ('13000000-0000-0000-0000-000000000001','center-owner@example.invalid'),
 ('13000000-0000-0000-0000-000000000002','center-viewer@example.invalid'),
 ('13000000-0000-0000-0000-000000000003','center-other@example.invalid'),
 ('13000000-0000-0000-0000-000000000004','center-editor@example.invalid');
insert into fitmatch.seller_organizations(id,name,feed_key) values
 ('23000000-0000-0000-0000-000000000001','Fixture A','center-a'),
 ('23000000-0000-0000-0000-000000000002','Fixture B','center-b');
insert into fitmatch.seller_memberships values
 ('23000000-0000-0000-0000-000000000001','13000000-0000-0000-0000-000000000001','owner'),
 ('23000000-0000-0000-0000-000000000001','13000000-0000-0000-0000-000000000002','viewer'),
 ('23000000-0000-0000-0000-000000000002','13000000-0000-0000-0000-000000000003','owner'),
 ('23000000-0000-0000-0000-000000000001','13000000-0000-0000-0000-000000000004','editor');
set local fitmatch_test.center_feed = '[{"product_id":"one","brand":"Fixture","name":"Denim","audience":"women","pants_type":"denim","product_url":null,"sizes":[{"size_label":"27","price_krw":59000,"measurements":{"waist":35,"hip":46,"thigh":29,"rise":29,"hem":21,"length":99}}]}]';
set local role authenticated;
set local request.jwt.claim.sub='13000000-0000-0000-0000-000000000001';
select is((select count(*)::int from public.fitmatch_list_seller_organizations(0)),1,'owner sees only membership');
select is((select role from public.fitmatch_list_seller_organizations(0)),'owner','actual membership role');
select is((select feed_key from public.fitmatch_list_seller_organizations(0)),'center-a','allocated feed key');
select throws_ok($$select * from public.fitmatch_list_seller_organizations(-1)$$,'22023',null,'invalid offset rejected');
select throws_ok($$select * from public.fitmatch_submit_seller_draft('23000000-0000-0000-0000-000000000001','center-a',current_setting('fitmatch_test.center_feed')::jsonb,false)$$,'22023',null,'explicit confirmation required');
select is((select result from public.fitmatch_submit_seller_draft('23000000-0000-0000-0000-000000000001','center-a',current_setting('fitmatch_test.center_feed')::jsonb,true)),'inserted','owner may submit draft');
select is((select result from public.fitmatch_submit_seller_draft('23000000-0000-0000-0000-000000000001','center-a',current_setting('fitmatch_test.center_feed')::jsonb,true)),'unchanged','retry same batch');
select is((select product_count from public.fitmatch_list_seller_drafts('23000000-0000-0000-0000-000000000001',0)),1,'private summary returned');
select pg_catalog.set_config('fitmatch_test.center_draft',(select draft_id::text from public.fitmatch_list_seller_drafts('23000000-0000-0000-0000-000000000001',0)),true);
select is((select products from public.fitmatch_get_seller_draft('23000000-0000-0000-0000-000000000001',current_setting('fitmatch_test.center_draft')::uuid)),current_setting('fitmatch_test.center_feed')::jsonb,'stored size values unchanged');
select throws_ok($$select * from public.fitmatch_list_seller_drafts('23000000-0000-0000-0000-000000000001',-1)$$,'22023',null,'invalid draft offset blocked');
select throws_ok($$select * from public.fitmatch_submit_seller_draft('23000000-0000-0000-0000-000000000001','center-b',current_setting('fitmatch_test.center_feed')::jsonb,true)$$,'42501',null,'incorrect feed key blocked');
set local request.jwt.claim.sub='13000000-0000-0000-0000-000000000002';
select is((select role from public.fitmatch_list_seller_organizations(0)),'viewer','viewer role preserved');
select is((select count(*)::int from public.fitmatch_get_seller_draft('23000000-0000-0000-0000-000000000001',current_setting('fitmatch_test.center_draft')::uuid)),1,'viewer may inspect own org draft');
select throws_ok($$select * from public.fitmatch_submit_seller_draft('23000000-0000-0000-0000-000000000001','center-a',current_setting('fitmatch_test.center_feed')::jsonb,true)$$,'42501',null,'viewer cannot submit');
set local request.jwt.claim.sub='13000000-0000-0000-0000-000000000003';
select throws_ok($$select * from public.fitmatch_list_seller_drafts('23000000-0000-0000-0000-000000000001',0)$$,'42501',null,'other organization cannot list');
select throws_ok($$select * from public.fitmatch_get_seller_draft('23000000-0000-0000-0000-000000000001',current_setting('fitmatch_test.center_draft')::uuid)$$,'42501',null,'other organization cannot retrieve by guessed ID');
select is((select count(*)::int from public.fitmatch_get_seller_draft('23000000-0000-0000-0000-000000000002',current_setting('fitmatch_test.center_draft')::uuid)),0,'own org ID cannot reveal other draft');
set local request.jwt.claim.sub='13000000-0000-0000-0000-000000000004';
select is((select result from public.fitmatch_submit_seller_draft('23000000-0000-0000-0000-000000000001','center-a',jsonb_set(current_setting('fitmatch_test.center_feed')::jsonb,'{0,sizes,0,price_krw}','60000'),true)),'inserted','editor creates changed batch');
reset role;
select is((select count(*)::int from fitmatch.recommendation_rows),0,'drafts invisible in recommendation projection');
set local role anon;
select throws_ok($$select * from public.fitmatch_list_seller_organizations(0)$$,'42501',null,'anonymous RPC denied');
reset role;
select * from finish();
rollback;
