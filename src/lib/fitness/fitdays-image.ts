import type { BodyMetric, WeightEntry } from "./model.ts";

export const IMAGE_FIELDS: BodyMetric[] = [
  "weight",
  "skeletalMuscleMass",
  "bodyFatPercentage",
  "fatMass",
  "leftArmMuscle",
  "rightArmMuscle",
  "leftLegMuscle",
  "rightLegMuscle",
  "trunkMuscle",
];

export type ImageValues = Partial<Record<BodyMetric, number | null>>;
export type ImageDraft = { measuredAt: string; offsetMinutes: number; values: ImageValues };
export type ImageMatch = { entry: WeightEntry; score: number; differences: BodyMetric[] };

export function parseReportTime(text: string, offsetMinutes: number): string | null {
  const match = text
    .replace(/\s/g, "")
    .match(/(\d{1,2})[/-](\d{1,2})[/-](\d{4})(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if (!match || !Number.isInteger(offsetMinutes) || Math.abs(offsetMinutes) > 840) return null;
  const [, dayText, monthText, yearText, hourText, minuteText, secondText] = match;
  const day = Number(dayText);
  const month = Number(monthText);
  const year = Number(yearText);
  const hour = Number(hourText);
  const minute = Number(minuteText);
  const second = Number(secondText ?? "0");
  const wall = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
  if (
    wall.getUTCFullYear() !== year ||
    wall.getUTCMonth() + 1 !== month ||
    wall.getUTCDate() !== day ||
    wall.getUTCHours() !== hour ||
    wall.getUTCMinutes() !== minute ||
    wall.getUTCSeconds() !== second
  )
    return null;
  return new Date(wall.getTime() - offsetMinutes * 60_000).toISOString();
}

export function parseReportNumber(text: string): number | null {
  const normalized = text.replace(/,/g, ".").replace(/[oO]/g, "0").replace(/[lI|]/g, "1");
  const match = normalized.match(/\d+(?:\.\d+)?/);
  return match ? Number(match[0]) : null;
}

export function validateImageDraft(draft: ImageDraft): string[] {
  const issues: string[] = [];
  if (!Number.isFinite(Date.parse(draft.measuredAt)) || Date.parse(draft.measuredAt) > Date.now())
    issues.push("測量時間無效或在未來");
  const weight = draft.values.weight;
  if (weight == null || weight <= 0 || weight > 500) issues.push("體重需介於 0 與 500 kg 之間");
  for (const field of IMAGE_FIELDS) {
    const value = draft.values[field];
    if (value == null) continue;
    if (!Number.isFinite(value) || value < 0 || value > (field === "bodyFatPercentage" ? 100 : 500))
      issues.push(`${field} 數值超出範圍`);
  }
  if (weight != null) {
    if (draft.values.fatMass != null && draft.values.fatMass > weight)
      issues.push("脂肪量不能大於體重");
    if (draft.values.skeletalMuscleMass != null && draft.values.skeletalMuscleMass > weight)
      issues.push("骨骼肌重不能大於體重");
    if (
      draft.values.fatMass != null &&
      draft.values.bodyFatPercentage != null &&
      Math.abs(draft.values.fatMass - (weight * draft.values.bodyFatPercentage) / 100) >
        Math.max(0.8, weight * 0.025)
    )
      issues.push("脂肪量與體脂率換算差異較大，請核對報告");
  }
  for (const [left, right] of [
    ["leftArmMuscle", "rightArmMuscle"],
    ["leftLegMuscle", "rightLegMuscle"],
  ] as const) {
    const a = draft.values[left];
    const b = draft.values[right];
    if (a != null && b != null && Math.max(a, b) > Math.min(a, b) * 3 && Math.abs(a - b) > 1.5)
      issues.push("左右部位數值差距很大，請核對小數點與左右標示");
  }
  return issues;
}

export function findImageMatches(draft: ImageDraft, entries: WeightEntry[]): ImageMatch[] {
  const time = Date.parse(draft.measuredAt);
  if (!Number.isFinite(time) || draft.values.weight == null) return [];
  return entries
    .flatMap((entry) => {
      if (!entry.measuredAt) return [];
      const seconds = Math.abs(Date.parse(entry.measuredAt) - time) / 1000;
      if (seconds >= 60 || Math.abs(entry.weight - draft.values.weight!) > 0.03) return [];
      const differences: BodyMetric[] = [];
      let supporting = 0;
      for (const field of IMAGE_FIELDS.slice(1, 4)) {
        const incoming = draft.values[field];
        const previous = entry[field];
        if (incoming == null || previous == null) continue;
        const tolerance =
          field === "skeletalMuscleMass" && entry.provenance?.skeletalMuscleMass?.calculated
            ? 0.06
            : 0.11;
        if (Math.abs(incoming - previous) > tolerance) differences.push(field);
        else supporting++;
      }
      return [
        {
          entry,
          differences,
          score: (seconds < 1 ? 5 : 3) + supporting * 2 - differences.length * 3,
        },
      ];
    })
    .sort((a, b) => b.score - a.score);
}

export function mergeImageDraft(
  draft: ImageDraft,
  target?: WeightEntry,
  replaceFields: BodyMetric[] = [],
): WeightEntry {
  const next: WeightEntry = target
    ? { ...target, provenance: { ...target.provenance } }
    : {
        id: crypto.randomUUID(),
        date: "",
        measuredAt: draft.measuredAt,
        measurementOffsetMinutes: draft.offsetMinutes,
        weight: draft.values.weight!,
        note: "",
        source: "fitdays_image",
        provenance: {},
      };
  if (target?.source === "fitdays_excel" && target.measuredAt?.endsWith(":00.000Z")) {
    next.measuredAt = draft.measuredAt;
    next.measurementOffsetMinutes = draft.offsetMinutes;
  }
  const wall = new Date(Date.parse(draft.measuredAt) + draft.offsetMinutes * 60_000);
  next.date = `${wall.getUTCFullYear()}-${String(wall.getUTCMonth() + 1).padStart(2, "0")}-${String(wall.getUTCDate()).padStart(2, "0")}`;
  for (const field of IMAGE_FIELDS) {
    const value = draft.values[field];
    if (
      value == null ||
      (target &&
        target[field] != null &&
        !replaceFields.includes(field) &&
        !(field === "skeletalMuscleMass" && target.provenance?.skeletalMuscleMass?.calculated))
    )
      continue;
    next[field] = value;
    next.provenance![field] = { source: "fitdays_image", calculated: false };
  }
  return next;
}
