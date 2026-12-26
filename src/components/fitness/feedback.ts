import {
  validSet,
  type WorkoutSession,
  type ExerciseSession,
  type SetRecord,
} from "@/lib/fitness/model";

export function feedback(history: WorkoutSession[], exercise: ExerciseSession, set: SetRecord) {
  const reps = history
    .filter((s) => s.finishedAt)
    .flatMap((s) => s.exercises)
    .filter((e) => e.exerciseId === exercise.exerciseId)
    .flatMap((e) => e.sets)
    .filter((s) => s.completed && validSet(s) && s.weight === set.weight)
    .map((s) => s.reps!);
  const best = Math.max(
    0,
    ...reps,
    ...exercise.sets
      .filter((s) => s.completed && s.weight === set.weight && validSet(s))
      .map((s) => s.reps!),
  );
  if (best && set.reps! > best)
    return (
      "火星，這個重量下，您比先前的最佳紀錄多做了 " + (set.reps! - best) + " 次。請容我向您道賀。"
    );
  if (exercise.sets.every((s) => s.id === set.id || s.completed))
    return exercise.name + " 已完成。接下來的順序，請您決定。";
  if (best === set.reps) return "與這個重量下的最佳紀錄相同。火星，請稍作休息。";
  return "這一組已記下。您儘管休息，計時交給我。";
}
