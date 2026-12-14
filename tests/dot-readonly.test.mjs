import assert from "node:assert/strict";
import { test } from "node:test";
import {
  handleReadonlyWorkouts,
  hashReadonlyWorkoutToken,
} from "../src/lib/fitness/dot-readonly.ts";

const token = `blw_${"A".repeat(43)}`; // Synthetic fixture; never a real grant.
const now = Date.UTC(2026, 11, 14);
const workout = (id, date, finishedAt = now) => ({
  id,
  templateId: "upper",
  name: "private template",
  date,
  startedAt: now - 3_600_000,
  finishedAt,
  restTimer: null,
  exercises: [
    {
      exerciseId: "bench",
      name: "Bench press",
      minReps: 6,
      maxReps: 10,
      plannedSets: 2,
      restSeconds: 60,
      notes: "do not expose",
      sets: [
        { id: "first", weight: 50, reps: 8, completed: true, note: "private" },
        { id: "second", weight: 55, reps: 7, completed: true },
        { id: "draft", weight: 60, reps: 5, completed: false },
      ],
    },
  ],
  note: "private workout note",
  weight: 70,
  photo: "private image",
});

async function setup() {
  const hash = await hashReadonlyWorkoutToken(token);
  const grant = {
    ownerUserId: "account-a",
    tokenHash: hash,
    firstDate: "2026-12-01",
    lastDate: "2026-12-31",
    expiresAt: now + 86_400_000,
    revokedAt: null,
  };
  const calls = [];
  const store = {
    async findGrantByHash(value) {
      return value === grant.tokenHash ? grant : null;
    },
    async loadSessions(ownerUserId, firstDate, lastDate) {
      calls.push({ ownerUserId, firstDate, lastDate });
      return [
        { ownerUserId: "account-a", session: workout("allowed", "2026-12-12") },
        { ownerUserId: "account-a", session: workout("unfinished", "2026-12-13", null) },
        { ownerUserId: "account-a", session: workout("outside", "2026-11-30") },
        { ownerUserId: "account-b", session: workout("other-account", "2026-12-12") },
      ];
    },
  };
  const request = (path = "?from=2026-12-01&to=2026-12-31", credential = token, method = "GET") =>
    new Request(`https://local.invalid/workouts${path}`, {
      method,
      headers: credential ? { Authorization: `Bearer ${credential}` } : {},
    });
  return { grant, store, calls, request };
}

test("authorized projection contains only completed sets from the granted account", async () => {
  const { store, calls, request } = await setup();
  const response = await handleReadonlyWorkouts(request(), store, now);
  const responseText = await response.clone().text();
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    items: [
      {
        date: "2026-12-12",
        exercises: [
          {
            name: "Bench press",
            sets: [
              { setNumber: 1, weightKg: 50, reps: 8 },
              { setNumber: 2, weightKg: 55, reps: 7 },
            ],
          },
        ],
      },
    ],
  });
  assert.deepEqual(calls, [
    { ownerUserId: "account-a", firstDate: "2026-12-01", lastDate: "2026-12-31" },
  ]);
  assert.equal(response.headers.get("Cache-Control"), "private, no-store, max-age=0");
  assert.equal(response.headers.get("Vary"), "Authorization");
  assert.ok(!responseText.includes(token));
});

test("missing, unknown, revoked and expired credentials cannot read", async () => {
  const { grant, store, request } = await setup();
  assert.equal((await handleReadonlyWorkouts(request(undefined, null), store, now)).status, 401);
  assert.equal(
    (await handleReadonlyWorkouts(request(undefined, `blw_${"B".repeat(43)}`), store, now)).status,
    403,
  );
  grant.revokedAt = now;
  assert.equal((await handleReadonlyWorkouts(request(), store, now)).status, 403);
  grant.revokedAt = null;
  grant.expiresAt = now;
  assert.equal((await handleReadonlyWorkouts(request(), store, now)).status, 403);
});

test("scope, calendar validity, range limit and caller-supplied owner are rejected", async () => {
  const { store, request, calls } = await setup();
  for (const path of ["?from=2026-11-30&to=2026-12-02", "?from=2026-12-01&to=2027-01-01"])
    assert.equal((await handleReadonlyWorkouts(request(path), store, now)).status, 403);
  for (const path of [
    "?from=2026-02-30&to=2026-03-01",
    "?from=2026-12-31&to=2026-12-01",
    "?from=2026-01-01&to=2026-12-31",
    "?from=2026-12-01&to=2026-12-01&user_id=account-b",
    "?from=2026-12-01&from=2026-12-02&to=2026-12-31",
  ])
    assert.equal((await handleReadonlyWorkouts(request(path), store, now)).status, 400);
  assert.equal(calls.length, 0);
});

test("write methods fail before loading grants or sessions and cannot be cached", async () => {
  const { store, request, calls } = await setup();
  const response = await handleReadonlyWorkouts(request(undefined, token, "POST"), store, now);
  assert.equal(response.status, 405);
  assert.equal(response.headers.get("Allow"), "GET");
  assert.match(response.headers.get("Cache-Control"), /no-store/);
  assert.equal(calls.length, 0);
});

test("backend errors and oversized results fail closed without exposing data", async () => {
  const { store, request } = await setup();
  store.loadSessions = async () => { throw new Error("private health payload"); };
  const failed = await handleReadonlyWorkouts(request(), store, now);
  assert.equal(failed.status, 503);
  assert.ok(!(await failed.text()).includes("private health payload"));
  store.loadSessions = async () => Array.from({ length: 501 }, (_, index) => ({
    ownerUserId: "account-a", session: workout(String(index), "2026-12-12"),
  }));
  const oversized = await handleReadonlyWorkouts(request(), store, now);
  assert.equal(oversized.status, 413);
  assert.match(oversized.headers.get("Cache-Control"), /no-store/);
});
