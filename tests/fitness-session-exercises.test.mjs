import assert from "node:assert/strict";
import { test } from "node:test";
import {
  emptyFitness,
  exerciseHistory,
  previousExercise,
  startWorkout,
} from "../src/lib/fitness/model.ts";
import { fitnessSchema } from "../src/lib/fitness/storage.ts";
import { completedCounts, sessionsOnDate } from "../src/lib/fitness/calendar.ts";
import {
  addExistingExercises,
  exerciseDefaults,
  hasExerciseData,
  removeTemporaryExercise,
  uniqueLibraryExercises,
} from "../src/lib/fitness/session-exercises.ts";

test("adds multiple existing exercises across groups without changing the template or current input", () => {
  const data = emptyFitness();
  const template = data.templates.find((item) => item.id === "legs");
  const draft = startWorkout(template);
  draft.exercises[0].sets[0].weight = 60;
  draft.exercises[0].sets[0].reps = 8;
  draft.exercises[0].sets[0].completed = true;
  draft.restTimer = {
    exerciseId: "squat",
    exerciseName: "Squat",
    durationSeconds: 180,
    endsAt: Date.now() + 180000,
  };
  const before = structuredClone(draft);
  const templatesBefore = structuredClone(data.templates);
  const next = addExistingExercises(
    draft,
    ["bench-press", "lat-pulldown"],
    data.exerciseLibrary,
    data.templates,
  );
  assert.equal(next.exercises.length, before.exercises.length + 2);
  assert.deepEqual(next.exercises.slice(0, before.exercises.length), before.exercises);
  assert.equal(next.startedAt, before.startedAt);
  assert.deepEqual(next.restTimer, before.restTimer);
  assert.deepEqual(data.templates, templatesBefore);
  for (const item of next.exercises.slice(-2)) {
    assert.equal(item.temporary, true);
    assert.ok(item.sets.every((set) => !set.completed && set.weight === null && set.reps === null));
  }
  assert.equal(
    next.exercises.at(-2).plannedSets,
    data.templates
      .find((item) => item.id === "chest")
      .exercises.find((item) => item.id === "bench-press").sets,
  );
  assert.deepEqual(
    addExistingExercises(
      next,
      ["bench-press", "squat", "bench-press"],
      data.exerciseLibrary,
      data.templates,
    ),
    next,
  );
});

test("group defaults, library-only fallback and repeated library IDs", () => {
  const data = emptyFitness();
  const library = uniqueLibraryExercises(data.exerciseLibrary);
  assert.equal(new Set(library.map((item) => item.id)).size, library.length);
  const bench = library.find((item) => item.id === "bench-press");
  assert.equal(exerciseDefaults(bench, data.templates, "upper").plannedSets, 3);
  assert.equal(exerciseDefaults(bench, data.templates, "chest").plannedSets, 4);
  const custom = {
    id: "custom-only",
    name: "Custom",
    minReps: 8,
    maxReps: 12,
    restSeconds: 75,
    notes: "",
  };
  const session = addExistingExercises(
    startWorkout(data.templates[0]),
    [custom.id],
    [...library, custom],
    data.templates,
  );
  assert.equal(session.exercises.at(-1).plannedSets, 3);
  assert.equal(session.exercises.at(-1).restSeconds, 75);
});

test("temporary movements persist through reload and can be removed without changing historical data", () => {
  const data = emptyFitness();
  const original = startWorkout(data.templates[0]);
  const added = addExistingExercises(
    original,
    ["bench-press"],
    data.exerciseLibrary,
    data.templates,
  );
  data.draft = added;
  const restored = fitnessSchema.parse(JSON.parse(JSON.stringify(data)));
  assert.equal(restored.draft.exercises.at(-1).temporary, true);
  assert.equal(hasExerciseData(restored.draft.exercises.at(-1)), false);
  const withData = structuredClone(restored.draft);
  withData.exercises.at(-1).sets[0].weight = 40;
  assert.equal(hasExerciseData(withData.exercises.at(-1)), true);
  const removed = removeTemporaryExercise(withData, "bench-press");
  assert.deepEqual(removed.exercises, original.exercises);
  assert.deepEqual(removeTemporaryExercise(removed, original.exercises[0].exerciseId), removed);
  assert.equal(withData.exercises.at(-1).sets[0].weight, 40);
});

test("finished temporary exercise feeds history, previous result and Phase 1 calendar", () => {
  const data = emptyFitness();
  const draft = addExistingExercises(
    startWorkout(data.templates[0]),
    ["bench-press"],
    data.exerciseLibrary,
    data.templates,
  );
  const added = draft.exercises.at(-1);
  added.sets[0] = { ...added.sets[0], weight: 40, reps: 8, completed: true };
  const finished = { ...draft, finishedAt: draft.startedAt + 60000 };
  data.sessions = [finished];
  assert.equal(exerciseHistory(data.sessions, "bench-press").length, 1);
  const nextSession = {
    ...startWorkout(data.templates[1]),
    startedAt: finished.startedAt + 120000,
  };
  assert.equal(
    previousExercise(data.sessions, nextSession, "bench-press")?.exercise.sets[0].weight,
    40,
  );
  assert.equal(sessionsOnDate(data.sessions, finished.date)[0].id, finished.id);
  assert.equal(completedCounts(finished).sets, 1);
});
