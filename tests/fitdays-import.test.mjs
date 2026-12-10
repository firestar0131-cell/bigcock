import assert from "node:assert/strict";
import { test } from "node:test";
import {
  parseFitdaysNumber,
  parseFitdaysSheet,
  parseFitdaysTime,
} from "../src/lib/fitness/fitdays.ts";
import { parseCsv, readFitdaysFile } from "../src/lib/fitness/fitdays-file.ts";
import { planFitdaysImport } from "../src/lib/fitness/fitdays-merge.ts";
import { emptyFitness, weeklyTrend } from "../src/lib/fitness/model.ts";
import { fitnessSchema } from "../src/lib/fitness/storage.ts";
import { measurementsInRange, metricSummary } from "../src/lib/fitness/body-trends.ts";
import { sevenDayWeightAverage } from "../src/lib/fitness/body-trends.ts";
import { measurementInputValue, measurementLabel } from "../src/lib/fitness/body-composition.ts";

const header = ["匯出時間", "肌肉量", "時間", "體重", "骨骼肌率", "體脂率", "脂肪量"];
const row = (time, weight, skeletal = "--", fat = "--", fatMass = "--") => [
  "2026-12-10",
  "49.0kg",
  time,
  weight,
  skeletal,
  fat,
  fatMass,
];
const parse = (rows) => parseFitdaysSheet([header, ...rows], "Sheet1", 480);

test("actual Fitdays header names map by meaning, not position or export time", () => {
  const result = parse([row("26/11/2026 20:53", "58.65kg", "50.3%", "10.4%", "6.1kg")]);
  const entry = result.rows[0].entry;
  assert.equal(entry.measuredAt, "2026-11-26T12:53:00.000Z");
  assert.equal(entry.date, "2026-11-26");
  assert.equal(entry.skeletalMusclePercentage, 50.3);
  assert.ok(Math.abs(entry.skeletalMuscleMass - 29.50095) < 1e-9);
  assert.equal(entry.provenance.skeletalMuscleMass.calculated, true);
  assert.equal(entry.provenance.skeletalMusclePercentage.calculated, false);
  assert.notEqual(entry.skeletalMuscleMass, 49);
});

test("unsupported file type is rejected before parsing", async () => {
  await assert.rejects(readFitdaysFile(new File(["not a workbook"], "wrong.txt"), 480));
});

test("direct skeletal muscle mass wins over a calculated value", () => {
  const result = parseFitdaysSheet(
    [
      ["時間", "體重", "骨骼肌率", "骨骼肌重", "去脂體重"],
      ["26/11/2026 20:53", "58.65kg", "50.3%", "29.4kg", "52.5kg"],
    ],
    "Sheet1",
    480,
  );
  assert.equal(result.rows[0].entry.skeletalMuscleMass, 29.4);
  assert.equal(result.rows[0].entry.provenance.skeletalMuscleMass.calculated, false);
});

test("measurement date and edit time retain confirmed timezone across UTC midnight", () => {
  const parsed = parse([row("01/01/2020 00:30", "60kg")]);
  const entry = parsed.rows[0].entry;
  assert.equal(entry.measuredAt, "2019-12-31T16:30:00.000Z");
  assert.equal(entry.date, "2020-01-01");
  assert.equal(entry.measurementOffsetMinutes, 480);
  assert.equal(measurementLabel(entry), "2020-01-01 00:30 UTC+08:00");
  assert.equal(measurementInputValue(entry), "2020-01-01T00:30");
  assert.equal(
    sevenDayWeightAverage([entry], new Date("2020-01-02T00:00:00Z"))[0].date,
    "2020-01-01",
  );
});

test("missing markers, numeric percentages, Excel dates, CSV and invalid rows", () => {
  assert.equal(parseFitdaysNumber("- -"), null);
  assert.equal(parseFitdaysNumber("--"), null);
  assert.equal(parseFitdaysNumber(0.503, true), 50.3);
  assert.equal(
    parseFitdaysTime(new Date("2026-11-26T20:53:00.000Z"), 480).measuredAt,
    "2026-11-26T12:53:00.000Z",
  );
  assert.equal(parseFitdaysTime(46352.5, 480)?.measuredAt.length, 24);
  assert.deepEqual(parseCsv('時間,體重\n"26/11/2026 20:53","58.65kg"\n')[1], [
    "26/11/2026 20:53",
    "58.65kg",
  ]);
  const parsed = parse([
    row("26/11/2026 10:10", "58.50kg"),
    row("bad", "59kg"),
    row("27/11/2026 10:10", "--"),
  ]);
  assert.equal(parsed.rows.length, 1);
  assert.equal(parsed.rows[0].entry.bodyFatPercentage, null);
  assert.equal(parsed.invalid.length, 2);
  assert.throws(() =>
    parseFitdaysSheet(
      [
        ["匯出時間", "體重"],
        ["2026-12-10", "60kg"],
      ],
      "bad",
      480,
    ),
  );
});

test("first and repeated import, overlapping files and same-day different times", () => {
  const first = parse([
    row("26/11/2026 20:53", "58.65kg", "50.3%"),
    row("26/11/2026 20:53", "58.65kg", "50.3%"),
    row("26/11/2026 10:10", "58.50kg"),
  ]);
  const plan = planFitdaysImport(first, []);
  assert.equal(plan.totalRows, 3);
  assert.equal(plan.internalDuplicates, 1);
  assert.equal(plan.newCount, 2);
  const repeat = planFitdaysImport(first, plan.nextWeights);
  assert.equal(repeat.newCount, 0);
  assert.equal(repeat.existingCount, 2);
  const overlap = parse([
    row("26/11/2026 20:53", "58.65kg", "50.3%"),
    row("27/11/2026 20:53", "59kg"),
  ]);
  const next = planFitdaysImport(overlap, plan.nextWeights);
  assert.equal(next.existingCount, 1);
  assert.equal(next.newCount, 1);
  const saved = fitnessSchema.parse({ ...emptyFitness(), weights: next.nextWeights });
  assert.equal(weeklyTrend(saved.weights).length, 1);
  const recent = measurementsInRange(saved.weights, "ALL", new Date("2026-12-31T00:00:00Z"));
  assert.equal(metricSummary(recent, "weight").count, 3);
  assert.equal(metricSummary(recent, "skeletalMuscleMass").count, 1);
});

test("supplement does not erase existing limb values or overwrite valid values with null", () => {
  const incoming = parse([row("26/11/2026 20:53", "58.65kg", "50.3%", "10.4%", "6.1kg")]);
  const original = {
    ...incoming.rows[0].entry,
    id: "old",
    bodyFatPercentage: null,
    fatMass: null,
    skeletalMuscleMass: null,
    skeletalMusclePercentage: null,
    leftArmMuscle: 2.3,
    source: "manual",
    provenance: {},
  };
  const plan = planFitdaysImport(incoming, [original]);
  assert.equal(plan.updateCount, 1);
  assert.equal(plan.nextWeights[0].leftArmMuscle, 2.3);
  assert.equal(plan.nextWeights[0].bodyFatPercentage, 10.4);
  assert.equal(plan.nextWeights[0].provenance.skeletalMuscleMass.calculated, true);
  assert.equal(plan.nextWeights[0].source, "manual");
});

test("same-time conflict requires a decision before any write", () => {
  const incoming = parse([row("26/11/2026 20:53", "59kg")]);
  const existing = { ...incoming.rows[0].entry, id: "old", weight: 58.65 };
  const unresolved = planFitdaysImport(incoming, [existing]);
  assert.equal(unresolved.conflictCount, 1);
  assert.equal(unresolved.unresolvedCount, 1);
  assert.equal(unresolved.nextWeights[0].weight, 58.65);
  const keep = planFitdaysImport(incoming, [existing], { 2: "keep_existing" });
  assert.equal(keep.nextWeights[0].weight, 58.65);
  const replace = planFitdaysImport(incoming, [existing], { 2: "use_excel" });
  assert.equal(replace.nextWeights[0].weight, 59);
  const both = planFitdaysImport(incoming, [existing], { 2: "keep_both" });
  assert.equal(both.nextWeights.length, 2);
});

test("date-only manual match is ambiguous, never silently merged", () => {
  const incoming = parse([row("26/11/2026 20:53", "58.65kg", "50.3%")]);
  const manual = { id: "old", date: "2026-11-26", weight: 58.65, note: "manual" };
  const unresolved = planFitdaysImport(incoming, [manual]);
  assert.equal(unresolved.conflictCount, 1);
  assert.equal(unresolved.items[0].conflictKind, "manual_date");
  assert.equal(unresolved.nextWeights.length, 1);
  const merge = planFitdaysImport(incoming, [manual], { 2: "merge_manual" });
  assert.equal(merge.nextWeights.length, 1);
  assert.equal(merge.nextWeights[0].measuredAt, incoming.rows[0].entry.measuredAt);
  assert.equal(merge.nextWeights[0].note, "manual");
});

test("file-internal same-time different values require explicit resolution", () => {
  const parsed = parse([row("26/11/2026 20:53", "58kg"), row("26/11/2026 20:53", "59kg")]);
  const plan = planFitdaysImport(parsed, []);
  assert.equal(plan.internalDuplicates, 0);
  assert.equal(plan.conflictCount, 2);
  assert.equal(plan.unresolvedCount, 2);
  const resolved = planFitdaysImport(parsed, [], { 2: "keep_both", 3: "keep_both" });
  assert.equal(resolved.nextWeights.length, 2);
  const repeated = planFitdaysImport(parsed, resolved.nextWeights);
  assert.equal(repeated.existingCount, 2);
  assert.equal(repeated.unresolvedCount, 0);
});
