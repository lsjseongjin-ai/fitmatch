-- Disposable local test database only.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = pg_catalog, public, extensions;
select plan(15);
insert into auth.users (id,email) values
 ('11000000-0000-0000-0000-000000000001','import-a@example.invalid'),
 ('11000000-0000-0000-0000-000000000002','import-b@example.invalid');

set local role authenticated;
set local request.jwt.claim.sub = '11000000-0000-0000-0000-000000000001';

select throws_ok($$select * from fitmatch.import_wardrobe_metadata('[]',false)$$,
 '22023', null, 'confirmation required');
select is((select result from fitmatch.import_wardrobe_metadata(
 '[{"legacy_key":"my-fit-v1","legacy_id":"old-1","input_kind":"name","input_text":"My jeans","purchased_size_label":"27"}]',true)),
 'inserted', 'authenticated import creates own unresolved wardrobe item');
select is((select count(*)::int from fitmatch.wardrobe_items),1,'one visible imported item');
select is((select result from fitmatch.import_wardrobe_metadata(
 '[{"legacy_key":"my-fit-v1","legacy_id":"old-1","input_kind":"name","input_text":"My jeans","purchased_size_label":"27"}]',true)),
 'unchanged', 'same legacy item is idempotent');
select is((select result from fitmatch.import_wardrobe_metadata(
 '[{"legacy_key":"my-fit-v1","legacy_id":"old-1","input_kind":"name","input_text":"Different jeans","purchased_size_label":"28"}]',true)),
 'conflict', 'same key with changed metadata does not overwrite');
select is((select input_text from fitmatch.wardrobe_items),'My jeans','original garment preserved');
select throws_ok($$select * from fitmatch.import_wardrobe_metadata(
 '[{"legacy_key":"my-fit-v1","legacy_id":"forged","input_kind":"name","input_text":"Jeans","purchased_size_label":"27","owner_id":"11000000-0000-0000-0000-000000000002"}]',true)$$,
 '22023',null,'caller cannot inject owner or verification fields');
select throws_ok($$select * from fitmatch.import_wardrobe_metadata(
 '[{"legacy_key":"my-fit-v1","legacy_id":"token","input_kind":"url","input_text":"https://example.invalid/item?token=secret","purchased_size_label":"M"}]',true)$$,
 '22023',null,'URL query parameters rejected by DB function');
select throws_ok($$select * from fitmatch.import_wardrobe_metadata(
 '[{"legacy_key":"my-fit-v1","legacy_id":"rollback","input_kind":"name","input_text":"Other","purchased_size_label":"M"},{"legacy_key":"my-fit-v1","legacy_id":"bad","input_kind":"name","input_text":"","purchased_size_label":"M"}]',true)$$,
 '22023',null,'invalid batch rolls back previously processed rows');
select is((select count(*)::int from fitmatch.wardrobe_items),1,'invalid batch leaves no partial insert');
select throws_ok($$select * from fitmatch.wardrobe_import_receipts$$,
 '42501',null,'receipts cannot be read directly by authenticated client');
delete from fitmatch.wardrobe_items where input_text='My jeans';
select is((select result from fitmatch.import_wardrobe_metadata(
 '[{"legacy_key":"my-fit-v1","legacy_id":"old-1","input_kind":"name","input_text":"My jeans","purchased_size_label":"27"}]',true)),
 'deleted','retry cannot resurrect deleted wardrobe item');
select is((select count(*)::int from fitmatch.wardrobe_items),0,'deleted item remains absent');
set local request.jwt.claim.sub = '11000000-0000-0000-0000-000000000002';
select is((select result from fitmatch.import_wardrobe_metadata(
 '[{"legacy_key":"my-fit-v1","legacy_id":"old-1","input_kind":"name","input_text":"B pants","purchased_size_label":"30"}]',true)),
 'inserted','same local identifier is independent across users');
reset role;
set local role anon;
select throws_ok($$select * from fitmatch.import_wardrobe_metadata(
 '[{"legacy_key":"my-fit-v1","legacy_id":"old-1","input_kind":"name","input_text":"Anonymous pants","purchased_size_label":"30"}]',true)$$,
 '42501',null,'anonymous cannot use import function');
reset role;
select * from finish();
rollback;
