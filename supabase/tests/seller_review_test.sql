begin;
create extension if not exists pgtap with schema extensions;
set local search_path = pg_catalog, public, extensions;
select plan(65);
insert into auth.users(id,email) values
 ('14000000-0000-0000-0000-000000000001','review-seller@example.invalid'),
 ('14000000-0000-0000-0000-000000000002','review-admin@example.invalid'),
 ('14000000-0000-0000-0000-000000000003','review-viewer@example.invalid');
insert into fitmatch.seller_organizations(id,name,feed_key) values ('24000000-0000-0000-0000-000000000001','Review shop','review-a');
insert into fitmatch.seller_memberships values
 ('24000000-0000-0000-0000-000000000001','14000000-0000-0000-0000-000000000001','owner'),
 ('24000000-0000-0000-0000-000000000001','14000000-0000-0000-0000-000000000003','viewer');
insert into fitmatch.catalog_reviewers values
 ('14000000-0000-0000-0000-000000000002'),('14000000-0000-0000-0000-000000000001');
set local fitmatch_test.review_feed='[{"product_id":"one","brand":"Review Fixture","name":"Review Denim","audience":"women","pants_type":"denim","product_url":"https://www.anais.co.kr/shop/shopdetail.html?branduid=98765432","sizes":[{"size_label":"27","price_krw":59000,"measurements":{"waist":35,"hip":46,"thigh":29,"rise":29,"hem":21,"length":99}},{"size_label":"29","price_krw":59000,"measurements":{"waist":38,"hip":49,"thigh":30,"rise":30,"hem":22,"length":101}}]}]';
set local role authenticated;
set local request.jwt.claim.sub='14000000-0000-0000-0000-000000000001';
select throws_ok($$select * from public.fitmatch_submit_seller_draft('24000000-0000-0000-0000-000000000001','review-a',jsonb_set(current_setting('fitmatch_test.review_feed')::jsonb,'{0,product_url}','"https://www.anais.co.kr/shop/shopdetail.html?branduid=98765432&branduid=2"'),true)$$,'22023',null,'duplicate product number rejected');
select throws_ok($$select * from public.fitmatch_submit_seller_draft('24000000-0000-0000-0000-000000000001','review-a',jsonb_set(current_setting('fitmatch_test.review_feed')::jsonb,'{0,product_url}','"https://www.morvern.co.kr/shop_view/"'),true)$$,'22023',null,'missing product number rejected');
select throws_ok($$select * from public.fitmatch_submit_seller_draft('24000000-0000-0000-0000-000000000001','review-a',jsonb_set(current_setting('fitmatch_test.review_feed')::jsonb,'{0,product_url}','"https://www.anais.co.kr/shop/shopdetail.html?branduid=98765432&utm_source=private"'),true)$$,'22023',null,'tracking query rejected');
select throws_ok($$select * from public.fitmatch_submit_seller_draft('24000000-0000-0000-0000-000000000001','review-a',jsonb_set(current_setting('fitmatch_test.review_feed')::jsonb,'{0,product_url}','"https://example.invalid/item?idx=123"'),true)$$,'22023',null,'arbitrary product query rejected');
select set_config('fitmatch_test.review_draft',(select draft_id::text from public.fitmatch_submit_seller_draft('24000000-0000-0000-0000-000000000001','review-a',current_setting('fitmatch_test.review_feed')::jsonb,true)),true);
select is((select review_state from public.fitmatch_list_seller_drafts('24000000-0000-0000-0000-000000000001',0)),'draft','private draft initially');
select throws_ok($$select public.fitmatch_request_seller_review('24000000-0000-0000-0000-000000000001',current_setting('fitmatch_test.review_draft')::uuid,'request',false)$$,'22023',null,'request consent required');
select is(public.fitmatch_request_seller_review('24000000-0000-0000-0000-000000000001',current_setting('fitmatch_test.review_draft')::uuid,'request',true),'pending','seller requests review');
select is((select count(*)::int from public.fitmatch_review_queue(0)),0,'dual role cannot see own queue');
select throws_ok($$select public.fitmatch_decide_seller_review(current_setting('fitmatch_test.review_draft')::uuid,'publish','checked','permission',true)$$,'42501',null,'dual role cannot self approve');
select is(public.fitmatch_request_seller_review('24000000-0000-0000-0000-000000000001',current_setting('fitmatch_test.review_draft')::uuid,'cancel',true),'cancelled','seller cancels before decision');
select is(public.fitmatch_request_seller_review('24000000-0000-0000-0000-000000000001',current_setting('fitmatch_test.review_draft')::uuid,'request',true),'pending','cancelled revision can request again');
set local request.jwt.claim.sub='14000000-0000-0000-0000-000000000003';
select throws_ok($$select public.fitmatch_request_seller_review('24000000-0000-0000-0000-000000000001',current_setting('fitmatch_test.review_draft')::uuid,'cancel',true)$$,'42501',null,'viewer cannot cancel');
select throws_ok($$select * from public.fitmatch_review_queue(0)$$,'42501',null,'viewer cannot read reviewer queue');
set local request.jwt.claim.sub='14000000-0000-0000-0000-000000000002';
select is((select count(*)::int from public.fitmatch_review_queue(0)),1,'independent reviewer sees pending request');
select is((select products from public.fitmatch_review_detail(current_setting('fitmatch_test.review_draft')::uuid)),current_setting('fitmatch_test.review_feed')::jsonb,'reviewer reads exact snapshot');
select throws_ok($$select public.fitmatch_decide_seller_review(current_setting('fitmatch_test.review_draft')::uuid,'publish','checked','',true)$$,'22023',null,'publication requires evidence');
select is(public.fitmatch_decide_seller_review(current_setting('fitmatch_test.review_draft')::uuid,'publish','checked','synthetic permission',true),'published','approved batch published');
select is(public.fitmatch_decide_seller_review(current_setting('fitmatch_test.review_draft')::uuid,'publish','checked','synthetic permission',true),'conflict','repeat decision blocked');
reset role;
select is((select count(*)::int from fitmatch.recommendation_rows where model_name='Review Denim'),12,'two sizes six measurements each');
select is((select distinct product_url from fitmatch.recommendation_rows where model_name='Review Denim'),'https://www.anais.co.kr/shop/shopdetail.html?branduid=98765432','approved URL retains product number');
select set_config('fitmatch_test.review_variant',(select variant_id::text from fitmatch.seller_catalog_links),true);

select is((select distinct audience from fitmatch.recommendation_rows where model_name='Review Denim'),'women','approved target projected');
select is((select distinct pants_type from fitmatch.recommendation_rows where model_name='Review Denim'),'denim','approved pants type projected');
select is((select distinct image_available from fitmatch.recommendation_rows where model_name='Review Denim'),false,'no invented image');
insert into fitmatch.variant_product_images(variant_id,png_bytes) values(current_setting('fitmatch_test.review_variant')::uuid,decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jLtcAAAAASUVORK5CYII=','base64'));
select is((select count(*)::int from fitmatch.read_product_image(current_setting('fitmatch_test.review_variant')::uuid)),0,'unapproved image not returned');
update fitmatch.variant_product_images set store_allowed=true,display_allowed=true,approved_at=now(),permission_evidence='synthetic only';
select is((select distinct image_available from fitmatch.recommendation_rows where model_name='Review Denim'),true,'approved image availability projected');
grant usage on schema extensions to fitmatch_recommendation_reader;
set local role fitmatch_recommendation_reader;
select is((select count(*)::int from fitmatch.read_product_image(current_setting('fitmatch_test.review_variant')::uuid)),1,'restricted reader gets eligible image');
select throws_ok($$select png_bytes from fitmatch.variant_product_images$$,'42501',null,'reader cannot query raw image table');
reset role;
set local role authenticated;
select throws_ok($$select * from fitmatch.read_product_image(current_setting('fitmatch_test.review_variant')::uuid)$$,'42501',null,'authenticated cannot call image reader directly');
reset role;

select set_config('fitmatch_test.managed_product',(select product_id::text from fitmatch.seller_catalog_links),true);
select set_config('fitmatch_test.managed_size',(select sz.id::text from fitmatch.product_sizes sz where sz.size_label='27'),true);
set local role authenticated;
set local request.jwt.claim.sub='14000000-0000-0000-0000-000000000003';
select is((select count(*)::int from public.fitmatch_list_managed_products('24000000-0000-0000-0000-000000000001',false,0)),1,'viewer can see approved catalog');
select throws_ok($$select public.fitmatch_update_managed_product(current_setting('fitmatch_test.managed_product')::uuid,current_setting('fitmatch_test.review_draft')::uuid,0,'pause',null,null,null,'test',true)$$,'42501',null,'viewer cannot pause');
set local request.jwt.claim.sub='14000000-0000-0000-0000-000000000001';
select is((select sizes->0->>'stock_status' from public.fitmatch_list_managed_products('24000000-0000-0000-0000-000000000001',false,0)),'unknown','approved offer starts unknown');
select is(public.fitmatch_update_managed_product(current_setting('fitmatch_test.managed_product')::uuid,current_setting('fitmatch_test.review_draft')::uuid,0,'offer',current_setting('fitmatch_test.managed_size')::uuid,49000,'sold_out','seller stock edit',true),'updated','seller updates offer independently');
select is(public.fitmatch_update_managed_product(current_setting('fitmatch_test.managed_product')::uuid,current_setting('fitmatch_test.review_draft')::uuid,0,'pause',null,null,null,'stale',true),'conflict','stale version cannot overwrite');
select throws_ok($$select public.fitmatch_update_managed_product(current_setting('fitmatch_test.managed_product')::uuid,current_setting('fitmatch_test.review_draft')::uuid,1,'hold',null,null,null,'self-review',true)$$,'42501',null,'cannot self block as reviewer');
reset role;
select is((select count(*)::int from fitmatch.recommendation_rows where model_name='Review Denim'),6,'sold-out 27 excluded while 29 remains');
set local role authenticated;
set local request.jwt.claim.sub='14000000-0000-0000-0000-000000000001';
select is(public.fitmatch_update_managed_product(current_setting('fitmatch_test.managed_product')::uuid,current_setting('fitmatch_test.review_draft')::uuid,1,'pause',null,null,null,'seasonal pause',true),'updated','seller pauses product');
reset role;
select is((select count(*)::int from fitmatch.recommendation_rows where model_name='Review Denim'),0,'paused product not recommended');
select is((select count(*)::int from fitmatch.read_product_image(current_setting('fitmatch_test.review_variant')::uuid)),0,'paused variant image not returned');
set local role authenticated;
set local request.jwt.claim.sub='14000000-0000-0000-0000-000000000002';
select is(public.fitmatch_update_managed_product(current_setting('fitmatch_test.managed_product')::uuid,current_setting('fitmatch_test.review_draft')::uuid,2,'hold',null,null,null,'verification hold',true),'updated','reviewer sets independent hold');
set local request.jwt.claim.sub='14000000-0000-0000-0000-000000000001';
select throws_ok($$select public.fitmatch_update_managed_product(current_setting('fitmatch_test.managed_product')::uuid,current_setting('fitmatch_test.review_draft')::uuid,3,'release',null,null,null,'seller release',true)$$,'42501',null,'seller cannot release hold');
select is(public.fitmatch_update_managed_product(current_setting('fitmatch_test.managed_product')::uuid,current_setting('fitmatch_test.review_draft')::uuid,3,'resume',null,null,null,'seller resume',true),'updated','seller resumes own flag only');
reset role;
select is((select count(*)::int from fitmatch.recommendation_rows where model_name='Review Denim'),0,'review hold remains effective');
set local role authenticated;
set local request.jwt.claim.sub='14000000-0000-0000-0000-000000000002';
select is(public.fitmatch_update_managed_product(current_setting('fitmatch_test.managed_product')::uuid,current_setting('fitmatch_test.review_draft')::uuid,4,'release',null,null,null,'verified again',true),'updated','reviewer releases hold');
set local request.jwt.claim.sub='14000000-0000-0000-0000-000000000001';
select is(public.fitmatch_update_managed_product(current_setting('fitmatch_test.managed_product')::uuid,current_setting('fitmatch_test.review_draft')::uuid,5,'offer',current_setting('fitmatch_test.managed_size')::uuid,49000,'in_stock','restocked',true),'updated','seller restocks size');
reset role;
select is((select distinct price_krw from fitmatch.recommendation_rows where model_name='Review Denim' and size_label='27'),49000::bigint,'public size price updated');
select is((select count(*)::int from fitmatch.seller_commerce_events),6,'all successful changes audited');
-- Create two later drafts before either is approved.
update fitmatch.seller_drafts set created_at=now()-interval '1 day' where id=current_setting('fitmatch_test.review_draft')::uuid;
set local role authenticated;
set local request.jwt.claim.sub='14000000-0000-0000-0000-000000000001';
select set_config('fitmatch_test.review_revision',(select draft_id::text from public.fitmatch_submit_seller_draft('24000000-0000-0000-0000-000000000001','review-a',
 jsonb_set(current_setting('fitmatch_test.review_feed')::jsonb #- '{0,sizes,1}','{0,sizes,0,measurements,waist}','36'),true)),true);
select set_config('fitmatch_test.review_stale',(select draft_id::text from public.fitmatch_submit_seller_draft('24000000-0000-0000-0000-000000000001','review-a',
 jsonb_set(current_setting('fitmatch_test.review_feed')::jsonb,'{0,sizes,0,measurements,waist}','37'),true)),true);
select is(public.fitmatch_request_seller_review('24000000-0000-0000-0000-000000000001',current_setting('fitmatch_test.review_revision')::uuid,'request',true),'pending','revision requested');
select is(public.fitmatch_request_seller_review('24000000-0000-0000-0000-000000000001',current_setting('fitmatch_test.review_stale')::uuid,'request',true),'pending','competing revision requested');
set local request.jwt.claim.sub='14000000-0000-0000-0000-000000000002';
select is(public.fitmatch_decide_seller_review(current_setting('fitmatch_test.review_revision')::uuid,'publish','revision checked','synthetic permission',true),'published','revision published atomically');
select is(public.fitmatch_decide_seller_review(current_setting('fitmatch_test.review_stale')::uuid,'publish','stale checked','synthetic permission',true),'conflict','stale review cannot overwrite revision');
select is(public.fitmatch_decide_seller_review(current_setting('fitmatch_test.review_stale')::uuid,'reject','outdated','',true),'rejected','reviewer rejects stale batch');
reset role;
select is((select count(*)::int from fitmatch.recommendation_rows where model_name='Review Denim'),6,'omitted size withdrawn');
select is((select distinct audience from fitmatch.recommendation_rows where model_name='Review Denim'),'women','classification survives approved revision');
update fitmatch.variant_product_images set revoked_at=now();
select is((select count(*)::int from fitmatch.read_product_image(current_setting('fitmatch_test.review_variant')::uuid)),0,'revoked image no longer served');

select is((select normalized_cm from fitmatch.recommendation_rows where model_name='Review Denim' and measurement_key='waist_flat_width'),36::numeric,'current approved size changed');
select is((select variant_id::text from fitmatch.seller_catalog_links),current_setting('fitmatch_test.review_variant'),'stable variant ID retained');
select is((select count(*)::int from fitmatch.measurement_sets where first_published_at is not null),3,'old approved versions preserved');
select is((select count(*)::int from fitmatch.seller_review_events where action='publish'),2,'approval audit trail');
select is((select distinct price_krw from fitmatch.recommendation_rows where model_name='Review Denim'),49000::bigint,'measurement revision preserves commercial price');
select is((select count(*)::int from fitmatch.seller_size_offers),1,'withdrawn size offer removed');
-- Malformed later row must roll back the entire approval, including an earlier valid product.
set local role authenticated;
set local request.jwt.claim.sub='14000000-0000-0000-0000-000000000001';
select throws_ok($$insert into fitmatch.catalog_reviewers values('14000000-0000-0000-0000-000000000003')$$,'42501',null,'seller cannot provision reviewer');
select set_config('fitmatch_test.bad_batch',(select draft_id::text from public.fitmatch_submit_seller_draft('24000000-0000-0000-0000-000000000001','review-a',
 jsonb_build_array((current_setting('fitmatch_test.review_feed')::jsonb->0)||'{"product_id":"valid-new","name":"Atomic valid"}'::jsonb,
 (current_setting('fitmatch_test.review_feed')::jsonb->0)||'{"product_id":"z-bad-new","name":"Atomic invalid","product_url":"https://127.0.0.1/item"}'::jsonb),true)),true);
select is(public.fitmatch_request_seller_review('24000000-0000-0000-0000-000000000001',current_setting('fitmatch_test.bad_batch')::uuid,'request',true),'pending','batch waits for validation');
set local request.jwt.claim.sub='14000000-0000-0000-0000-000000000002';
select throws_ok($$select public.fitmatch_decide_seller_review(current_setting('fitmatch_test.bad_batch')::uuid,'publish','checked','synthetic permission',true)$$,'22023',null,'bad URL rolls back entire batch');
reset role;
select is((select count(*)::int from fitmatch.products where model_name in ('Atomic valid','Atomic invalid')),0,'no product partially published');
select is((select review_state from fitmatch.seller_drafts where id=current_setting('fitmatch_test.bad_batch')::uuid),'pending','failed approval preserves pending state');
select * from finish();
rollback;
