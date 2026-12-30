import {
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
      return [e.name, e.sets, e.minReps, e.maxReps, prev?.weight ?? null, prev?.reps ?? null];
    }),
  };
}
export function requestReview(w: WorkoutSession) {
  if (!w.finishedAt) throw Error("尚未完成");
  return {
    ref: w.id,
    rows: w.exercises.flatMap((e) => {
      const sets = e.sets.filter((s) => s.completed && validSet(s)).map((s) => [s.weight, s.reps]);
      return sets.length ? [[e.name, sets]] : [];
    }),
  };
}
const items = z
  .array(
    z.object({
      index: z.number().int().positive(),
      sets: z.number().int().positive().max(30),
      reps: z.number().int().positive().max(1000),
      kg: z.number().finite().min(0).max(2000).nullable().default(null),
    }),
  )
  .min(1)
  .max(40);
export function coachDraft(data: FitnessData, plan: Task) {
  const t = data.templates.find((t) => t.id === plan.payload.ref);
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
  const current = requestPlan(t, data);
  if (
    JSON.stringify(current.ids) !== JSON.stringify(plan.payload.ids) ||
    JSON.stringify(current.rows) !== JSON.stringify(plan.payload.rows)
  )
    return null;
  const w = startWorkout(t);
  const chosen = [];
  for (const i of parsed.data) {
    const pos = i.index - 1;
    const ex = w.exercises[pos];
    if (!ex?.sets.length) return null;
    const last = current.rows[pos]?.[4];
    const kg = typeof last === "number" ? (i.kg === null || i.kg > last ? last : i.kg) : null;
    const reps = Math.min(ex.maxReps, Math.max(ex.minReps, i.reps));
    const sets = ex.sets.slice(0, i.sets).map((s) => ({ ...s, reps, weight: kg }));
    chosen.push({ ...ex, plannedSets: sets.length, sets });
  }
  return { ...w, id: plan.id, exercises: chosen };
}
