import type { WeightEntry } from "./model.ts";

const compositionFields = [
  "skeletalMuscleMass",
  "bodyFatPercentage",
  "fatMass",
  "leftArmMuscle",
  "rightArmMuscle",
  "leftLegMuscle",
  "rightLegMuscle",
  "trunkMuscle",
] as const;

export function measurementKind(entry: WeightEntry): "weight" | "composition" | "complete" {
  const count = compositionFields.filter(
    (field) => typeof entry[field] === "number" && Number.isFinite(entry[field]),
  ).length;
  if (count === compositionFields.length) return "complete";
  return count > 0 || entry.skeletalMusclePercentage != null ? "composition" : "weight";
}

export function measurementsByDate(entries: WeightEntry[]): Map<string, WeightEntry[]> {
  const result = new Map<string, WeightEntry[]>();
  for (const entry of entries) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(entry.date)) continue;
    const day = result.get(entry.date) ?? [];
    day.push(entry);
    result.set(entry.date, day);
  }
  for (const day of result.values())
    day.sort((a, b) => (a.measuredAt ?? "").localeCompare(b.measuredAt ?? ""));
  return result;
}
