-- Narrow RPC bridge for the local account pilot. Private schema stays hidden.
begin;
create function public.fitmatch_import_wardrobe(p_items jsonb, p_confirmed boolean)
returns table(legacy_key text, legacy_id text, result text, wardrobe_item_id uuid)
language sql security invoker set search_path = '' as $$
  select * from fitmatch.import_wardrobe_metadata(p_items,p_confirmed);
$$;
create function public.fitmatch_list_wardrobe(p_offset integer default 0)
returns table(id uuid, input_kind text, input_text text, purchased_size_label text, created_at timestamptz)
language plpgsql security invoker set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'authentication required' using errcode='42501'; end if;
  if p_offset is null or p_offset < 0 or p_offset > 100000 then raise exception 'invalid offset' using errcode='22023'; end if;
  return query select w.id,w.input_kind,w.input_text,w.purchased_size_label,w.created_at
    from fitmatch.wardrobe_items w where w.owner_id=auth.uid()
    order by w.created_at desc,w.id desc limit 101 offset p_offset;
end;
$$;
create function public.fitmatch_delete_wardrobe(p_id uuid)
returns boolean language plpgsql security invoker set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'authentication required' using errcode='42501'; end if;
  delete from fitmatch.wardrobe_items w where w.owner_id=auth.uid() and w.id=p_id;
  return found;
end;
$$;
revoke all on function public.fitmatch_import_wardrobe(jsonb,boolean), public.fitmatch_list_wardrobe(integer), public.fitmatch_delete_wardrobe(uuid) from public, anon, authenticated, service_role;
grant execute on function public.fitmatch_import_wardrobe(jsonb,boolean), public.fitmatch_list_wardrobe(integer), public.fitmatch_delete_wardrobe(uuid) to authenticated;
commit;
