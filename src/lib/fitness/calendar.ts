import { localDate, validDate, validSet, type WorkoutSession } from "./model.ts";

export function completedSessions(sessions: WorkoutSession[]): WorkoutSession[] {
  return sessions.filter((session) => session.finishedAt !== null && validDate(session.date));
}

export function sessionsOnDate(sessions: WorkoutSession[], date: string): WorkoutSession[] {
  return completedSessions(sessions)
    .filter((session) => session.date === date)
    .sort((a, b) => a.startedAt - b.startedAt);
}

export function monthDays(year: number, month: number): (string | null)[] {
  const first = new Date(year, month, 1);
  const length = new Date(year, month + 1, 0).getDate();
  return [
    ...Array<string | null>(first.getDay()).fill(null),
    ...Array.from({ length }, (_, index) => localDate(new Date(year, month, index + 1))),
  ];
}

export function completedCounts(session: WorkoutSession) {
  const exercises = session.exercises.filter((exercise) =>
    exercise.sets.some((set) => set.completed && validSet(set)),
  ).length;
  const sets = session.exercises.reduce(
    (sum, exercise) => sum + exercise.sets.filter((set) => set.completed && validSet(set)).length,
    0,
  );
  return { exercises, sets };
}

export function groupColor(templateId: string, templateIds: string[]): number {
  const index = templateIds.indexOf(templateId);
  if (index >= 0) return index % 6;
  let hash = 0;
  for (const character of templateId) hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
  return hash % 6;
}

