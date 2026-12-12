-- Run once in your Supabase project's SQL editor. Server service-role key only.
create table if not exists public.survey_visits (
  id text primary key,
  name text not null,
  version bigint not null check (version > 0),
  save_id text not null,
  object_path text not null,
  updated_at timestamptz not null default now()
);
alter table public.survey_visits enable row level security;
revoke all on public.survey_visits from anon, authenticated;
grant all on public.survey_visits to service_role;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('survey-snapshots', 'survey-snapshots', false, 28000000, array['application/json'])
on conflict (id) do nothing;

create or replace function public.save_survey(p_id text, p_expected bigint, p_save_id text, p_path text, p_name text)
returns jsonb language plpgsql security invoker set search_path = public as $$
declare current_row public.survey_visits;
begin
  -- One transaction owns a visit's version, including its first insert.
  perform pg_advisory_xact_lock(hashtextextended(p_id, 0));
  select * into current_row from public.survey_visits where id = p_id for update;
  if found then
    if current_row.save_id = p_save_id then
      if current_row.object_path <> p_path then
        return jsonb_build_object('conflict', true, 'version', current_row.version);
      end if;
      return jsonb_build_object('version', current_row.version);
    end if;
    if current_row.version <> p_expected then
      return jsonb_build_object('conflict', true, 'version', current_row.version);
    end if;
    update public.survey_visits set version = version + 1, save_id = p_save_id,
      object_path = p_path, name = p_name, updated_at = now() where id = p_id
      returning * into current_row;
  else
    if p_expected <> 0 then return jsonb_build_object('conflict', true, 'version', 0); end if;
    insert into public.survey_visits(id, name, version, save_id, object_path)
      values (p_id, p_name, 1, p_save_id, p_path) returning * into current_row;
  end if;
  return jsonb_build_object('version', current_row.version);
end;
$$;
revoke all on function public.save_survey(text,bigint,text,text,text) from public, anon, authenticated;
grant execute on function public.save_survey(text,bigint,text,text,text) to service_role;
