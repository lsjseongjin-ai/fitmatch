-- Disposable local Supabase database only.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = pg_catalog, public, extensions;
select plan(16);
insert into auth.users(id,email) values
 ('12000000-0000-0000-0000-000000000001','seller-owner@example.invalid'),
 ('12000000-0000-0000-0000-000000000002','seller-editor@example.invalid'),
 ('12000000-0000-0000-0000-000000000003','seller-viewer@example.invalid'),
 ('12000000-0000-0000-0000-000000000004','seller-other@example.invalid');
insert into fitmatch.seller_organizations(id,name,feed_key) values
 ('22000000-0000-0000-0000-000000000001','Fixture A','shop-a'),
 ('22000000-0000-0000-0000-000000000002','Fixture B','shop-b');
insert into fitmatch.seller_memberships values
 ('22000000-0000-0000-0000-000000000001','12000000-0000-0000-0000-000000000001','owner'),
 ('22000000-0000-0000-0000-000000000001','12000000-0000-0000-0000-000000000002','editor'),
 ('22000000-0000-0000-0000-000000000001','12000000-0000-0000-0000-000000000003','viewer'),
 ('22000000-0000-0000-0000-000000000002','12000000-0000-0000-0000-000000000004','owner');
set local fitmatch_test.feed = '[
 {"product_id":"one","brand":"Fixture","name":"Denim","audience":"women","pants_type":"denim","product_url":null,"sizes":[{"size_label":"S","price_krw":59000,"measurements":{"waist":35,"hip":46,"thigh":29,"rise":29,"hem":21,"length":99}}]},
 {"product_id":"two","brand":"Fixture","name":"Other","audience":"unisex","pants_type":"cotton","product_url":"https://example.invalid/two","sizes":[{"size_label":"M","price_krw":61000,"measurements":{"waist":37,"hip":48,"thigh":30,"rise":29,"hem":21,"length":100}}]}
]';

set local role authenticated;
set local request.jwt.claim.sub = '12000000-0000-0000-0000-000000000001';
select throws_ok($$select * from fitmatch.submit_seller_feed_draft('22000000-0000-0000-0000-000000000001','shop-a',current_setting('fitmatch_test.feed')::jsonb,false)$$,
 '22023',null,'explicit confirmation required');
select is((select result from fitmatch.submit_seller_feed_draft('22000000-0000-0000-0000-000000000001','shop-a',current_setting('fitmatch_test.feed')::jsonb,true)),
 'inserted','owner can submit a private batch');
select is((select jsonb_array_length(payload->'products') from fitmatch.seller_drafts),2,'two products retained together');
select is((select result from fitmatch.submit_seller_feed_draft('22000000-0000-0000-0000-000000000001','shop-a',
 jsonb_build_array(current_setting('fitmatch_test.feed')::jsonb->1,current_setting('fitmatch_test.feed')::jsonb->0),true)),
 'unchanged','reordered product rows are idempotent');
select is((select count(*)::int from fitmatch.seller_drafts),1,'repeat does not duplicate draft');
select throws_ok($$select * from fitmatch.submit_seller_feed_draft('22000000-0000-0000-0000-000000000001','shop-b',current_setting('fitmatch_test.feed')::jsonb,true)$$,
 '42501',null,'feed key must match organization assignment');
select throws_ok($$select * from fitmatch.submit_seller_feed_draft('22000000-0000-0000-0000-000000000002','shop-b',current_setting('fitmatch_test.feed')::jsonb,true)$$,
 '42501',null,'cannot submit to other organization');
select throws_ok($$select * from fitmatch.submit_seller_feed_draft('22000000-0000-0000-0000-000000000001','shop-a',
 jsonb_set(current_setting('fitmatch_test.feed')::jsonb,'{1,sizes,0,measurements,waist}','0'),true)$$,
 '22023',null,'invalid second product does not create batch');
select throws_ok($$select * from fitmatch.submit_seller_feed_draft('22000000-0000-0000-0000-000000000001','shop-a',
 jsonb_set(current_setting('fitmatch_test.feed')::jsonb,'{0,verification_status}','"verified"'),true)$$,
 '22023',null,'verification claim is an unexpected field');
select throws_ok($$insert into fitmatch.seller_drafts(organization_id,title) values('22000000-0000-0000-0000-000000000001','Forged')$$,
 '42501',null,'client cannot bypass draft function');
select is((select count(*)::int from fitmatch.seller_drafts),1,'failed submissions preserve original');
set local request.jwt.claim.sub = '12000000-0000-0000-0000-000000000002';
select is((select result from fitmatch.submit_seller_feed_draft('22000000-0000-0000-0000-000000000001','shop-a',
 jsonb_set(current_setting('fitmatch_test.feed')::jsonb,'{0,sizes,0,price_krw}','60000'),true)),
 'inserted','editor can submit changed data as new draft');
set local request.jwt.claim.sub = '12000000-0000-0000-0000-000000000003';
select throws_ok($$select * from fitmatch.submit_seller_feed_draft('22000000-0000-0000-0000-000000000001','shop-a',current_setting('fitmatch_test.feed')::jsonb,true)$$,
 '42501',null,'viewer cannot submit');
set local request.jwt.claim.sub = '12000000-0000-0000-0000-000000000004';
select is((select count(*)::int from fitmatch.seller_drafts),0,'different organization cannot see drafts');
reset role;
select is((select count(*)::int from fitmatch.size_publications),0,'draft submission never publishes size versions');
set local role anon;
select throws_ok($$select * from fitmatch.submit_seller_feed_draft('22000000-0000-0000-0000-000000000001','shop-a',current_setting('fitmatch_test.feed')::jsonb,true)$$,
 '42501',null,'anonymous cannot submit');
reset role;
select * from finish();
rollback;
