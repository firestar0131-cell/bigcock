import {
  BODY_METRICS,
  localDate,
  blankSet,
  exerciseHistory,
  startWorkout,
  validSet,
  type FitnessData,
  type WorkoutTemplate,
  type WorkoutSession,
} from "./model.ts";
import { z } from "zod";

export type Task = {
  id: string;
  payload: { ref: string; ids?: string[]; rows: unknown[][] };
  created: string;
  expired: boolean;
  reply: null | { note: string; items?: unknown };
};
export type Inbox = { plan?: Task; review?: Task };
export function requestPlan(t: WorkoutTemplate, data: FitnessData) {
  return {
    ref: t.id,
    ids: t.exercises.map((e) => e.id),
    rows: t.exercises.map((e) => {
      const prev = exerciseHistory(data.sessions, e.id)[0]
        ?.exercise.sets.filter((s) => s.completed && validSet(s))
        .at(-1);
      return [
        e.name,
        e.sets || null,
        e.minReps || null,
        e.maxReps || null,
        prev?.weight ?? null,
        prev?.reps ?? null,
      ];
    }),
  };
}
export const dailyId = "lycaon-daily-v2";
export function dailyTemplate(data: FitnessData): WorkoutTemplate {
  return {
    id: dailyId,
    name: "今日訓練",
    exercises: data.exerciseLibrary.map(({ id, name }) => ({
      id,
      name,
      sets: 0,
      minReps: 0,
      maxReps: 0,
      restSeconds: 0,
    })),
  };
}
export function dailyRequest(data: FitnessData, message: string, now = new Date()) {
  const first = new Date(now);
  first.setDate(first.getDate() - 6);
  const from = localDate(first),
    today = localDate(now);
  const measurements = data.weights
    .filter(
      (w) =>
        w.date >= from &&
        w.date <= today &&
        (!w.measuredAt || Date.parse(w.measuredAt) <= now.getTime()),
    )
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((w) => [w.date, w.measuredAt ?? null, ...BODY_METRICS.map((k) => w[k] ?? null)]);
  const context = { version: 2, today, message: message.trim().slice(0, 500), measurements };
  const t = dailyTemplate(data);
  return {
    ref: t.id,
    ids: t.exercises.map((e) => e.id),
    rows: t.exercises.map((e, i) => {
      const prev = exerciseHistory(data.sessions, e.id)[0];
      const sets = prev?.exercise.sets.filter((s) => s.completed && validSet(s)) ?? [];
      const last = sets.at(-1);
      return [
        e.name,
        prev?.session.date ?? null,
        sets.length,
        prev?.exercise.effort ?? null,
        last ? [last.weight, last.reps] : null,
        i === 0 ? context : null,
      ];
    }),
  };
}
export function requestReview(w: WorkoutSession) {
  if (!w.finishedAt) throw Error("尚未完成");
  return {
    ref: w.id,
    rows: w.exercises.flatMap((e) => {
      const sets = e.sets.filter((s) => s.completed && validSet(s)).map((s) => [s.weight, s.reps]);
      return sets.length ? [[e.name, e.effort ? { sets, effort: e.effort } : sets]] : [];
    }),
  };
}
const items = z
  .array(
    z.object({
      restSeconds: z.number().int().min(0).max(3600).optional(),
      index: z.number().int().positive(),
      sets: z.number().int().positive().max(30),
      reps: z.number().int().positive().max(1000),
      kg: z.number().finite().min(0).max(2000).nullable().default(null),
    }),
  )
  .min(1)
  .max(40);
export function coachDraft(data: FitnessData, plan: Task): WorkoutSession | null {
  const daily = plan.payload.ref === dailyId;
  const t = daily ? dailyTemplate(data) : data.templates.find((t) => t.id === plan.payload.ref);
  if (
    !t ||
    data.draft ||
    plan.expired ||
    !Number.isFinite(Date.parse(plan.created)) ||
    Date.now() - Date.parse(plan.created) > 86400000 ||
    data.sessions.some(
      (s) => s.id === plan.id || (s.finishedAt && s.finishedAt > Date.parse(plan.created)),
    )
  )
    return null;
  const parsed = items.safeParse(plan.reply?.items);
  if (!parsed.success || new Set(parsed.data.map((i) => i.index)).size !== parsed.data.length)
    return null;
  const current = daily ? { ids: t.exercises.map((e) => e.id), rows: [] } : requestPlan(t, data);
  if (
    JSON.stringify(current.ids) !== JSON.stringify(plan.payload.ids) ||
    (daily
      ? plan.payload.rows.length !== current.ids.length ||
        plan.payload.rows.some((r, i) => r[0] !== t.exercises[i]?.name)
      : JSON.stringify(current.rows) !== JSON.stringify(plan.payload.rows))
  )
    return null;
  const w = startWorkout(t);
  const chosen = [];
  for (const i of parsed.data) {
    const pos = i.index - 1;
    const ex = w.exercises[pos];
    if (!ex?.sets.length) return null;
    if (daily) {
      if (i.restSeconds === undefined) return null;
      chosen.push({
        ...ex,
        minReps: i.reps,
        maxReps: i.reps,
        plannedSets: i.sets,
        restSeconds: i.restSeconds,
        sets: Array.from({ length: i.sets }, () => ({ ...blankSet(), weight: i.kg })),
      });
      continue;
    }
    const last = current.rows[pos]?.[4];
    const kg = typeof last === "number" ? (i.kg === null || i.kg > last ? last : i.kg) : null;
    const reps = Math.min(ex.maxReps || 1000, Math.max(ex.minReps, i.reps));
    const sets = (
      ex.plannedSets ? ex.sets.slice(0, i.sets) : Array.from({ length: i.sets }, blankSet)
    ).map((s) => ({ ...s, reps, weight: kg }));
    chosen.push({
      ...ex,
      minReps: ex.minReps || reps,
      maxReps: ex.maxReps || reps,
      plannedSets: sets.length,
      sets,
    });
  }
  return { ...w, id: plan.id, exercises: chosen };
}
