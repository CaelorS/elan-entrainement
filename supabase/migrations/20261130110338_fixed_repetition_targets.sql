-- Legacy columns remain equal for installed/offline clients. Only programming
-- payloads are normalized: performed workouts and their measurements stay intact.
create or replace function public.elan_fixed_repetitions(value jsonb) returns jsonb
language plpgsql immutable security invoker set search_path='' as $$
declare result jsonb; target numeric;
begin
 if jsonb_typeof(value)='array' then
  select coalesce(jsonb_agg(public.elan_fixed_repetitions(v) order by n),'[]'::jsonb)
    into result from jsonb_array_elements(value) with ordinality as a(v,n);
  return result;
 elsif jsonb_typeof(value)='object' then
  select coalesce(jsonb_object_agg(k,public.elan_fixed_repetitions(v)),'{}'::jsonb)
    into result from jsonb_each(value) as o(k,v);
  if jsonb_typeof(value->'reps_min')='number' and jsonb_typeof(value->'reps_max')='number' then
   target:=greatest((value->>'reps_min')::numeric,(value->>'reps_max')::numeric);
   result:=result||jsonb_build_object('reps_min',target,'reps_max',target);
   if value->'reps_min' is distinct from value->'reps_max' then
    result:=result||jsonb_build_object('format','');
   end if;
  end if;
  return result;
 end if;
 return value;
end;
$$;
revoke all on function public.elan_fixed_repetitions(jsonb) from public,anon;
grant execute on function public.elan_fixed_repetitions(jsonb) to authenticated,service_role;

create or replace function public.elan_normalize_repetition_targets() returns trigger
language plpgsql security invoker set search_path='' as $$
begin new.payload:=public.elan_fixed_repetitions(new.payload);return new;end;
$$;
revoke all on function public.elan_normalize_repetition_targets() from public,anon,authenticated;
create trigger elan_fixed_repetition_targets before insert or update of payload on public.elan_programs
 for each row execute function public.elan_normalize_repetition_targets();
create trigger elan_fixed_repetition_targets before insert or update of payload on public.elan_exercises
 for each row execute function public.elan_normalize_repetition_targets();

-- Existing revision trigger invalidates stale edits automatically.
update public.elan_programs set payload=public.elan_fixed_repetitions(payload)
 where payload is distinct from public.elan_fixed_repetitions(payload);
update public.elan_exercises set payload=public.elan_fixed_repetitions(payload),updated_at=now()
 where payload is distinct from public.elan_fixed_repetitions(payload);
