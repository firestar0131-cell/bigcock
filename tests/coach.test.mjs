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
