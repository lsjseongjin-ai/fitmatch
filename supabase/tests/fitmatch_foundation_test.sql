-- Run only against a disposable Supabase local test database.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = pg_catalog, public, extensions;
select plan(32);

insert into auth.users (id, email) values
 ('10000000-0000-0000-0000-000000000001', 'fixture-a@example.invalid'),
 ('10000000-0000-0000-0000-000000000002', 'fixture-b@example.invalid');
insert into fitmatch.seller_organizations(id, name) values
 ('20000000-0000-0000-0000-000000000001', 'Fixture A'),
 ('20000000-0000-0000-0000-000000000002', 'Fixture B');
insert into fitmatch.seller_memberships values
 ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'owner'),
 ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000002', 'editor');
insert into fitmatch.seller_drafts(organization_id, title) values
 ('20000000-0000-0000-0000-000000000001', 'A draft'),
 ('20000000-0000-0000-0000-000000000002', 'B draft');
insert into fitmatch.wardrobe_items(id,owner_id,input_kind,input_text,purchased_size_label) values
 ('30000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','name','A jeans','27'),
 ('30000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000002','name','B jeans','28');

insert into fitmatch.brands(id,name) values ('40000000-0000-0000-0000-000000000001','Fixture brand');
insert into fitmatch.products(id,brand_id,category,model_name) values
 ('41000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001','pants','Fixture jeans');
insert into fitmatch.product_variants(id,product_id,category,variant_key) values
 ('42000000-0000-0000-0000-000000000001','41000000-0000-0000-0000-000000000001','pants','blue-2026');
insert into fitmatch.product_sizes(id,variant_id,category,size_key,size_label) values
 ('43000000-0000-0000-0000-000000000001','42000000-0000-0000-0000-000000000001','pants','27','27');
insert into fitmatch.sources(id,provider,kind) values
 ('50000000-0000-0000-0000-000000000001','Fixture source','external_lookup');
insert into fitmatch.measurement_sets(id,size_id,category,source_id,candidate_id,product_url,table_version,protocol_version,original_unit,retrieved_at) values
 ('60000000-0000-0000-0000-000000000001','43000000-0000-0000-0000-000000000001','pants','50000000-0000-0000-0000-000000000001','fixture-denim','https://example.invalid/denim','v1','garment-v1','inch',now());
insert into fitmatch.measurement_values(measurement_set_id,category,protocol_version,measurement_key,method,raw_label,raw_unit,raw_value) values
 ('60000000-0000-0000-0000-000000000001','pants','garment-v1','waist_flat_width','flat_width','Waist','inch',14);
-- Synthetic binding is for relationship tests only, not real verification.
insert into fitmatch.verified_bindings(id,measurement_set_id,evidence) values
 ('70000000-0000-0000-0000-000000000001','60000000-0000-0000-0000-000000000001','test fixture only');

select is((select normalized_cm from fitmatch.measurement_values), 35.56::numeric, 'inch conversion retains precise cm');
select throws_ok($$insert into fitmatch.product_sizes(variant_id,category,size_key,size_label) values
 ('42000000-0000-0000-0000-000000000001','jacket','M','M')$$, '23503', null, 'size category must match variant');
select throws_ok($$insert into fitmatch.product_sizes(variant_id,category,size_key,size_label) values
 ('42000000-0000-0000-0000-000000000001','pants','27','27')$$, '23505', null, 'size key unique within variant');
select throws_ok($$insert into fitmatch.measurement_values(measurement_set_id,category,protocol_version,measurement_key,method,raw_label,raw_unit,raw_value) values
 ('60000000-0000-0000-0000-000000000001','pants','garment-v1','hip_flat_width','circumference','Hip','inch',18)$$, '23503', null, 'measurement method must match definition');
select throws_ok($$insert into fitmatch.measurement_values(measurement_set_id,category,protocol_version,measurement_key,method,raw_label,raw_unit,raw_value) values
 ('60000000-0000-0000-0000-000000000001','pants','garment-v1','hip_flat_width','flat_width','Hip','cm',45)$$, '23503', null, 'measurement unit must match table');
select throws_ok($$update fitmatch.sources set store_permission='allowed'$$, '23514', null, 'permission requires evidence and check time');
select throws_ok($$insert into fitmatch.measurement_sets(size_id,category,source_id,candidate_id,product_url,table_version,protocol_version,original_unit,retrieved_at) values
 ('43000000-0000-0000-0000-000000000001','pants','50000000-0000-0000-0000-000000000001','fixture-denim','https://example.invalid/denim','v1','garment-v1','inch',now())$$, '23505', null, 'duplicate source/candidate/size/version denied');
select throws_ok($$insert into fitmatch.private_references(owner_id,wardrobe_item_id,binding_id,measurement_fingerprint,retrieved_at) values
 ('10000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000002','70000000-0000-0000-0000-000000000001',repeat('a',64),now())$$, '23503', null, 'cross-owner reference cannot link garment');
insert into fitmatch.private_references(owner_id,wardrobe_item_id,binding_id,measurement_fingerprint,retrieved_at) values
 ('10000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001','70000000-0000-0000-0000-000000000001',repeat('a',64),now());
select throws_ok($$insert into fitmatch.private_references(owner_id,wardrobe_item_id,binding_id,measurement_fingerprint,retrieved_at) values
 ('10000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001','70000000-0000-0000-0000-000000000001',repeat('b',64),now())$$, '23505', null, 'owner binding cannot duplicate on retry');

-- Recommendation view must use explicitly selected version and current rights.
insert into fitmatch.size_publications(size_id,binding_id,measurement_set_id) values
 ('43000000-0000-0000-0000-000000000001','70000000-0000-0000-0000-000000000001','60000000-0000-0000-0000-000000000001');
select is((select count(*)::int from fitmatch.recommendation_rows), 0, 'draft and unverified rows are not recommendation candidates');
update fitmatch.products set publication_state='published' where id='41000000-0000-0000-0000-000000000001';
update fitmatch.measurement_sets set verification_status='verified' where id='60000000-0000-0000-0000-000000000001';
update fitmatch.sources set verification_status='verified', store_permission='allowed',reuse_permission='allowed',
 display_permission='allowed',permission_evidence='test fixture only',checked_at=now() where id='50000000-0000-0000-0000-000000000001';
insert into fitmatch.measurement_values(measurement_set_id,category,protocol_version,measurement_key,method,raw_label,raw_unit,raw_value)
select '60000000-0000-0000-0000-000000000001','pants','garment-v1',key,method,key,'inch',value
from (values ('hip_flat_width','flat_width',18),('thigh_flat_width','flat_width',11),
 ('hem_flat_width','flat_width',8),('rise','linear_length',11),('pants_length','linear_length',39)) as data(key,method,value);
do $$begin perform fitmatch.publish_size('43000000-0000-0000-0000-000000000001','70000000-0000-0000-0000-000000000001',
 '70000000-0000-0000-0000-000000000001','reapprove fixture selection',true); end$$;
select is((select distinct table_version from fitmatch.recommendation_rows), 'v1', 'explicit approved version is visible in backend projection');
update fitmatch.sources set reuse_permission='denied' where id='50000000-0000-0000-0000-000000000001';
select is((select count(*)::int from fitmatch.recommendation_rows), 0, 'revocation excludes previously published values');
update fitmatch.sources set reuse_permission='allowed' where id='50000000-0000-0000-0000-000000000001';
update fitmatch.products set publication_state='archived' where id='41000000-0000-0000-0000-000000000001';
select is((select count(*)::int from fitmatch.recommendation_rows), 0, 'archive removes published values');
update fitmatch.products set publication_state='published' where id='41000000-0000-0000-0000-000000000001';
insert into fitmatch.product_sizes(id,variant_id,category,size_key,size_label) values
 ('43000000-0000-0000-0000-000000000002','42000000-0000-0000-0000-000000000001','pants','28','28');
insert into fitmatch.measurement_sets(id,size_id,category,source_id,candidate_id,product_url,table_version,protocol_version,original_unit,retrieved_at,verification_status) values
 ('60000000-0000-0000-0000-000000000002','43000000-0000-0000-0000-000000000001','pants','50000000-0000-0000-0000-000000000001','fixture-denim','https://example.invalid/denim','v2','garment-v1','inch',now(),'verified');
insert into fitmatch.measurement_values(measurement_set_id,category,protocol_version,measurement_key,method,raw_label,raw_unit,raw_value) values
 ('60000000-0000-0000-0000-000000000002','pants','garment-v1','waist_flat_width','flat_width','Waist','inch',14.5);
insert into fitmatch.verified_bindings(id,measurement_set_id,evidence) values
 ('70000000-0000-0000-0000-000000000002','60000000-0000-0000-0000-000000000002','test fixture only');
insert into fitmatch.measurement_values(measurement_set_id,category,protocol_version,measurement_key,method,raw_label,raw_unit,raw_value)
select '60000000-0000-0000-0000-000000000002','pants','garment-v1',key,method,key,'inch',value
from (values ('hip_flat_width','flat_width',18),('thigh_flat_width','flat_width',11),
 ('hem_flat_width','flat_width',8),('rise','linear_length',11),('pants_length','linear_length',39)) as data(key,method,value);
select is((select distinct table_version from fitmatch.recommendation_rows), 'v1', 'new verified table is not automatically published');
select throws_ok($$update fitmatch.size_publications set size_id='43000000-0000-0000-0000-000000000002'$$,
 '23503', null, 'publication cannot link a different size');
do $$begin perform fitmatch.publish_size('43000000-0000-0000-0000-000000000001','70000000-0000-0000-0000-000000000002',
 '70000000-0000-0000-0000-000000000001','publish fixture revision',true); end$$;
select is((select distinct table_version from fitmatch.recommendation_rows), 'v2', 'trusted explicit switch selects only new version');

set local role authenticated;
set local request.jwt.claim.sub = '10000000-0000-0000-0000-000000000001';
select is((select count(*)::int from fitmatch.wardrobe_items), 1, 'A can read only own item');
select is((select count(*)::int from fitmatch.seller_memberships), 1, 'A only sees own membership');
select is((select count(*)::int from fitmatch.seller_organizations), 1, 'A only sees member organization');
select is((select title from fitmatch.seller_drafts), 'A draft', 'A only sees own organization draft');
select lives_ok($$insert into fitmatch.wardrobe_items(input_kind,input_text,purchased_size_label) values ('name','Unknown model','M')$$,
 'A can save unidentified garment');
select is((select count(*)::int from fitmatch.wardrobe_items), 2, 'new item belongs to A');
select throws_ok($$insert into fitmatch.wardrobe_items(owner_id,input_kind,input_text,purchased_size_label) values
 ('10000000-0000-0000-0000-000000000002','name','Forged','M')$$, '42501', null, 'A cannot assign owner');
select throws_ok($$update fitmatch.wardrobe_items set purchased_size_label='31'$$, '42501', null, 'user cannot invalidate verified size by direct edit');
with deleted as (delete from fitmatch.wardrobe_items where id='30000000-0000-0000-0000-000000000002' returning id)
select is((select count(*)::int from deleted), 0, 'A cannot delete B item');
select throws_ok($$select * from fitmatch.recommendation_rows$$, '42501', null, 'authenticated client cannot bypass backend projection');
select throws_ok($$select * from fitmatch.private_references$$, '42501', null, 'private reference requires trusted revalidation');
select throws_ok($$update fitmatch.sources set verification_status='verified'$$, '42501', null, 'users cannot promote sources');
select throws_ok($$insert into fitmatch.seller_memberships values ('20000000-0000-0000-0000-000000000002',
 '10000000-0000-0000-0000-000000000001','owner')$$, '42501', null, 'no self-assigned seller membership');
set local request.jwt.claim.sub = '10000000-0000-0000-0000-000000000002';
select is((select input_text from fitmatch.wardrobe_items), 'B jeans', 'B only sees own original item');
select is((select title from fitmatch.seller_drafts), 'B draft', 'B cannot read A draft');
reset role;
set local role anon;
select throws_ok($$select * from fitmatch.wardrobe_items$$, '42501', null, 'anonymous cannot read wardrobe');
reset role;
select * from finish();
rollback;
