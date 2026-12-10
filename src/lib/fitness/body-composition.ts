import type { BodyMetric, WeightEntry } from "./model.ts";

export const METRICS: { key: BodyMetric; label: string; unit: string; digits: number }[] = [
  { key: "weight", label: "體重", unit: "kg", digits: 2 },
  { key: "skeletalMuscleMass", label: "骨骼肌重", unit: "kg", digits: 1 },
  { key: "bodyFatPercentage", label: "體脂率", unit: "%", digits: 1 },
  { key: "fatMass", label: "脂肪量", unit: "kg", digits: 1 },
  { key: "leftArmMuscle", label: "左手肌肉量", unit: "kg", digits: 1 },
  { key: "rightArmMuscle", label: "右手肌肉量", unit: "kg", digits: 1 },
  { key: "leftLegMuscle", label: "左腿肌肉量", unit: "kg", digits: 1 },
  { key: "rightLegMuscle", label: "右腿肌肉量", unit: "kg", digits: 1 },
  { key: "trunkMuscle", label: "軀幹肌肉量", unit: "kg", digits: 1 },
];
export const LIMBS = METRICS.slice(4).map((metric) => metric.key);
export function measurementTime(entry: WeightEntry): number {
  return entry.measuredAt
    ? new Date(entry.measuredAt).getTime()
    : new Date(`${entry.date}T12:00:00`).getTime();
}
export function measurementLabel(entry: WeightEntry): string {
  if (entry.measuredAt && entry.measurementOffsetMinutes !== undefined) {
    const wall = new Date(
      new Date(entry.measuredAt).getTime() + entry.measurementOffsetMinutes * 60000,
    );
    const absolute = Math.abs(entry.measurementOffsetMinutes);
    const offset = `${entry.measurementOffsetMinutes >= 0 ? "+" : "-"}${String(Math.floor(absolute / 60)).padStart(2, "0")}:${String(absolute % 60).padStart(2, "0")}`;
    return `${wall.toISOString().slice(0, 10)} ${wall.toISOString().slice(11, 16)} UTC${offset}`;
  }
  return entry.measuredAt
    ? new Intl.DateTimeFormat("zh-TW", {
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      }).format(new Date(entry.measuredAt))
    : entry.date;
}
export function measurementInputValue(entry: WeightEntry): string {
  if (entry.measuredAt && entry.measurementOffsetMinutes !== undefined)
    return new Date(new Date(entry.measuredAt).getTime() + entry.measurementOffsetMinutes * 60000)
      .toISOString()
      .slice(0, 16);
  return entry.measuredAt
    ? new Date(entry.measuredAt).toLocaleString("sv-SE").replace(" ", "T").slice(0, 16)
    : `${entry.date}T12:00`;
}
export function latestForMetric(entries: WeightEntry[], metric: BodyMetric) {
  return entries
    .filter((entry) => typeof entry[metric] === "number" && Number.isFinite(entry[metric]))
    .sort((a, b) => measurementTime(b) - measurementTime(a));
}
export function latestCompleteLimbs(entries: WeightEntry[]) {
  return (
    [...entries]
      .filter((entry) =>
        LIMBS.every(
          (metric) => typeof entry[metric] === "number" && Number.isFinite(entry[metric]),
        ),
      )
      .sort((a, b) => measurementTime(b) - measurementTime(a))[0] ?? null
  );
}
export function formatMetric(value: number | null | undefined, digits: number, unit: string) {
  return value == null ? "尚未測量" : `${value.toFixed(digits)} ${unit}`;
}
