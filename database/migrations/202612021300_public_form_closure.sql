begin;

-- Keep closed form content private. Return only the reason for a known public link.
create or replace function public.get_public_form_closure(p_form_id uuid)
returns text language sql stable security definer set search_path = '' as $$
  select case
    when f.is_public and f.deadline_at <= now() then 'deadline'
    when f.responses_count >= least(coalesce(f.max_responses, 100000), 100000) then 'limit'
  end
  from public.forms f
  where f.id = p_form_id
    and f.form_type <> 'template'
    and (auth.uid() is null or public.request_is_enabled());
$$;
revoke all on function public.get_public_form_closure(uuid) from public;
grant execute on function public.get_public_form_closure(uuid) to anon, authenticated, service_role;
notify pgrst, 'reload schema';

commit;
