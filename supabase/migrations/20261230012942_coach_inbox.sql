-- Separate inbox only. No changes to fitness records or their access policies.
create schema coach_private;
revoke all on schema coach_private from public, anon, authenticated;
create table coach_private.binding (
 singleton boolean primary key default true check (singleton),
 owner_id uuid not null references auth.users(id) on delete cascade,
 digest_hex text not null check (length(digest_hex)=64)
);
create table coach_private.jobs (
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references auth.users(id) on delete cascade,
 kind text not null check(kind in ('plan','review')),
 payload jsonb not null,
 created_at timestamptz not null default now(),
 claimed_at timestamptz,
 reply jsonb
);
alter table coach_private.binding enable row level security;
alter table coach_private.jobs enable row level security;
revoke all on coach_private.binding,coach_private.jobs from public,anon,authenticated;
create index coach_recent on coach_private.jobs(owner_id,kind,created_at desc);

create function public.coach_inbox(action text default 'get',task jsonb default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 u uuid:=auth.uid();
 item jsonb;
begin
 if u is null or not exists(select 1 from coach_private.binding b where b.owner_id=u)
    or dot_private.is_dot_viewer() then return null; end if;
 if action in ('plan','review') then
   perform pg_advisory_xact_lock(hashtextextended(u::text,12));
   if task is null or length(task::text)>24000 or jsonb_typeof(task->'rows') is distinct from 'array'
      or jsonb_array_length(task->'rows') not between 1 and 40
      or length(coalesce(task->>'ref','')) not between 1 and 180 then raise exception 'invalid'; end if;
   for item in select value from jsonb_array_elements(task->'rows') loop
     if jsonb_typeof(item)<>'array' or jsonb_typeof(item->0) is distinct from 'string'
        or length(item->>0) not between 1 and 120
        or jsonb_array_length(item)<>(case when action='plan' then 6 else 2 end)
     then raise exception 'invalid row'; end if;
   end loop;
   if exists(select 1 from coach_private.jobs j where j.owner_id=u and j.kind=action
      and (( (action='plan' or j.payload->>'ref'=task->>'ref') and j.reply is null and j.created_at>now()-interval '15 minutes')
       or (j.payload->>'ref'=task->>'ref' and j.created_at>now()-interval '30 seconds')
       or (action='review' and j.payload->>'ref'=task->>'ref' and j.reply is not null))) then
      raise exception 'already requested';
   end if;
   if (select count(*) from coach_private.jobs where owner_id=u and created_at>now()-interval '24 hours')>=12 then raise exception 'limit'; end if;
   insert into coach_private.jobs(owner_id,kind,payload) values(u,action,task);
 elsif action is distinct from 'get' then raise exception 'invalid action'; end if;
 return coalesce((select jsonb_object_agg(j.kind,jsonb_build_object('id',j.id,'payload',j.payload,'reply',j.reply,
 'expired',j.reply is null and j.created_at<=now()-interval '15 minutes','created',j.created_at))
 from (select distinct on(kind) * from coach_private.jobs where owner_id=u and created_at>now()-interval '24 hours' order by kind,created_at desc) j),'{}'::jsonb);
end $$;
revoke all on function public.coach_inbox(text,jsonb) from public,anon,authenticated;
grant execute on function public.coach_inbox(text,jsonb) to authenticated;

-- The public client key alone never authorizes the mail relay.
create function public.coach_bridge(job uuid,result jsonb,probe boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 u uuid;
 secret text:=current_setting('request.headers',true)::jsonb->>'x-coach';
 pending coach_private.jobs;
begin
 select owner_id into u from coach_private.binding where digest_hex=encode(sha256(convert_to(secret,'UTF8')),'hex');
 if u is null or not exists(select 1 from public.dot_readonly_identities where owner_user_id=u) then raise insufficient_privilege; end if;
 -- This table is a transient mailbox, never the workout history.
 if probe is true then return '{"ready":true}'::jsonb; end if;
 if job is not null then
   if result is null or length(result::text)>6000 or jsonb_typeof(result->'note') is distinct from 'string'
    or length(result->>'note') not between 1 and 400 then raise exception 'invalid reply'; end if;
   update coach_private.jobs set reply=result where id=job and owner_id=u and claimed_at is not null
     and created_at>now()-interval '15 minutes' and reply is null;
   return jsonb_build_object('saved',found);
 end if;
 delete from coach_private.jobs where owner_id=u and created_at < now()-interval '24 hours';
 select * into pending from coach_private.jobs where owner_id=u and claimed_at is null
   and created_at>now()-interval '12 minutes' order by created_at limit 1 for update skip locked;
 if not found then return '{}'::jsonb; end if;
 update coach_private.jobs set claimed_at=now() where id=pending.id;
 return jsonb_build_object('id',pending.id,'kind',pending.kind,'rows',pending.payload->'rows');
end $$;
revoke all on function public.coach_bridge(uuid,jsonb,boolean) from public,anon,authenticated;
grant execute on function public.coach_bridge(uuid,jsonb,boolean) to anon;
