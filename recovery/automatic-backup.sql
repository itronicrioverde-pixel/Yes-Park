-- Supplemental installation only, after schema-replay.sql, on a new project.
-- Replace both placeholders before executing. Deploy worker and verify first backup before scheduling.

create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net;
revoke all on schema net,cron from public,anon,authenticated;
revoke all on all tables in schema net,cron from public,anon,authenticated;
revoke execute on all functions in schema net,cron from public,anon,authenticated;
create table yespark_backup_private.automatic_jobs(
 id uuid primary key default gen_random_uuid(), created_at timestamptz not null default now(),
 status text not null check(status in ('queued','running','ready','failed','pruned')),
 ticket_hash text, lease uuid, expires_at timestamptz not null,
 snapshot_hash text, completed_at timestamptz, media_count integer, archive_bytes bigint,
 archive_sha256 text, error_code text, request_id bigint
);
alter table yespark_backup_private.automatic_jobs enable row level security;
revoke all on yespark_backup_private.automatic_jobs from public,anon,authenticated,service_role;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 values('yespark-backups','yespark-backups',false,33554432,array['application/zip']);
create policy yespark_backup_admin_read on storage.objects for select to authenticated
 using(bucket_id='yespark-backups' and (select yespark_private.is_admin()));
create function yespark_backup_private.snapshot_operational() returns jsonb
language sql stable security invoker set search_path='' as $$
select jsonb_build_object('tables',jsonb_build_object(
 'listing_categories',(select coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text),'[]'::jsonb) from public.listing_categories t),
 'listings',(select coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text),'[]'::jsonb) from public.listings t),
 'ads',(select coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text),'[]'::jsonb) from public.ads t),
 'banners',(select coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text),'[]'::jsonb) from public.banners t),
 'reviews',(select coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text),'[]'::jsonb) from public.reviews t),
 'site_settings',(select coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text),'[]'::jsonb) from public.site_settings t),
 'legal_contact',(select coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text),'[]'::jsonb) from public.legal_contact t)),
 'media',(select coalesce(jsonb_agg(jsonb_build_object('name',o.name,'size',(o.metadata->>'size')::bigint,'type',o.metadata->>'mimetype','etag',o.metadata->>'eTag') order by o.name),'[]'::jsonb) from storage.objects o where o.bucket_id='yespark-media'))
$$;
revoke all on function yespark_backup_private.snapshot_operational() from public,anon,authenticated,service_role;
create function yespark_backup_private.auto_dispatch() returns bigint
language plpgsql security invoker set search_path='' as $$
declare t text; j uuid; req bigint;
begin
 perform pg_advisory_xact_lock(15987655);
 update yespark_backup_private.automatic_jobs set status='failed',error_code='EXPIRED',ticket_hash=null,lease=null
 where status in ('queued','running') and expires_at<now();
 if exists(select 1 from yespark_backup_private.automatic_jobs where status in ('queued','running')) then return null; end if;
 t:=encode(extensions.gen_random_bytes(32),'hex');
 insert into yespark_backup_private.automatic_jobs(status,ticket_hash,expires_at)
 values('queued',encode(extensions.digest(t,'sha256'),'hex'),now()+interval '10 minutes') returning id into j;
 req:=net.http_post(url:='https://REPLACE_WITH_NEW_PROJECT_REF.supabase.co/functions/v1/yespark-auto-backup',
 body:=jsonb_build_object('ticket',t),headers:=jsonb_build_object('Content-Type','application/json','apikey','REPLACE_WITH_NEW_PROJECT_PUBLISHABLE_KEY'),timeout_milliseconds:=120000);
 update yespark_backup_private.automatic_jobs set request_id=req where id=j;
 return req;
end $$;
revoke all on function yespark_backup_private.auto_dispatch() from public,anon,authenticated,service_role;
create function yespark_backup_private.auto_engine(op text,p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare j yespark_backup_private.automatic_jobs%rowtype; snap jsonb; ids jsonb;
begin
 if op='claim' then
  if coalesce(p->>'ticket','') !~ '^[a-f0-9]{64}$' then return null;end if;
  update yespark_backup_private.automatic_jobs set status='running',ticket_hash=null,lease=gen_random_uuid(),expires_at=now()+interval '10 minutes'
  where status='queued' and expires_at>now() and ticket_hash=encode(extensions.digest(p->>'ticket','sha256'),'hex') returning * into j;
  if not found then return null;end if;
  snap:=yespark_backup_private.snapshot_operational();
  update yespark_backup_private.automatic_jobs set snapshot_hash=encode(extensions.digest(snap::text,'sha256'),'hex'),media_count=jsonb_array_length(snap->'media') where id=j.id;
  return jsonb_build_object('id',j.id,'lease',j.lease,'snapshot',snap);
 elsif op in ('complete','fail') then
  select * into j from yespark_backup_private.automatic_jobs where id=(p->>'id')::uuid and lease=(p->>'lease')::uuid and status='running' and expires_at>now() for update;
  if not found then raise exception 'BACKUP_LEASE_INVALID';end if;
  if op='fail' then
   update yespark_backup_private.automatic_jobs set status='failed',lease=null,error_code=left(coalesce(p->>'error','FAILED'),80) where id=j.id;
   return '{}'::jsonb;
  end if;
  if coalesce(p->>'sha256','') !~ '^[a-f0-9]{64}$' or (p->>'bytes')::bigint not between 1 and 33554432 then raise exception 'BACKUP_INVALID';end if;
  if j.snapshot_hash<>encode(extensions.digest(yespark_backup_private.snapshot_operational()::text,'sha256'),'hex') then raise exception 'BACKUP_SOURCE_CHANGED';end if;
  if not exists(select 1 from storage.objects where bucket_id='yespark-backups' and name=j.id::text||'.zip' and (metadata->>'size')::bigint=(p->>'bytes')::bigint) then raise exception 'BACKUP_OBJECT_MISSING';end if;
  update yespark_backup_private.automatic_jobs set status='ready',lease=null,completed_at=now(),archive_bytes=(p->>'bytes')::bigint,archive_sha256=p->>'sha256' where id=j.id;
  select coalesce(jsonb_agg(id),'[]'::jsonb) into ids from (select id from yespark_backup_private.automatic_jobs where status='ready' order by completed_at desc,id offset 7) old;
  return jsonb_build_object('prune',ids);
 elsif op='pruned' then
  update yespark_backup_private.automatic_jobs set status='pruned'
   where id=(p->>'id')::uuid and status='ready' and id in (select id from yespark_backup_private.automatic_jobs where status='ready' order by completed_at desc,id offset 7)
   and not exists(select 1 from storage.objects where bucket_id='yespark-backups' and name=(p->>'id')||'.zip');
  return '{}'::jsonb;
 else raise exception 'BACKUP_OPERATION_INVALID';end if;
end $$;
revoke all on function yespark_backup_private.auto_engine(text,jsonb) from public,anon,authenticated,service_role;
grant usage on schema yespark_backup_private to service_role;
grant execute on function yespark_backup_private.auto_engine(text,jsonb) to service_role;
create function public.yespark_auto_backup_engine(op text,p jsonb) returns jsonb
language sql security invoker set search_path='' as $$ select yespark_backup_private.auto_engine(op,p) $$;
revoke all on function public.yespark_auto_backup_engine(text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.yespark_auto_backup_engine(text,jsonb) to service_role;
create function yespark_backup_private.auto_status() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if not yespark_private.is_admin() then raise exception 'Acesso administrativo necessario' using errcode='42501';end if;
 return (select coalesce(jsonb_agg(to_jsonb(x) order by created_at desc),'[]'::jsonb) from
  (select id,created_at,completed_at,status,media_count,archive_bytes,error_code from yespark_backup_private.automatic_jobs where status<>'pruned' order by created_at desc limit 12) x);
end $$;
revoke all on function yespark_backup_private.auto_status() from public,anon,authenticated,service_role;
grant usage on schema yespark_backup_private to authenticated;
grant execute on function yespark_backup_private.auto_status() to authenticated;
create function public.yespark_auto_backup_status() returns jsonb
language sql stable security invoker set search_path='' as $$ select yespark_backup_private.auto_status() $$;
revoke all on function public.yespark_auto_backup_status() from public,anon,authenticated;
grant execute on function public.yespark_auto_backup_status() to authenticated;

