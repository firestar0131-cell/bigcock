// Isolated PostgreSQL WASM integration test. See docs/dot-browser-viewer.md.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const { PGlite } = await import("../.local-tools/pglite/package/dist/index.js");
const alice = "11111111-1111-4111-8111-111111111111";
const bob = "22222222-2222-4222-8222-222222222222";
const viewer = "33333333-3333-4333-8333-333333333333";
const outsider = "44444444-4444-4444-8444-444444444444";
const payload = (name) => ({
  sessions: [
    {
      date: "2026-12-10",
      finishedAt: 123,
      exercises: [
        {
          name,
          sets: [
            { completed: true, weight: 58.5, reps: 8 },
            { completed: false, weight: 60, reps: 6 },
          ],
        },
      ],
    },
    {
      date: "2026-12-11",
      finishedAt: null,
      exercises: [{ name: "PRIVATE DRAFT", sets: [{ completed: true, weight: 1, reps: 1 }] }],
    },
  ],
  weights: [{ weight: 59, note: "PRIVATE WEIGHT" }],
  note: "PRIVATE NOTE",
});

test("dedicated viewer reads only a scoped workout projection and cannot write original data", async () => {
  const db = new PGlite();
  const query = async (sql, params = []) => db.query(sql, params);
  const rows = async (sql, params = []) => (await query(sql, params)).rows;
  const denied = async (sql, params = []) => assert.rejects(() => query(sql, params));
  const as = async (role, id) =>
    db.exec(`RESET ROLE; SET ROLE ${role}; SET request.jwt.claim.sub = '${id}';`);
  try {
    await db.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated;
      CREATE SCHEMA auth;
      CREATE TABLE auth.users (id uuid PRIMARY KEY);
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
        SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
      $$;
      GRANT USAGE ON SCHEMA auth TO authenticated;
      GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated;
      CREATE TABLE public.fitness_accounts (user_id uuid PRIMARY KEY, payload jsonb NOT NULL);
      ALTER TABLE public.fitness_accounts ENABLE ROW LEVEL SECURITY;
      GRANT SELECT, INSERT, UPDATE, DELETE ON public.fitness_accounts TO authenticated;
      CREATE POLICY fitness_accounts_select ON public.fitness_accounts FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));
      CREATE POLICY fitness_accounts_insert ON public.fitness_accounts FOR INSERT TO authenticated WITH CHECK (user_id = (SELECT auth.uid()));
      CREATE POLICY fitness_accounts_update ON public.fitness_accounts FOR UPDATE TO authenticated USING (user_id = (SELECT auth.uid())) WITH CHECK (user_id = (SELECT auth.uid()));
      CREATE POLICY fitness_accounts_delete ON public.fitness_accounts FOR DELETE TO authenticated USING (user_id = (SELECT auth.uid()));
      CREATE TABLE public.fitness_progress_photos (id uuid PRIMARY KEY, user_id uuid NOT NULL, note text NOT NULL DEFAULT '');
      ALTER TABLE public.fitness_progress_photos ENABLE ROW LEVEL SECURITY;
      GRANT SELECT, INSERT, UPDATE, DELETE ON public.fitness_progress_photos TO authenticated;
      CREATE POLICY fitness_photos_select ON public.fitness_progress_photos FOR SELECT TO authenticated USING (user_id = auth.uid());
      CREATE POLICY fitness_photos_insert ON public.fitness_progress_photos FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid());
      CREATE POLICY fitness_photos_update ON public.fitness_progress_photos FOR UPDATE TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
      CREATE POLICY fitness_photos_delete ON public.fitness_progress_photos FOR DELETE TO authenticated USING (user_id = auth.uid());
      CREATE SCHEMA storage;
      CREATE FUNCTION storage.foldername(name text) RETURNS text[] LANGUAGE sql IMMUTABLE AS $$
        SELECT string_to_array(name, '/')
      $$;
      GRANT USAGE ON SCHEMA storage TO authenticated;
      CREATE TABLE storage.objects (bucket_id text, name text PRIMARY KEY, metadata jsonb);
      ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
      GRANT SELECT, INSERT, UPDATE, DELETE ON storage.objects TO authenticated;
      CREATE POLICY fitness_images_select ON storage.objects FOR SELECT TO authenticated USING (bucket_id='fitness-progress-photos' AND (storage.foldername(name))[1]=auth.uid()::text);
      CREATE POLICY fitness_images_insert ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id='fitness-progress-photos' AND (storage.foldername(name))[1]=auth.uid()::text);
      CREATE POLICY fitness_images_update ON storage.objects FOR UPDATE TO authenticated USING (bucket_id='fitness-progress-photos' AND (storage.foldername(name))[1]=auth.uid()::text) WITH CHECK (bucket_id='fitness-progress-photos' AND (storage.foldername(name))[1]=auth.uid()::text);
      CREATE POLICY fitness_images_delete ON storage.objects FOR DELETE TO authenticated USING (bucket_id='fitness-progress-photos' AND (storage.foldername(name))[1]=auth.uid()::text);
      CREATE TABLE public.body_logs (user_id uuid NOT NULL);
      CREATE TABLE public.english_lab_accounts (user_id uuid NOT NULL);
      CREATE TABLE public.english_lab_v3_events (user_id uuid NOT NULL);
      ALTER TABLE public.body_logs ENABLE ROW LEVEL SECURITY;
      ALTER TABLE public.english_lab_accounts ENABLE ROW LEVEL SECURITY;
      ALTER TABLE public.english_lab_v3_events ENABLE ROW LEVEL SECURITY;
      GRANT INSERT ON public.body_logs, public.english_lab_accounts, public.english_lab_v3_events TO authenticated;
      CREATE POLICY body_log_insert ON public.body_logs FOR INSERT TO authenticated WITH CHECK (user_id=auth.uid());
      CREATE POLICY english_account_insert ON public.english_lab_accounts FOR INSERT TO authenticated WITH CHECK (user_id=auth.uid());
      CREATE POLICY english_event_insert ON public.english_lab_v3_events FOR INSERT TO authenticated WITH CHECK (user_id=auth.uid());
    `);
    const migration = (name) =>
      readFileSync(new URL(`../supabase/migrations/${name}`, import.meta.url), "utf8");
    await db.exec(migration("20261214034734_dot_workout_read_grants.sql"));
    await db.exec(migration("20261214044034_dot_browser_viewer.sql"));
    await db.exec(migration("20261214062000_dot_workout_projection.sql"));
    await db.exec(migration("20261214113000_dot_viewer_no_fitness_writes.sql"));
    await db.exec(migration("20261214150000_dot_viewer_no_other_writes.sql"));
    await query("INSERT INTO auth.users(id) VALUES ($1),($2),($3),($4)", [
      alice,
      bob,
      viewer,
      outsider,
    ]);
    await query(
      "INSERT INTO public.dot_readonly_identities(user_id,owner_user_id) VALUES ($1,$2)",
      [viewer, alice],
    );
    await query("INSERT INTO public.fitness_accounts(user_id,payload) VALUES ($1,$2),($3,$4)", [
      alice,
      payload("ALICE SQUAT"),
      bob,
      payload("BOB PRESS"),
    ]);

    await as("authenticated", alice);
    const grant = (
      await rows(
        "INSERT INTO public.dot_workout_grants(first_date,last_date,expires_at,viewer_user_id) VALUES ('2026-12-01','2026-12-31',now()+interval '1 day',$1) RETURNING id",
        [viewer],
      )
    )[0].id;
    assert.equal(
      (
        await query("UPDATE public.fitness_accounts SET payload=$1 WHERE user_id=$2", [
          payload("ALICE UPDATE"),
          alice,
        ])
      ).affectedRows,
      1,
    );
    await as("authenticated", viewer);
    assert.equal(
      (await rows("SELECT count(*)::integer AS n FROM public.fitness_accounts"))[0].n,
      0,
    );
    assert.equal(
      (await rows("SELECT count(*)::integer AS n FROM public.dot_workout_projection"))[0].n,
      1,
    );
    await denied(
      "INSERT INTO public.dot_workout_projection(owner_user_id,session_order,workout_date,exercises) VALUES ($1,999,'2026-12-10','[]')",
      [alice],
    );
    await denied(
      "INSERT INTO public.fitness_progress_photos(id,user_id) VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',$1)",
      [viewer],
    );
    await denied(
      "INSERT INTO storage.objects(bucket_id,name) VALUES ('fitness-progress-photos',$1)",
      [viewer + "/test.jpg"],
    );
    for (const table of ["body_logs", "english_lab_accounts", "english_lab_v3_events"]) {
      await denied(`INSERT INTO public.${table}(user_id) VALUES ($1)`, [viewer]);
    }
    assert.equal(
      (await rows("SELECT count(*)::integer AS n FROM public.dot_workout_grants"))[0].n,
      1,
    );
    const result = (
      await rows(
        "SELECT public.read_dot_workouts_for_viewer($1,'2026-12-01','2026-12-31') AS data",
        [grant],
      )
    )[0].data;
    assert.deepEqual(result, {
      items: [
        {
          date: "2026-12-10",
          exercises: [{ name: "ALICE UPDATE", sets: [{ setNumber: 1, weightKg: 58.5, reps: 8 }] }],
        },
      ],
    });
    assert.doesNotMatch(JSON.stringify(result), /BOB|PRIVATE|weights|note|finishedAt/);
    assert.equal(
      (
        await rows(
          "SELECT count(*)::integer AS n FROM public.dot_workout_projection WHERE owner_user_id=$1",
          [bob],
        )
      )[0].n,
      0,
    );
    assert.equal(
      (
        await query("UPDATE public.fitness_accounts SET payload=$1 WHERE user_id=$2", [
          payload("MALICIOUS"),
          alice,
        ])
      ).affectedRows,
      0,
    );
    assert.equal(
      (await query("DELETE FROM public.fitness_accounts WHERE user_id=$1", [alice])).affectedRows,
      0,
    );
    await denied("INSERT INTO public.fitness_accounts(user_id,payload) VALUES ($1,$2)", [
      viewer,
      payload("MALICIOUS"),
    ]);
    await denied("SELECT * FROM public.dot_readonly_identities");
    assert.equal(
      (await query("UPDATE public.dot_workout_grants SET revoked_at=now() WHERE id=$1", [grant]))
        .affectedRows,
      0,
    );
    await denied(
      "INSERT INTO public.dot_workout_grants(first_date,last_date,expires_at,viewer_user_id) VALUES ('2026-12-01','2026-12-31',now()+interval '1 day',$1)",
      [viewer],
    );
    await denied("SELECT public.read_dot_workouts_for_viewer($1,'2026-11-30','2026-12-31')", [
      grant,
    ]);
    await denied("SELECT public.read_dot_workouts_for_viewer($1,'2026-12-31','2026-12-01')", [
      grant,
    ]);
    await denied("SELECT public.read_dot_workouts_for_viewer($1,'2026-01-01','2026-12-31')", [
      grant,
    ]);
    await denied(
      "SELECT public.read_dot_workouts_for_viewer('00000000-0000-4000-8000-000000000000','2026-12-01','2026-12-31')",
    );
    await as("authenticated", bob);
    await denied(
      "INSERT INTO public.dot_workout_grants(first_date,last_date,expires_at,viewer_user_id) VALUES ('2026-12-01','2026-12-31',now()+interval '1 day',$1)",
      [viewer],
    );
    await as("authenticated", outsider);
    await denied("SELECT public.read_dot_workouts_for_viewer($1,'2026-12-01','2026-12-31')", [
      grant,
    ]);
    await as("authenticated", alice);
    await denied("SELECT public.read_dot_workouts_for_viewer($1,'2026-12-01','2026-12-31')", [
      grant,
    ]);
    const shortGrant = (
      await rows(
        "INSERT INTO public.dot_workout_grants(first_date,last_date,expires_at,viewer_user_id) VALUES ('2026-12-01','2026-12-31',now()+interval '0.2 seconds',$1) RETURNING id",
        [viewer],
      )
    )[0].id;
    await new Promise((resolve) => setTimeout(resolve, 350));
    await as("authenticated", viewer);
    await denied("SELECT public.read_dot_workouts_for_viewer($1,'2026-12-01','2026-12-31')", [
      shortGrant,
    ]);
    await as("authenticated", alice);
    await query("UPDATE public.dot_workout_grants SET revoked_at=now() WHERE id=$1", [grant]);
    await as("authenticated", viewer);
    assert.equal(
      (await rows("SELECT count(*)::integer AS n FROM public.dot_workout_projection"))[0].n,
      0,
    );
    await denied("SELECT public.read_dot_workouts_for_viewer($1,'2026-12-01','2026-12-31')", [
      grant,
    ]);
    await as("anon", viewer);
    await denied("SELECT public.read_dot_workouts_for_viewer($1,'2026-12-01','2026-12-31')", [
      grant,
    ]);
  } finally {
    await db.close();
  }
});
