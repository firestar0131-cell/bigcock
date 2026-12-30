import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "../.local-tools/pglite/package/dist/index.js";

test("private coach mailbox isolates the owner, plan and review; retries cannot replace a reply", async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`create role anon;create role authenticated;create schema auth;
 create table auth.users(id uuid primary key);
 insert into auth.users values(gen_random_uuid());
 create function auth.uid() returns uuid language sql as $$select current_setting('request.jwt.claim.sub',true)::uuid$$;
 create schema dot_private;
 create function dot_private.is_dot_viewer() returns boolean language sql as $$select false$$;
 create table public.dot_readonly_identities as select id as owner_user_id from auth.users;`);
  await db.exec(readFileSync("supabase/migrations/20261230012942_coach_inbox.sql", "utf8"));
  await db.exec(`insert into coach_private.binding(owner_id,digest_hex) select id,repeat('0',64) from auth.users;
 do $test$
declare
 u uuid; j uuid; payload jsonb:='{"ref":"demo","rows":[["Demo",2,8,10,10,8]]}'; k text:=gen_random_uuid()::text;
begin
 select owner_id into u from coach_private.binding;
 update coach_private.binding set digest_hex=encode(sha256(convert_to(k,'UTF8')),'hex');
 if has_function_privilege('anon','public.coach_inbox(text,jsonb)','execute') or has_table_privilege('authenticated','coach_private.jobs','select') then raise exception 'acl'; end if;
 perform set_config('request.jwt.claim.sub',gen_random_uuid()::text,false);
 if public.coach_inbox('plan',payload) is not null then raise exception 'other'; end if;
 perform set_config('request.jwt.claim.sub',u::text,false);
 j:=(public.coach_inbox('plan',payload)->'plan'->>'id')::uuid;
 if j is null then raise exception 'no plan'; end if;
 begin perform public.coach_inbox('plan',payload);raise exception 'duplicate';exception when others then if sqlerrm<>'already requested' then raise;end if;end;
 begin perform public.coach_bridge(null,null,false);raise exception 'no auth';exception when insufficient_privilege then null;end;
 perform set_config('request.headers',jsonb_build_object('x-coach',k)::text,false);
 if (public.coach_bridge(null,null,false)->>'id')::uuid is distinct from j then raise exception 'claim';end if;
 if public.coach_bridge(null,null,false)<>'{}'::jsonb then raise exception 'reclaim';end if;
 perform public.coach_bridge(j,'{"note":"ok"}',false);
 perform public.coach_bridge(j,'{"note":"replace"}',false);
 if public.coach_inbox()->'plan'->'reply'->>'note' is distinct from 'ok' then raise exception 'reply';end if;
end $test$;`);
  const review = { ref: "session", rows: [["Row", [[12.5, 7]]]] };
  const req = () => db.query("select public.coach_inbox('review',$1) as box", [review]);
  const {
    rows: [{ box }],
  } = await req();
  assert.equal(box.review.reply, null);
  assert.equal(box.plan.reply.note, "ok");
  await assert.rejects(req(), /already requested/);
  const claim = async () =>
    (await db.query("select public.coach_bridge(null,null,false) as job")).rows[0].job;
  assert.deepEqual(await claim(), { id: box.review.id, kind: "review", rows: review.rows });
  assert.deepEqual(await claim(), {});
  await db.exec(
    "update coach_private.jobs set created_at=now()-interval '16 minutes' where kind='review'",
  );
  assert.equal(
    (
      await db.query("select public.coach_bridge($1,$2,false) as state", [
        box.review.id,
        { note: "late" },
      ])
    ).rows[0].state.saved,
    false,
  );
  assert.notEqual((await req()).rows[0].box.review.id, box.review.id);
  await db.exec("set role anon");
  await assert.rejects(db.query("select public.coach_inbox()"), /permission denied/);
  await assert.rejects(db.query("select * from coach_private.jobs"), /permission denied/);
});
