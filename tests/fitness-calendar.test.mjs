import assert from "node:assert/strict";
import { test } from "node:test";
import { measurementKind, measurementsByDate } from "../src/lib/fitness/measurement-calendar.ts";

test("calendar classifies weight, partial and complete composition without duplicating records", () => {
  const base = { date: "2026-11-26", weight: 58.65, note: "" };
  const weight = { ...base, id: "weight", measuredAt: "2026-11-26T12:53:00Z" };
  const partial = { ...base, id: "partial", bodyFatPercentage: 10.4 };
  const complete = {
    ...partial,
    id: "complete",
    skeletalMuscleMass: 29.5,
    fatMass: 6.1,
    leftArmMuscle: 2.9,
    rightArmMuscle: 3,
    leftLegMuscle: 8.5,
    rightLegMuscle: 8.5,
    trunkMuscle: 22.8,
  };
  assert.equal(measurementKind(weight), "weight");
  assert.equal(measurementKind(partial), "composition");
  assert.equal(measurementKind(complete), "complete");
  const byDate = measurementsByDate([weight, partial, complete]);
  assert.equal(byDate.get("2026-11-26")?.length, 3);
  assert.equal(byDate.size, 1);
  assert.equal(byDate.get("2026-11-25"), undefined);
  const afterDelete = measurementsByDate([weight, complete]);
  assert.equal(afterDelete.get("2026-11-26")?.length, 2);
  const afterEdit = measurementsByDate([{ ...weight, date: "2026-11-27" }, complete]);
  assert.equal(afterEdit.get("2026-11-27")?.[0]?.id, "weight");
  assert.equal(afterEdit.get("2026-11-26")?.length, 1);
});

test("calendar uses the confirmed measurement date across UTC midnight", () => {
  const imported = {
    id: "late",
    date: "2026-11-26",
    measuredAt: "2026-11-25T16:30:00.000Z",
    measurementOffsetMinutes: 480,
    weight: 58.65,
    note: "",
    bodyFatPercentage: 10.4,
  };
  assert.equal(measurementsByDate([imported]).get("2026-11-26")?.[0], imported);
  assert.equal(measurementsByDate([imported]).get("2026-11-25"), undefined);
});
import {
  completedCounts,
  completedSessions,
  groupColor,
  monthDays,
  sessionsOnDate,
} from "../src/lib/fitness/calendar.ts";

const session = (id, date, startedAt, finishedAt, templateId = "upper") => ({
  id,
  date,
  startedAt,
  finishedAt,
  templateId,
  name: templateId,
  exercises: [
    {
      exerciseId: "squat",
      name: "Squat",
      sets: [
        { id: `${id}-1`, weight: 50, reps: 8, completed: true },
        { id: `${id}-2`, weight: 55, reps: 8, completed: false },
      ],
    },
  ],
});

test("empty, single and multiple sessions on a local calendar date", () => {
  const sessions = [
    session("a", "2026-12-09", 10, 20),
    session("b", "2026-12-09", 30, 40, "legs"),
    session("draft", "2026-12-09", 50, null),
  ];
  assert.equal(sessionsOnDate(sessions, "2026-12-08").length, 0);
  assert.deepEqual(
    sessionsOnDate(sessions.slice(0, 1), "2026-12-09").map((s) => s.id),
    ["a"],
  );
  assert.deepEqual(
    sessionsOnDate(sessions, "2026-12-09").map((s) => s.id),
    ["a", "b"],
  );
  assert.equal(completedSessions(sessions).length, 2);
  assert.deepEqual(completedCounts(sessions[0]), { exercises: 1, sets: 1 });
  assert.notEqual(groupColor("upper", ["upper", "legs"]), groupColor("legs", ["upper", "legs"]));
});

test("months and years roll over without UTC date conversion", () => {
  const december = monthDays(2026, 11).filter(Boolean);
  const january = monthDays(2027, 0).filter(Boolean);
  assert.equal(december[0], "2026-12-01");
  assert.equal(december.at(-1), "2026-12-31");
  assert.equal(january[0], "2027-01-01");
  assert.equal(january.at(-1), "2027-01-31");
  const overnight = session(
    "overnight",
    "2026-12-31",
    new Date("2026-12-31T23:55:00+08:00").getTime(),
    new Date("2027-01-01T00:10:00+08:00").getTime(),
  );
  assert.equal(sessionsOnDate([overnight], "2026-12-31").length, 1);
  assert.equal(sessionsOnDate([overnight], "2027-01-01").length, 0);
});

test("editing or removing a session changes the derived calendar immediately", () => {
  const original = session("a", "2026-12-09", 10, 20);
  assert.equal(sessionsOnDate([original], "2026-12-09").length, 1);
  assert.equal(sessionsOnDate([{ ...original, date: "2026-12-10" }], "2026-12-09").length, 0);
  assert.equal(sessionsOnDate([], "2026-12-09").length, 0);
});
