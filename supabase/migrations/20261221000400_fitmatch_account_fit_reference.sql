-- Personal user-confirmed pants measurements; never a public catalog binding.
begin;
create function fitmatch.valid_personal_pants_cm(p_cm jsonb)
returns boolean language plpgsql immutable set search_path='' as $$
declare v_key text; v_value jsonb; v_count integer:=0;
begin
  if pg_catalog.jsonb_typeof(p_cm) is distinct from 'object' then return false; end if;
  for v_key,v_value in select key,value from pg_catalog.jsonb_each(p_cm) loop
    v_count:=v_count+1;
    if v_key not in ('waist','hip','thigh','rise','hem','length') or pg_catalog.jsonb_typeof(v_value) is distinct from 'number' then return false; end if;
    if (v_value::text)::numeric <= 0 or (v_value::text)::numeric > 300 then return false; end if;
  end loop;
  return v_count between 3 and 6;
end;
$$;
revoke all on function fitmatch.valid_personal_pants_cm(jsonb) from public,anon,authenticated;

create table fitmatch.account_fit_references (
  owner_id uuid not null,
  wardrobe_item_id uuid not null,
  measurements_cm jsonb not null check (fitmatch.valid_personal_pants_cm(measurements_cm)),
  is_active boolean not null default false,
  confirmed_at timestamptz not null default now(),
  primary key(owner_id,wardrobe_item_id),
  foreign key(owner_id,wardrobe_item_id) references fitmatch.wardrobe_items(owner_id,id) on delete cascade
);
create unique index account_fit_one_active on fitmatch.account_fit_references(owner_id) where is_active;
alter table fitmatch.account_fit_references enable row level security;
revoke all on fitmatch.account_fit_references from public,anon,authenticated,service_role;

-- Narrow definer functions derive owner exclusively from verified JWT.
create function public.fitmatch_save_personal_reference(p_id uuid,p_measurements_cm jsonb,p_confirmed boolean)
returns boolean language plpgsql security definer set search_path='' as $$
declare v_owner uuid:=auth.uid();
begin
  if v_owner is null then raise exception 'authentication required' using errcode='42501'; end if;
  if p_confirmed is distinct from true or not fitmatch.valid_personal_pants_cm(p_measurements_cm) then raise exception 'invalid reference' using errcode='22023'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_owner::text,0));
  perform 1 from fitmatch.wardrobe_items w where w.owner_id=v_owner and w.id=p_id for update;
  if not found then return false; end if;
  update fitmatch.account_fit_references r set is_active=false where r.owner_id=v_owner and r.is_active;
  insert into fitmatch.account_fit_references(owner_id,wardrobe_item_id,measurements_cm,is_active)
    values(v_owner,p_id,p_measurements_cm,true)
    on conflict(owner_id,wardrobe_item_id) do update set measurements_cm=excluded.measurements_cm,is_active=true,confirmed_at=pg_catalog.now();
  return true;
end;
$$;
create function public.fitmatch_activate_personal_reference(p_id uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare v_owner uuid:=auth.uid();
begin
  if v_owner is null then raise exception 'authentication required' using errcode='42501'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_owner::text,0));
  perform 1 from fitmatch.wardrobe_items w where w.owner_id=v_owner and w.id=p_id for update;
  if not found then return false; end if;
  perform 1 from fitmatch.account_fit_references r where r.owner_id=v_owner and r.wardrobe_item_id=p_id;
  if not found then return false; end if;
  update fitmatch.account_fit_references r set is_active=false where r.owner_id=v_owner and r.is_active;
  update fitmatch.account_fit_references r set is_active=true where r.owner_id=v_owner and r.wardrobe_item_id=p_id;
  return true;
end;
$$;
create function public.fitmatch_get_personal_reference(p_id uuid default null)
returns table(wardrobe_item_id uuid,input_text text,purchased_size_label text,measurements_cm jsonb,is_active boolean)
language plpgsql security definer set search_path='' as $$
declare v_owner uuid:=auth.uid();
begin
  if v_owner is null then raise exception 'authentication required' using errcode='42501'; end if;
  return query select r.wardrobe_item_id,w.input_text,w.purchased_size_label,r.measurements_cm,r.is_active
    from fitmatch.account_fit_references r join fitmatch.wardrobe_items w on w.owner_id=r.owner_id and w.id=r.wardrobe_item_id
    where r.owner_id=v_owner and ((p_id is null and r.is_active) or r.wardrobe_item_id=p_id);
end;
$$;
create function public.fitmatch_remove_personal_reference(p_id uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare v_owner uuid:=auth.uid();
begin
  if v_owner is null then raise exception 'authentication required' using errcode='42501'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_owner::text,0));
  delete from fitmatch.account_fit_references r where r.owner_id=v_owner and r.wardrobe_item_id=p_id;
  return found;
end;
$$;
revoke all on function public.fitmatch_save_personal_reference(uuid,jsonb,boolean), public.fitmatch_activate_personal_reference(uuid), public.fitmatch_get_personal_reference(uuid), public.fitmatch_remove_personal_reference(uuid) from public,anon,authenticated,service_role;
grant execute on function public.fitmatch_save_personal_reference(uuid,jsonb,boolean), public.fitmatch_activate_personal_reference(uuid), public.fitmatch_get_personal_reference(uuid), public.fitmatch_remove_personal_reference(uuid) to authenticated;
commit;
