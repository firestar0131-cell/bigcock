import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { createWorker } from "tesseract.js";
import {
  findImageMatches,
  mergeImageDraft,
  parseReportNumber,
  parseReportTime,
  validateImageDraft,
} from "../src/lib/fitness/fitdays-image.ts";
import { parseFitdaysSheet } from "../src/lib/fitness/fitdays.ts";
import { planFitdaysImport } from "../src/lib/fitness/fitdays-merge.ts";
import { recognizeFitdaysReport } from "../src/lib/fitness/fitdays-ocr.ts";

test("bundled OCR language loads without a warm cache", async () => {
  const worker = await createWorker("eng", 1, {
    corePath: fileURLToPath(new URL("../public/ocr/", import.meta.url)),
    langPath: fileURLToPath(new URL("../public/ocr/", import.meta.url)),
    cacheMethod: "none",
  });
  await worker.terminate();
});

const image = {
  measuredAt: "2025-03-17T00:14:42.000Z",
  offsetMinutes: 480,
  values: {
    weight: 72.4,
    skeletalMuscleMass: 31.7,
    bodyFatPercentage: 17.4,
    fatMass: 12.6,
    leftArmMuscle: 2.4,
    rightArmMuscle: 2.5,
    leftLegMuscle: 7.6,
    rightLegMuscle: 7.6,
    trunkMuscle: 20.1,
  },
};
const excel = () =>
  parseFitdaysSheet(
    [
      ["時間", "體重", "骨骼肌率", "體脂率", "脂肪量"],
      ["17/03/2025 08:14", "72.4 kg", "43.8%", "17.4%", "12.6 kg"],
    ],
    "Sheet1",
    480,
  );

test("report values and second-precision wall time parse without using segment fat", () => {
  assert.equal(parseReportTime("測試時間:17/03/2025 08:14:42", 480), image.measuredAt);
  assert.equal(parseReportNumber("2.4 kg"), 2.4);
  assert.equal(parseReportNumber("17.4%"), 17.4);
  assert.deepEqual(validateImageDraft(image), []);
  assert.equal(parseReportTime("31/02/2025 08:14:42", 480), null);
});

test("unsupported report format is rejected before image decoding", async () => {
  await assert.rejects(
    recognizeFitdaysReport(
      new File(["invalid"], "not-a-report.txt", { type: "text/plain" }),
      480,
      () => {},
    ),
    /PNG 或 JPEG/,
  );
});

test("Excel first: image matches same minute, fills five muscles, and preserves provenance", () => {
  const existing = excel().rows[0].entry;
  assert.equal(findImageMatches(image, [existing]).length, 1);
  const merged = mergeImageDraft(image, existing);
  assert.equal(merged.id, existing.id);
  assert.equal(merged.measuredAt, image.measuredAt);
  assert.equal(merged.leftArmMuscle, 2.4);
  assert.equal(merged.rightArmMuscle, 2.5);
  assert.equal(merged.trunkMuscle, 20.1);
  assert.equal(merged.skeletalMuscleMass, 31.7);
  assert.deepEqual(merged.provenance.skeletalMuscleMass, {
    source: "fitdays_image",
    calculated: false,
  });
  assert.deepEqual(merged.provenance.skeletalMusclePercentage, {
    source: "fitdays_excel",
    calculated: false,
  });
  const again = planFitdaysImport(excel(), [merged]);
  assert.equal(again.conflictCount, 1);
  assert.equal(again.items[0].conflictKind, "minute_precision");
});

test("image first: Excel requires explicit merge and cannot replace directly measured muscle", () => {
  const first = mergeImageDraft(image);
  const planned = planFitdaysImport(excel(), [first]);
  assert.equal(planned.unresolvedCount, 1);
  assert.equal(planned.newCount, 0);
  const decided = planFitdaysImport(excel(), [first], { 2: `merge:${first.id}` });
  assert.equal(decided.newCount, 0);
  assert.equal(decided.updateCount, 1);
  assert.equal(decided.nextWeights[0].skeletalMuscleMass, 31.7);
  assert.equal(decided.nextWeights[0].skeletalMusclePercentage, 43.8);
  assert.equal(decided.nextWeights[0].leftArmMuscle, 2.4);
});

test("conflicts and invalid values stay visible for human review", () => {
  const first = mergeImageDraft(image);
  const changed = { ...image, values: { ...image.values, fatMass: 14.5 } };
  assert.deepEqual(findImageMatches(changed, [first])[0].differences, ["fatMass"]);
  assert.ok(validateImageDraft({ ...image, values: { ...image.values, fatMass: 90 } }).length);
  assert.ok(
    validateImageDraft({ ...image, values: { ...image.values, leftArmMuscle: 24 } }).some((issue) =>
      issue.includes("小數點"),
    ),
  );
  assert.equal(
    findImageMatches({ ...image, measuredAt: "2025-03-17T00:24:42.000Z" }, [first]).length,
    0,
  );
});
