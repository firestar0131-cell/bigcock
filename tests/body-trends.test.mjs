import assert from "node:assert/strict";
import { test } from "node:test";
import { localDate } from "../src/lib/fitness/model.ts";
import {
  axisDomain,
  compareMeasurements,
  measurementsInRange,
  metricSummary,
  rangeStart,
  sevenDayWeightAverage,
  validMetric,
} from "../src/lib/fitness/body-trends.ts";

function record(id, year, month, day, hour, weight, extras = {}) {
  const at = new Date(year, month - 1, day, hour);
  return { id, date: localDate(at), measuredAt: at.toISOString(), weight, note: "", ...extras };
}

test("empty and single measurement never invent change or averages", () => {
  assert.equal(metricSummary([], "weight").change, null);
  assert.deepEqual(sevenDayWeightAverage([]), []);
  const one = record("one", 2026, 12, 1, 8, 60);
  assert.equal(metricSummary([one], "weight").count, 1);
  assert.equal(metricSummary([one], "weight").change, null);
  assert.equal(sevenDayWeightAverage([one], new Date(2026, 11, 2))[0].average, 60);
});

test("seven calendar day average uses daily means and ignores missing days", () => {
  const entries = [
    record("a", 2026, 11, 30, 8, 60),
    record("b", 2026, 11, 30, 20, 64),
    record("c", 2026, 12, 2, 8, 66),
    record("d", 2026, 12, 8, 8, 70),
  ];
  const result = sevenDayWeightAverage(entries, new Date(2026, 11, 9));
  assert.deepEqual(
    result.map((point) => point.daysMeasured),
    [1, 2, 2],
  );
  assert.deepEqual(
    result.map((point) => point.average),
    [62, 64, 68],
  );
  assert.equal(result[0].timestamp, new Date(2026, 10, 30, 20).getTime());
  assert.equal(result[2].date, "2026-12-08");
});

test("real measurement timestamps remain uneven and same-day entries distinct", () => {
  const entries = [
    record("late", 2026, 12, 2, 20, 61),
    record("early", 2026, 12, 2, 8, 60),
    record("next", 2026, 12, 9, 8, 62),
  ];
  const ordered = measurementsInRange(entries, "ALL", new Date(2026, 11, 10));
  assert.deepEqual(
    ordered.map((entry) => entry.id),
    ["early", "late", "next"],
  );
  assert.equal(
    new Date(ordered[2].measuredAt).getTime() - new Date(ordered[1].measuredAt).getTime(),
    6.5 * 86400000,
  );
});

test("range crosses months and years without losing valid records", () => {
  const now = new Date(2027, 0, 15, 12);
  assert.equal(localDate(new Date(rangeStart("1M", now))), "2026-12-15");
  const entries = [
    record("before", 2026, 12, 14, 8, 60),
    record("inside", 2026, 12, 15, 8, 61),
    record("today", 2027, 1, 15, 8, 62),
  ];
  assert.deepEqual(
    measurementsInRange(entries, "1M", now).map((entry) => entry.id),
    ["inside", "today"],
  );
  assert.equal(measurementsInRange(entries, "ALL", now).length, 3);
});

test("left and right metrics count separately; missing comparison fields stay missing", () => {
  const start = record("start", 2026, 12, 1, 8, 60, { leftArmMuscle: 2.1, bodyFatPercentage: 20 });
  const end = record("end", 2026, 12, 8, 8, 62, { rightArmMuscle: 2.4, bodyFatPercentage: 18 });
  assert.equal(metricSummary([start, end], "leftArmMuscle").count, 1);
  assert.equal(metricSummary([start, end], "leftArmMuscle").change, null);
  assert.equal(metricSummary([start, end], "bodyFatPercentage").change, -2);
  const rows = compareMeasurements(start, end, [
    "weight",
    "leftArmMuscle",
    "rightArmMuscle",
    "bodyFatPercentage",
  ]);
  assert.deepEqual(
    rows.map((row) => row.difference),
    [2, null, null, -2],
  );
  assert.equal(validMetric({ ...start, fatMass: null }, "fatMass"), null);
});

test("axis keeps a useful span for tiny fluctuations", () => {
  const [low, high] = axisDomain([60, 60.05], 4);
  assert.ok(high - low >= 4);
  assert.ok(low <= 60 && high >= 60.05);
});
