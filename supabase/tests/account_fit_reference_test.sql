begin;
create extension if not exists pgtap with schema extensions;
set local search_path=pg_catalog,public,extensions;
select plan(15);
insert into auth.users(id,email) values
 ('15000000-0000-0000-0000-000000000001','personal-a@example.invalid'),
 ('15000000-0000-0000-0000-000000000002','personal-b@example.invalid');
insert into fitmatch.wardrobe_items(id,owner_id,input_kind,input_text,purchased_size_label) values
 ('16000000-0000-0000-0000-000000000001','15000000-0000-0000-0000-000000000001','name','A jeans','28'),
 ('16000000-0000-0000-0000-000000000002','15000000-0000-0000-0000-000000000001','name','A chinos','30'),
 ('16000000-0000-0000-0000-000000000003','15000000-0000-0000-0000-000000000002','name','B jeans','27');
set local role authenticated;
set local request.jwt.claim.sub='15000000-0000-0000-0000-000000000001';
select throws_ok($$select public.fitmatch_save_personal_reference('16000000-0000-0000-0000-000000000001','{"waist":35,"hip":47,"thigh":29}',false)$$,'22023',null,'explicit consent');
select throws_ok($$select public.fitmatch_save_personal_reference('16000000-0000-0000-0000-000000000001','{"waist":35,"hip":47}',true)$$,'22023',null,'minimum three');
select throws_ok($$select public.fitmatch_save_personal_reference('16000000-0000-0000-0000-000000000001','{"waist":35,"hip":47,"thigh":29,"body":12}',true)$$,'22023',null,'unknown field');
select throws_ok($$select public.fitmatch_save_personal_reference('16000000-0000-0000-0000-000000000001','{"waist":35,"hip":"47","thigh":29}',true)$$,'22023',null,'numeric only');
select is(public.fitmatch_save_personal_reference('16000000-0000-0000-0000-000000000003','{"waist":35,"hip":47,"thigh":29}',true),false,'cannot save another owner reference');
select is(public.fitmatch_save_personal_reference('16000000-0000-0000-0000-000000000001','{"waist":35,"hip":47,"thigh":29}',true),true,'own reference saved');
select is((select measurements_cm from public.fitmatch_get_personal_reference(null)),'{"waist":35,"hip":47,"thigh":29}'::jsonb,'active reference restores exact values');
select is(public.fitmatch_save_personal_reference('16000000-0000-0000-0000-000000000002','{"waist":37,"hip":49,"thigh":31}',true),true,'second reference saved');
select is((select wardrobe_item_id from public.fitmatch_get_personal_reference(null)),'16000000-0000-0000-0000-000000000002'::uuid,'second is sole active');
select is(public.fitmatch_activate_personal_reference('16000000-0000-0000-0000-000000000001'),true,'reactivate saved');
select throws_ok($$select * from fitmatch.account_fit_references$$,'42501',null,'private table unreadable');
set local request.jwt.claim.sub='15000000-0000-0000-0000-000000000002';
select is((select count(*)::int from public.fitmatch_get_personal_reference('16000000-0000-0000-0000-000000000001')),0,'other owner cannot read');
select is(public.fitmatch_remove_personal_reference('16000000-0000-0000-0000-000000000001'),false,'other owner cannot remove');
set local request.jwt.claim.sub='15000000-0000-0000-0000-000000000001';
do $$ begin perform public.fitmatch_delete_wardrobe('16000000-0000-0000-0000-000000000001'); end $$;
select is((select count(*)::int from public.fitmatch_get_personal_reference(null)),0,'delete active wardrobe clears active reference');
reset role;
set local role anon;
select throws_ok($$select * from public.fitmatch_get_personal_reference(null)$$,'42501',null,'anonymous cannot read');
reset role;
select * from finish();
rollback;
