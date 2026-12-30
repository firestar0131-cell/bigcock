import assert from "node:assert/strict";
import test from "node:test";
import { emptyFitness, startWorkout, volume, setCompleted } from "../src/lib/fitness/model.ts";
import { fitnessSchema } from "../src/lib/fitness/storage.ts";
import { coachDraft, requestPlan, requestReview } from "../src/lib/fitness/coach.ts";
function fixture() {
  const data = emptyFitness(),
    t = data.templates[0],
    s = startWorkout(t);
  Object.assign(s.exercises[0].sets[0], { completed: true, weight: 12.5, reps: 7 });
  Object.assign(s.exercises[0].sets[1], { weight: 99, reps: 8 });
  s.finishedAt = Date.now() - 1000;
  data.sessions.push(s);
  const plan = {
    id: crypto.randomUUID(),
    payload: requestPlan(t, data),
    created: new Date().toISOString(),
    expired: false,
    reply: {
      note: "ok",
      items: [
        { index: 2, kg: 90, reps: 9, sets: 2 },
        { index: 1, kg: 12.5, reps: 7, sets: 3 },
      ],
    },
  };
  return { data, plan, t };
}
test("accept, reorder, resume, complete without copying history", () => {
  const { data, plan, t } = fixture(),
    before = structuredClone(data);
  const d = coachDraft(data, plan);
  assert.deepEqual(data, before);
  assert.equal(d.exercises[0].exerciseId, t.exercises[1].id);
  assert.equal(d.exercises[0].sets[0].weight, null);
  const e = d.exercises[1];
  assert.equal(e.sets.length, 3);
  assert.ok(e.sets.every((s) => s.reps === 7 && s.weight === 12.5 && !s.completed));
  assert.equal(volume(e), 0);
  assert.equal(d.restTimer, null);
  assert.equal(d.finishedAt, null);
  assert.throws(() => requestReview(d));
  const saved = fitnessSchema.parse(JSON.parse(JSON.stringify({ ...data, draft: d })));
  assert.deepEqual(saved.draft, d);
  assert.equal(coachDraft(saved, plan), null);
  const work = setCompleted(saved.draft, e.exerciseId, e.sets[0].id, true);
  assert.ok(work.restTimer);
  work.finishedAt = Date.now();
  assert.deepEqual(requestReview(work).rows, [[e.name, [[12.5, 7]]]]);
  assert.equal(coachDraft({ ...data, sessions: [...data.sessions, work] }, plan), null);
});
test("ignore stale, duplicate, malformed, expired, out-of-range plans", () => {
  const { data, plan, t } = fixture();
  for (const items of [
    [],
    [plan.reply.items[0], plan.reply.items[0]],
    [{ ...plan.reply.items[0], index: 99 }],
    [{ ...plan.reply.items[0], kg: -1 }],
    null,
  ]) {
    assert.equal(coachDraft(data, { ...plan, reply: { items } }), null);
  }
  assert.equal(coachDraft(data, { ...plan, expired: true }), null);
  assert.equal(coachDraft(data, { ...plan, created: "invalid" }), null);
  t.exercises.reverse();
  assert.equal(coachDraft(data, plan), null);
});
test("cap increases and keep template limits and zero loads", () => {
  const { data, plan, t } = fixture();
  Object.assign(plan.reply.items[1], { kg: 100, sets: 30, reps: 50 });
  const e = coachDraft(data, plan).exercises[1];
  assert.equal(e.sets.length, t.exercises[0].sets);
  assert.equal(e.sets[0].weight, 12.5);
  assert.equal(e.sets[0].reps, t.exercises[0].maxReps);
  data.sessions[0].exercises[0].sets[0].weight = 0;
  plan.payload = requestPlan(t, data);
  assert.equal(coachDraft(data, plan).exercises[1].sets[0].weight, 0);
});
import { prepare, encodeCoach, recover } from "../src/lib/fitness/coach-api.ts";
test("cloud response round trip, wrong user, expired and stale data", async () => {
  const { data, t, plan } = fixture();
  const { receipt, url } = await prepare("plan", plan.payload);
  assert.equal(url.split("#")[0].includes("kg"), false);
  const outgoing = JSON.parse(Buffer.from(url.split("#")[1], "base64url").toString());
  assert.deepEqual(outgoing, { id: receipt.id, kind: "plan", rows: plan.payload.rows });
  const code = "BL1." + encodeCoach({ id: receipt.id, kind: "plan", reply: plan.reply });
  const read = () => JSON.stringify(receipt);
  const { task } = await recover("#coach=" + code, data, read);
  assert.equal(coachDraft(data, task).exercises[1].sets[0].weight, 12.5);
  await assert.rejects(recover(code, data, () => null));
  await assert.rejects(
    recover(code, data, () => JSON.stringify({ ...receipt, created: "2026-01-01T00:00:00Z" })),
  );
  await assert.rejects(recover("BL1.invalid", data, read));
  t.exercises.reverse();
  await assert.rejects(recover(code, data, read));
});
test("review binds only to the completed session", async () => {
  const { data } = fixture();
  const { receipt } = await prepare("review", requestReview(data.sessions[0]));
  const code = "BL1." + encodeCoach({ id: receipt.id, kind: "review", reply: { note: "已完成" } });
  const read = () => JSON.stringify(receipt);
  assert.equal((await recover(code, data, read)).task.reply.note, "已完成");
  data.sessions[0].exercises[0].sets[0].weight = 42;
  await assert.rejects(recover(code, data, read));
});
test("Google omits null kg for a new exercise", () => {
  const { data, plan } = fixture();
  plan.reply.items = [
    { index: 1, sets: 3, reps: 8, kg: 12.5 },
    { index: 2, sets: 2, reps: 10 },
  ];
  const session = coachDraft(data, plan);
  assert.equal(session.exercises[1].sets[0].weight, null);
  assert.equal(session.exercises[0].sets[0].weight, 12.5);
});

test("unset targets allow free logging and coach sets without changing history", () => {
  const { data, t, plan } = fixture();
  const before = structuredClone(data.sessions);
  Object.assign(t.exercises[0], { sets: 0, minReps: 0, maxReps: 0, restSeconds: 0 });
  plan.payload = requestPlan(t, data);
  assert.deepEqual(plan.payload.rows[0].slice(1, 4), [null, null, null]);
  const free = startWorkout(t);
  assert.equal(free.exercises[0].sets.length, 1);
  assert.ok(fitnessSchema.safeParse({ ...data, draft: free }).success);
  const draft = coachDraft(data, plan);
  assert.equal(draft.exercises[1].sets.length, 3);
  assert.ok(draft.exercises[1].sets.every((s) => s.reps === 7 && !s.completed));
  assert.deepEqual(data.sessions, before);
});

import { dailyRequest } from "../src/lib/fitness/coach.ts";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
const relay = runInNewContext(
  readFileSync(new URL("../scripts/coach-daily.gs", import.meta.url), "utf8") +
    "\n;({dailyItems_,dailyPrompt_})",
);
test("daily across groups, higher weights, order, timers, blank actual reps and survey", () => {
  const { data, plan } = fixture();
  data.sessions[0].exercises[0].effort = "太輕";
  data.templates = [];
  data.weights = ["2026-12-25", "2026-12-26", "2027-01-01", "2027-01-02"].map((date) => ({
    date,
    weight: 65,
    note: "PRIVATE",
    id: "PRIVATE",
  }));
  plan.payload = dailyRequest(data, " 練背 ", new Date(2027, 0, 1, 12));
  const rows = plan.payload.rows;
  assert.equal(rows[0][5].message, "練背");
  assert.deepEqual(
    rows[0][5].measurements.map((m) => m[0]),
    ["2026-12-26", "2027-01-01"],
  );
  assert.equal(rows[0][3], "太輕");
  const prompt = relay.dailyPrompt_("key", "plan", rows, "old");
  assert.match(prompt, /restSeconds/);
  assert.doesNotMatch(prompt, /PRIVATE/);
  plan.reply.items = relay.dailyItems_([
    { index: 2, sets: 2, reps: 8, kg: null, restSeconds: 90 },
    { index: 1, sets: 5, reps: 9, kg: 15, restSeconds: 120 },
  ]);
  const draft = coachDraft(data, plan);
  const ex = draft.exercises[1];
  assert.equal(ex.exerciseId, data.exerciseLibrary[0].id);
  assert.equal(ex.sets.length, 5);
  assert.equal(ex.restSeconds, 120);
  assert.ok(ex.sets.every((s) => s.weight === 15 && s.reps === null && !s.completed));
  assert.equal(ex.maxReps, 9);
  assert.equal(fitnessSchema.parse(data).sessions[0].exercises[0].effort, "太輕");
  const review = requestReview(data.sessions[0]);
  assert.equal(review.rows[0][1].effort, "太輕");
  assert.deepEqual(review.rows[0][1].sets, [[12.5, 7]]);
  assert.match(relay.dailyPrompt_("key", "review", review.rows, "old"), /太輕/);
  delete plan.reply.items[0].restSeconds;
  assert.equal(coachDraft(data, plan), null);
});

import { addExistingExercises } from "../src/lib/fitness/session-exercises.ts";
test("free and daily additions start blank and leave templates intact", () => {
  const { data, t } = fixture();
  const before = structuredClone(data.templates);
  const ex = data.exerciseLibrary[0];
  for (const id of ["free", "lycaon-daily-v2"]) {
    const s = startWorkout({ id, name: "test", exercises: [] });
    const d = addExistingExercises(s, [ex.id, ex.id], data.exerciseLibrary, data.templates, t.id);
    assert.equal(d.exercises.length, 1);
    const first = d.exercises[0];
    assert.equal(first.sets.length, 1);
    assert.equal(first.restSeconds, 0);
    assert.equal(first.sets[0].weight, null);
    assert.equal(first.sets[0].reps, null);
    assert.equal(first.plannedSets, 0);
  }
  assert.deepEqual(before, data.templates);
});

test("daily email accepts the reply only, never the quoted sample", () => {
  const parse = runInNewContext(
    readFileSync(new URL("../scripts/coach-daily.gs", import.meta.url), "utf8") + "\n;dailyReply_",
  );
  const job = { id: "fixture", kind: "plan", n: 2 };
  const item = { index: 2, sets: 3, kg: 45, reps: 8, restSeconds: 100 };
  const line = JSON.stringify({ key: job.id, note: "test", items: [item] });
  const quote = "\r\n---\r\nOn Wed wrote:\r\n> " + line;
  assert.equal(parse(line + quote, job).items[0].restSeconds, 100);
  assert.equal(parse(quote, job), null);
  assert.equal(parse(line, { ...job, id: "different" }), null);
  assert.equal(parse(line.replace("restSeconds", "unknown"), job), null);
  assert.equal(
    parse('{"key":"fixture","note":"ok"}' + quote, { ...job, kind: "review" }).note,
    "ok",
  );
});
