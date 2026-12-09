import assert from "node:assert/strict";
import { test } from "node:test";
import { fitnessSchema } from "../src/lib/fitness/storage.ts";
import { emptyFitness } from "../src/lib/fitness/model.ts";
import {
  latestCompleteLimbs,
  latestForMetric,
  formatMetric,
} from "../src/lib/fitness/body-composition.ts";

const legacy = { id: "old", date: "2026-12-01", weight: 60, note: "" };
const partial = {
  id: "partial",
  date: "2026-12-02",
  measuredAt: "2026-12-02T01:30:00+08:00",
  weight: 61,
  note: "",
  skeletalMuscleMass: 28.5,
  bodyFatPercentage: 19.3,
  source: "manual",
  provenance: { weight: { source: "manual", calculated: false } },
};
const complete = {
  ...partial,
  id: "complete",
  date: "2026-12-03",
  measuredAt: "2026-12-03T23:40:00+08:00",
  leftArmMuscle: 2.1,
  rightArmMuscle: 2.2,
  leftLegMuscle: 8.1,
  rightLegMuscle: 8.0,
  trunkMuscle: 22.4,
};

test("old weight records and partial measurements remain readable", () => {
  const data = fitnessSchema.parse({ ...emptyFitness(), weights: [legacy, partial] });
  assert.equal(data.weights[0].weight, 60);
  assert.equal(data.weights[0].skeletalMuscleMass, undefined);
  assert.equal(latestForMetric(data.weights, "skeletalMuscleMass")[0].id, "partial");
  assert.equal(formatMetric(data.weights[0].fatMass, 1, "kg"), "尚未測量");
});

test("five part figure uses only one complete measurement", () => {
  const entries = [legacy, partial, complete];
  assert.equal(latestCompleteLimbs(entries).id, "complete");
  assert.equal(latestCompleteLimbs([partial]), null);
});

test("zero-filled missing values and invalid source are rejected", () => {
  assert.throws(() =>
    fitnessSchema.parse({ ...emptyFitness(), weights: [{ ...partial, leftArmMuscle: 0 }] }),
  );
  assert.throws(() =>
    fitnessSchema.parse({ ...emptyFitness(), weights: [{ ...partial, source: "unknown" }] }),
  );
});
