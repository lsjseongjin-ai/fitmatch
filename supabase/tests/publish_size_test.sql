-- Disposable test fixture only. No external source or real approval.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = pg_catalog, public, extensions;
select plan(42);
insert into fitmatch.brands(id,name) values ('44000000-0000-0000-0000-000000000001','Fixture brand');
insert into fitmatch.products(id,brand_id,category,model_name) values
 ('44100000-0000-0000-0000-000000000001','44000000-0000-0000-0000-000000000001','pants','Fixture denim');
insert into fitmatch.product_variants(id,product_id,category,variant_key) values
 ('44200000-0000-0000-0000-000000000001','44100000-0000-0000-0000-000000000001','pants','blue');
insert into fitmatch.product_sizes(id,variant_id,category,size_key,size_label) values
 ('44300000-0000-0000-0000-000000000001','44200000-0000-0000-0000-000000000001','pants','27','27'),
 ('44300000-0000-0000-0000-000000000002','44200000-0000-0000-0000-000000000001','pants','28','28');
insert into fitmatch.sources(id,provider,kind,verification_status,store_permission,reuse_permission,display_permission,permission_evidence,checked_at)
 values ('55000000-0000-0000-0000-000000000001','Fixture source','external_lookup','verified','allowed','allowed','allowed','synthetic only',now());
insert into fitmatch.measurement_sets(id,size_id,category,source_id,candidate_id,product_url,table_version,protocol_version,original_unit,retrieved_at,verification_status) values
 ('66000000-0000-0000-0000-000000000001','44300000-0000-0000-0000-000000000001','pants','55000000-0000-0000-0000-000000000001','fixture','https://example.invalid/denim','v1','garment-v1','cm',now(),'verified'),
 ('66000000-0000-0000-0000-000000000002','44300000-0000-0000-0000-000000000001','pants','55000000-0000-0000-0000-000000000001','fixture','https://example.invalid/denim','v2','garment-v1','cm',now(),'verified'),
 ('66000000-0000-0000-0000-000000000003','44300000-0000-0000-0000-000000000002','pants','55000000-0000-0000-0000-000000000001','fixture','https://example.invalid/denim','v3','garment-v1','cm',now(),'verified');
insert into fitmatch.measurement_values(measurement_set_id,category,protocol_version,measurement_key,method,raw_label,raw_unit,raw_value)
select ms.id,'pants','garment-v1',v.key,v.method,v.key,'cm',v.value
from fitmatch.measurement_sets ms cross join (values ('waist_flat_width','flat_width',35),
 ('hip_flat_width','flat_width',46),('thigh_flat_width','flat_width',29),('hem_flat_width','flat_width',21),
 ('rise','linear_length',29),('pants_length','linear_length',99)) v(key,method,value)
where ms.id in ('66000000-0000-0000-0000-000000000001','66000000-0000-0000-0000-000000000002');
insert into fitmatch.verified_bindings(id,measurement_set_id,evidence) values
 ('77000000-0000-0000-0000-000000000001','66000000-0000-0000-0000-000000000001','fixture evidence'),
 ('77000000-0000-0000-0000-000000000002','66000000-0000-0000-0000-000000000002','fixture evidence'),
 ('77000000-0000-0000-0000-000000000003','66000000-0000-0000-0000-000000000003','fixture evidence');
set local fitmatch_test.size = '44300000-0000-0000-0000-000000000001';
set local fitmatch_test.other = '44300000-0000-0000-0000-000000000002';
set local fitmatch_test.v1 = '77000000-0000-0000-0000-000000000001';
set local fitmatch_test.v2 = '77000000-0000-0000-0000-000000000002';
set local fitmatch_test.v3 = '77000000-0000-0000-0000-000000000003';

set local role authenticated;
select throws_ok($$select fitmatch.publish_size(current_setting('fitmatch_test.size')::uuid,current_setting('fitmatch_test.v1')::uuid,null,'fixture',true)$$,'42501',null,'authenticated cannot publish');
reset role;
set local role anon;
select throws_ok($$select fitmatch.publish_size(current_setting('fitmatch_test.size')::uuid,current_setting('fitmatch_test.v1')::uuid,null,'fixture',true)$$,'42501',null,'anon cannot publish');
reset role;
set local role service_role;
select throws_ok($$update fitmatch.measurement_sets set first_published_at=now()$$,'42501',null,'server cannot forge seal');
select throws_ok($$update fitmatch.product_sizes set size_label='99'$$,'42501',null,'server cannot rewrite size identity');
select throws_ok($$update fitmatch.product_variants set variant_key='changed'$$,'42501',null,'server cannot rewrite variant identity');
select throws_ok($$insert into fitmatch.size_publication_events(size_id,binding_id,reason) values(current_setting('fitmatch_test.size')::uuid,current_setting('fitmatch_test.v1')::uuid,'forged')$$,'42501',null,'server cannot forge audit event');
select throws_ok($$insert into fitmatch.size_publications values(current_setting('fitmatch_test.size')::uuid,current_setting('fitmatch_test.v1')::uuid,'66000000-0000-0000-0000-000000000001',now())$$,'42501',null,'server cannot bypass publication procedure');
select throws_ok($$select fitmatch.publish_size(current_setting('fitmatch_test.size')::uuid,current_setting('fitmatch_test.v1')::uuid,null,'fixture',false)$$,'22023',null,'confirmation required');
select throws_ok($$select fitmatch.publish_size(current_setting('fitmatch_test.size')::uuid,current_setting('fitmatch_test.v1')::uuid,null,'fixture',true)$$,'42501',null,'draft product cannot be published implicitly');
update fitmatch.products set publication_state='published' where id='44100000-0000-0000-0000-000000000001';
select throws_ok($$select fitmatch.publish_size(current_setting('fitmatch_test.other')::uuid,current_setting('fitmatch_test.v1')::uuid,null,'fixture',true)$$,'22023',null,'binding must match requested size');
select throws_ok($$select fitmatch.publish_size(current_setting('fitmatch_test.other')::uuid,current_setting('fitmatch_test.v3')::uuid,null,'fixture',true)$$,'22023',null,'missing six measurements blocks publication');
update fitmatch.measurement_sets set product_url='https://example.invalid/denim?token=private' where id='66000000-0000-0000-0000-000000000001';
select throws_ok($$select fitmatch.publish_size(current_setting('fitmatch_test.size')::uuid,current_setting('fitmatch_test.v1')::uuid,null,'fixture',true)$$,'22023','invalid public product URL','URL with private queries rejected');
update fitmatch.measurement_sets set product_url='https://www.morvern.co.kr/shop_view/?idx=98765432&idx=2' where id='66000000-0000-0000-0000-000000000001';
select throws_ok($$select fitmatch.publish_size(current_setting('fitmatch_test.size')::uuid,current_setting('fitmatch_test.v1')::uuid,null,'fixture',true)$$,'22023','invalid public product URL','duplicate Morvern ID rejected at publication');
update fitmatch.measurement_sets set product_url='https://www.morvern.co.kr/shop_view/' where id='66000000-0000-0000-0000-000000000001';
select throws_ok($$select fitmatch.publish_size(current_setting('fitmatch_test.size')::uuid,current_setting('fitmatch_test.v1')::uuid,null,'fixture',true)$$,'22023','invalid public product URL','missing Morvern ID rejected at publication');
update fitmatch.measurement_sets set product_url='https://www.morvern.co.kr/shop_view/?idx=98765432' where id='66000000-0000-0000-0000-000000000001';
update fitmatch.sources set display_permission='denied' where id='55000000-0000-0000-0000-000000000001';
select throws_ok($$select fitmatch.publish_size(current_setting('fitmatch_test.size')::uuid,current_setting('fitmatch_test.v1')::uuid,null,'fixture',true)$$,'42501',null,'display permission required');
update fitmatch.sources set display_permission='allowed' where id='55000000-0000-0000-0000-000000000001';
select is(fitmatch.publish_size(current_setting('fitmatch_test.size')::uuid,current_setting('fitmatch_test.v1')::uuid,null,'fixture',true),'published','complete verified size published');
select is((select count(*)::int from fitmatch.recommendation_rows),6,'all six measurements visible');
select is((select distinct product_url from fitmatch.recommendation_rows),'https://www.morvern.co.kr/shop_view/?idx=98765432','Morvern product number preserved');
select throws_ok($$select * from fitmatch.read_recommendation_rows(null)$$,'42501',null,'service role not granted reader RPC');
reset role;
set local role authenticated;
select throws_ok($$select * from fitmatch.read_recommendation_rows(null)$$,'42501',null,'authenticated cannot call reader');
reset role;
-- Test-only permission to call pgTAP assertions under the restricted role.
-- This transaction rolls back; the production migration grants no extension access.
grant usage on schema extensions to fitmatch_recommendation_reader;
set local role fitmatch_recommendation_reader;
select is((select count(*)::int from fitmatch.read_recommendation_rows(null)),6,'reader sees approved six measurements');
select is((select count(*)::int from fitmatch.read_recommendation_rows('44200000-0000-0000-0000-000000000001')),6,'reader selects known variant');
select is((select count(*)::int from fitmatch.read_recommendation_rows('44200000-0000-0000-0000-000000000002')),0,'unknown variant returns no candidate');
select throws_ok($$select * from fitmatch.wardrobe_items$$,'42501',null,'reader cannot access private wardrobe');
select throws_ok($$select * from fitmatch.sources$$,'42501',null,'reader cannot access source approval evidence');
select throws_ok($$select * from fitmatch.recommendation_rows$$,'42501',null,'reader cannot bypass bounded function');
select throws_ok($$select fitmatch.publish_size(current_setting('fitmatch_test.size')::uuid,null,current_setting('fitmatch_test.v1')::uuid,'forged',true)$$,'42501',null,'reader cannot withdraw size');
reset role;
set local role service_role;

select is(fitmatch.publish_size(current_setting('fitmatch_test.size')::uuid,current_setting('fitmatch_test.v1')::uuid,null,'retry',true),'unchanged','retry is idempotent');
select is((select count(*)::int from fitmatch.size_publication_events),1,'retry adds no audit event');
select is(fitmatch.publish_size(current_setting('fitmatch_test.size')::uuid,current_setting('fitmatch_test.v2')::uuid,null,'stale request',true),'conflict','stale expected binding cannot replace current');
select throws_ok($$update fitmatch.measurement_values set raw_value=36 where measurement_set_id='66000000-0000-0000-0000-000000000001'$$,'55000',null,'published values immutable');
select throws_ok($$update fitmatch.verified_bindings set evidence='changed' where id=current_setting('fitmatch_test.v1')::uuid$$,'55000',null,'published evidence immutable');
select throws_ok($$update fitmatch.measurement_sets set table_version='changed' where id='66000000-0000-0000-0000-000000000001'$$,'55000',null,'published version metadata immutable');
update fitmatch.sources set reuse_permission='denied' where id='55000000-0000-0000-0000-000000000001';
select is((select count(*)::int from fitmatch.recommendation_rows),0,'revoked authority removes rows');
update fitmatch.sources set reuse_permission='allowed' where id='55000000-0000-0000-0000-000000000001';
update fitmatch.measurement_sets set verification_status='rejected' where id='66000000-0000-0000-0000-000000000001';
select is((select count(*)::int from fitmatch.recommendation_rows),0,'measurement verification can still be revoked');
update fitmatch.measurement_sets set verification_status='verified' where id='66000000-0000-0000-0000-000000000001';
select is(fitmatch.publish_size(current_setting('fitmatch_test.size')::uuid,current_setting('fitmatch_test.v2')::uuid,current_setting('fitmatch_test.v1')::uuid,'revision',true),'published','explicit current binding replaces previous');
select is((select distinct table_version from fitmatch.recommendation_rows),'v2','only newly published version eligible');
select throws_ok($$delete from fitmatch.measurement_values where measurement_set_id='66000000-0000-0000-0000-000000000001'$$,'55000',null,'superseded values remain immutable');
select is(fitmatch.publish_size(current_setting('fitmatch_test.size')::uuid,null,current_setting('fitmatch_test.v1')::uuid,'stale withdraw',true),'conflict','stale withdrawal cannot hide current revision');
select is(fitmatch.publish_size(current_setting('fitmatch_test.size')::uuid,null,current_setting('fitmatch_test.v2')::uuid,'withdraw',true),'withdrawn','explicit withdrawal removes current binding');
select is((select count(*)::int from fitmatch.recommendation_rows),0,'withdrawn size no longer eligible');
select throws_ok($$select fitmatch.publish_size(current_setting('fitmatch_test.size')::uuid,current_setting('fitmatch_test.v1')::uuid,null,'old revision',true)$$,'55000',null,'cannot republish sealed old revision');
reset role;
select * from finish();
rollback;
