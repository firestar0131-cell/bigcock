import { subMonths } from "date-fns";
import { localDate, type BodyMetric, type WeightEntry } from "./model.ts";
import { measurementTime } from "./body-composition.ts";

export type TrendRange = "1M" | "3M" | "6M" | "ALL";
export type TrendKind =
  | "weight"
  | "skeletalMuscleMass"
  | "bodyFatPercentage"
  | "fatMass"
  | "arms"
  | "legs"
  | "trunkMuscle";

export const TREND_OPTIONS: {
  key: TrendKind;
  label: string;
  metrics: BodyMetric[];
  minSpan: number;
}[] = [
  { key: "weight", label: "體重", metrics: ["weight"], minSpan: 4 },
  { key: "skeletalMuscleMass", label: "骨骼肌重", metrics: ["skeletalMuscleMass"], minSpan: 2 },
  { key: "bodyFatPercentage", label: "體脂率", metrics: ["bodyFatPercentage"], minSpan: 4 },
  { key: "fatMass", label: "脂肪量", metrics: ["fatMass"], minSpan: 2 },
  { key: "arms", label: "左右上肢", metrics: ["leftArmMuscle", "rightArmMuscle"], minSpan: 1 },
  { key: "legs", label: "左右下肢", metrics: ["leftLegMuscle", "rightLegMuscle"], minSpan: 2 },
  { key: "trunkMuscle", label: "軀幹肌肉量", metrics: ["trunkMuscle"], minSpan: 2 },
];

export function rangeStart(range: TrendRange, now = new Date()): number {
  if (range === "ALL") return -Infinity;
  const months = range === "1M" ? 1 : range === "3M" ? 3 : 6;
  const first = subMonths(now, months);
  return new Date(first.getFullYear(), first.getMonth(), first.getDate()).getTime();
}

export function validMetric(entry: WeightEntry, metric: BodyMetric): number | null {
  const value = entry[metric];
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
}

export function measurementsInRange(entries: WeightEntry[], range: TrendRange, now = new Date()) {
  const start = rangeStart(range, now);
  return entries
    .filter((entry) => {
      const time = measurementTime(entry);
      return Number.isFinite(time) && time >= start && time <= now.getTime();
    })
    .sort((a, b) => measurementTime(a) - measurementTime(b) || a.id.localeCompare(b.id));
}

export function metricSummary(entries: WeightEntry[], metric: BodyMetric) {
  const valid = entries
    .filter((entry) => validMetric(entry, metric) !== null)
    .sort((a, b) => measurementTime(a) - measurementTime(b) || a.id.localeCompare(b.id));
  const first = valid[0] ?? null;
  const last = valid.at(-1) ?? null;
  return {
    first,
    last,
    count: valid.length,
    change:
      first && last && valid.length > 1
        ? validMetric(last, metric)! - validMetric(first, metric)!
        : null,
  };
}

export function sevenDayWeightAverage(entries: WeightEntry[], now = new Date()) {
  const daily = new Map<string, { sum: number; count: number; latestTime: number }>();
  for (const entry of entries) {
    const time = measurementTime(entry);
    const weight = validMetric(entry, "weight");
    if (weight === null || !Number.isFinite(time) || time > now.getTime()) continue;
    const date = localDate(new Date(time));
    const prior = daily.get(date);
    daily.set(date, {
      sum: (prior?.sum ?? 0) + weight,
      count: (prior?.count ?? 0) + 1,
      latestTime: Math.max(prior?.latestTime ?? -Infinity, time),
    });
  }
  const days = [...daily.entries()].sort(([a], [b]) => a.localeCompare(b));
  return days.map(([date, value], index) => {
    const start = new Date(`${date}T12:00:00`);
    start.setDate(start.getDate() - 6);
    const firstDate = localDate(start);
    const window = days.slice(0, index + 1).filter(([day]) => day >= firstDate);
    const average =
      window.reduce((sum, [, item]) => sum + item.sum / item.count, 0) / window.length;
    return { date, timestamp: value.latestTime, average, daysMeasured: window.length };
  });
}

export function compareMeasurements(start: WeightEntry, end: WeightEntry, metrics: BodyMetric[]) {
  return metrics.map((metric) => {
    const before = validMetric(start, metric);
    const after = validMetric(end, metric);
    return {
      metric,
      before,
      after,
      difference: before === null || after === null ? null : after - before,
    };
  });
}

export function axisDomain(values: number[], minSpan: number): [number, number] {
  if (!values.length) return [0, minSpan];
  const low = Math.min(...values);
  const high = Math.max(...values);
  const span = Math.max(high - low, minSpan);
  const center = (high + low) / 2;
  const lower = Math.max(0, center - span * 0.6);
  const upper = Math.max(high, center + span * 0.6);
  return [Number(lower.toFixed(2)), Number(upper.toFixed(2))];
}
