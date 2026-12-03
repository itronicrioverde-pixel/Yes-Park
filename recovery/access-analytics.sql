-- Optional pilot metrics; apply after schema replay and pg_cron installation.

create schema yespark_analytics;
revoke all on schema yespark_analytics from public,anon,authenticated,service_role;
create table yespark_analytics.visits(
 id uuid primary key, visitor uuid not null, source text not null check(source in ('grupo','direto')),
 device text not null check(device in ('iphone','android','desktop','outro')),
 started_at timestamptz not null default now(), last_seen timestamptz not null default now(),
 active_seconds integer not null default 0 check(active_seconds between 0 and 14400),
 events jsonb not null default '{}'::jsonb, listing_views jsonb not null default '{}'::jsonb,
 last_seq integer not null default 0 check(last_seq between 0 and 1000), requests integer not null default 0,
 closed boolean not null default false
);
alter table yespark_analytics.visits enable row level security;
revoke all on yespark_analytics.visits from public,anon,authenticated,service_role;
create index yp_visits_started on yespark_analytics.visits(started_at desc);
create index yp_visits_visitor on yespark_analytics.visits(visitor,started_at desc);
create index yp_visits_seen on yespark_analytics.visits(last_seen desc) where not closed;
create table yespark_analytics.daily_budget(day date primary key, visits integer not null default 0);
alter table yespark_analytics.daily_budget enable row level security;
revoke all on yespark_analytics.daily_budget from public,anon,authenticated,service_role;
create function yespark_analytics.record(p_id uuid,p_visitor uuid,p_source text,p_device text,p_seq integer,p_seconds integer,p_events jsonb,p_listing_views jsonb,p_closed boolean)
returns boolean language plpgsql security definer set search_path='' as $$
declare v yespark_analytics.visits%rowtype; k text; val jsonb; n integer; ts timestamptz:=clock_timestamp(); dt date:=(ts at time zone 'UTC')::date; budget integer; additions jsonb; listing_count integer;
begin
 if p_id is null or p_visitor is null or p_seq is null or p_seq not between 1 and 1000 or p_seconds is null or p_seconds not between 0 and 75 or p_source is null or p_source not in ('grupo','direto') or p_device is null or p_device not in ('iphone','android','desktop','outro') or p_closed is null then return false;end if;
 if jsonb_typeof(p_events) is distinct from 'object' or jsonb_typeof(p_listing_views) is distinct from 'object' or octet_length(p_events::text)>2048 or octet_length(p_listing_views::text)>2048 then return false;end if;
 for k,val in select * from jsonb_each(p_events) loop
  if k not in ('home','businesses','services','promos','whatsapp','instagram','search_empresa','search_servico','cat_tecnologia','cat_beleza','cat_alimentacao','cat_moda','cat_casa','cat_educacao','cat_eletrica','cat_limpeza','cat_ar_condicionado','cat_hidraulica','cat_reformas','cat_jardinagem','cat_outros') or jsonb_typeof(val)<>'number' or val::text !~ '^[0-9]{1,2}$' or val::text::integer not between 1 and 20 then return false;end if;
 end loop;
 select count(*) into listing_count from jsonb_each(p_listing_views);
 if listing_count>20 then return false;end if;
 for k,val in select * from jsonb_each(p_listing_views) loop
  if k !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' or jsonb_typeof(val)<>'number' or val::text !~ '^[0-9]{1,2}$' or val::text::integer not between 1 and 20 then return false;end if;
 end loop;
 select * into v from yespark_analytics.visits where id=p_id for update;
 if not found then
  if p_seq<>1 then return false;end if;
  perform pg_advisory_xact_lock(hashtextextended(p_visitor::text,16721));
  if (select count(*) from yespark_analytics.visits where visitor=p_visitor and started_at>ts-interval '24 hours')>=30 then return false;end if;
  insert into yespark_analytics.daily_budget(day,visits) values(dt,1) on conflict(day) do update set visits=yespark_analytics.daily_budget.visits+1 where yespark_analytics.daily_budget.visits<10000 returning visits into budget;
  if not found then return false;end if;
  insert into yespark_analytics.visits(id,visitor,source,device,started_at,last_seen,events,last_seq,requests,closed) values(p_id,p_visitor,p_source,p_device,ts,ts,p_events,p_seq,1,p_closed) on conflict(id) do nothing;
  return found;
 end if;
 if v.visitor<>p_visitor then return false;end if;
 if p_seq<=v.last_seq then return true;end if;
 if v.closed or v.started_at<ts-interval '4 hours' or v.requests>=500 or ts-v.last_seen<interval '10 seconds' and not p_closed then return false;end if;
 additions:=v.events;
 for k,val in select * from jsonb_each(p_events) loop
 additions:=jsonb_set(additions,array[k],to_jsonb(least(10000,coalesce((additions->>k)::integer,0)+val::text::integer)),true);
 end loop;
 v.events:=additions;additions:=v.listing_views;
 for k,val in select * from jsonb_each(p_listing_views) loop
 if exists(select 1 from public.listings where id=k::uuid and active) and (additions ? k or (select count(*) from jsonb_object_keys(additions))<100) then
 additions:=jsonb_set(additions,array[k],to_jsonb(least(1000,coalesce((additions->>k)::integer,0)+val::text::integer)),true);
 end if;
 end loop;
 n:=greatest(0,least(p_seconds,floor(extract(epoch from ts-v.last_seen))::integer,75));
 update yespark_analytics.visits set last_seen=ts,active_seconds=least(14400,active_seconds+n),events=v.events,listing_views=additions,last_seq=p_seq,requests=requests+1,closed=p_closed where id=p_id;
 return true;
end $$;
revoke all on function yespark_analytics.record(uuid,uuid,text,text,integer,integer,jsonb,jsonb,boolean) from public,anon,authenticated;
grant usage on schema yespark_analytics to anon,authenticated;
grant execute on function yespark_analytics.record(uuid,uuid,text,text,integer,integer,jsonb,jsonb,boolean) to anon,authenticated;
create function public.yespark_visit_record(p_id uuid,p_visitor uuid,p_source text,p_device text,p_seq integer,p_seconds integer,p_events jsonb,p_listing_views jsonb,p_closed boolean)
returns boolean language sql security invoker set search_path='' as $$ select yespark_analytics.record(p_id,p_visitor,p_source,p_device,p_seq,p_seconds,p_events,p_listing_views,p_closed) $$;
revoke all on function public.yespark_visit_record(uuid,uuid,text,text,integer,integer,jsonb,jsonb,boolean) from public,anon,authenticated;
grant execute on function public.yespark_visit_record(uuid,uuid,text,text,integer,integer,jsonb,jsonb,boolean) to anon,authenticated;
create function yespark_analytics.report(p_days integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare cutoff timestamptz; result jsonb;
begin
 if not yespark_private.is_admin() then raise exception 'Acesso administrativo necessário' using errcode='42501';end if;
 if p_days is null or p_days not in (1,7,30) then raise exception 'Periodo invalido' using errcode='22023';end if;
 cutoff:=(date_trunc('day',now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo') - make_interval(days=>p_days-1);
 with v as materialized(select * from yespark_analytics.visits where started_at>=cutoff),
 totals as (select count(*) visits,count(distinct visitor) visitors,count(distinct visitor) filter(where source='grupo') group_visitors,coalesce(round(avg(active_seconds)),0) avg_seconds from v),
 hourly as (select to_char(started_at at time zone 'America/Sao_Paulo','HH24') as "hour",count(*) n from v group by 1),
 daily as (select to_char(started_at at time zone 'America/Sao_Paulo','YYYY-MM-DD') as "day",count(*) n from v group by 1),
 devices as (select device,count(*) n from v group by 1),
 counts as (select e.key,sum(e.value::integer) n from v cross join lateral jsonb_each_text(v.events) e group by 1),
 ranked as (select l.name,sum(e.value::integer) n from v cross join lateral jsonb_each_text(v.listing_views) e join public.listings l on l.id=e.key::uuid and l.active group by l.id,l.name order by n desc limit 10),
 recent as (select left(id::text,8) code,source,device,started_at,last_seen,active_seconds,(not closed and last_seen>now()-interval '90 seconds') active from v order by started_at desc limit 50)
 select jsonb_build_object('totals',(select to_jsonb(t) from totals t),
 'active_now',(select count(distinct visitor) from yespark_analytics.visits where not closed and last_seen>now()-interval '90 seconds'),
 'returning',(select count(*) from (select distinct visitor from v) s where (select count(*) from yespark_analytics.visits x where x.visitor=s.visitor)>1),
 'hourly',(select coalesce(jsonb_agg(to_jsonb(h) order by h."hour"),'[]'::jsonb) from hourly h),
 'daily',(select coalesce(jsonb_agg(to_jsonb(d) order by d."day"),'[]'::jsonb) from daily d),
 'devices',(select coalesce(jsonb_agg(to_jsonb(d)),'[]'::jsonb) from devices d),
 'events',(select coalesce(jsonb_agg(to_jsonb(c) order by n desc),'[]'::jsonb) from counts c),
 'listings',(select coalesce(jsonb_agg(to_jsonb(r) order by n desc),'[]'::jsonb) from ranked r),
 'recent',(select coalesce(jsonb_agg(to_jsonb(r) order by started_at desc),'[]'::jsonb) from recent r)) into result;
 return result;
end $$;
revoke all on function yespark_analytics.report(integer) from public,anon,authenticated;
grant execute on function yespark_analytics.report(integer) to authenticated;
create function public.yespark_visit_report(p_days integer) returns jsonb language sql stable security invoker set search_path='' as $$ select yespark_analytics.report(p_days) $$;
revoke all on function public.yespark_visit_report(integer) from public,anon,authenticated;
grant execute on function public.yespark_visit_report(integer) to authenticated;
select cron.schedule('yespark-analytics-retention','15 3 * * *',$cron$delete from yespark_analytics.visits where started_at<now()-interval '30 days'; delete from yespark_analytics.daily_budget where day<current_date-30;$cron$);

