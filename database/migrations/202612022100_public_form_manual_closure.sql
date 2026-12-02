begin;

-- A known UUID can return a status without exposing the form or its schema.
create or replace function public.get_public_form_closure(p_form_id uuid)
returns text language sql stable security definer set search_path = '' as $$
  select case
    when f.is_public and f.deadline_at <= now() then 'deadline'
    when f.responses_count >= least(coalesce(f.max_responses, 100000), 100000) then 'limit'
    when not f.is_public then 'closed'
  end
  from public.forms f
  where f.id = p_form_id
    and f.form_type <> 'template'
    and (auth.uid() is null or public.request_is_enabled());
$$;
notify pgrst, 'reload schema';

commit;
