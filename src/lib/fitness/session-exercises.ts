import {
  blankSet,
  type ExerciseSession,
  type LibraryExercise,
  type WorkoutSession,
  type WorkoutTemplate,
} from "./model.ts";

export function uniqueLibraryExercises(library: LibraryExercise[]): LibraryExercise[] {
  return [...new Map(library.map((exercise) => [exercise.id, exercise])).values()];
}

export function exerciseGroups(exerciseId: string, templates: WorkoutTemplate[]) {
  return templates.filter((template) =>
    template.exercises.some((exercise) => exercise.id === exerciseId),
  );
}

export function exerciseDefaults(
  exercise: LibraryExercise,
  templates: WorkoutTemplate[],
  preferredTemplateId?: string,
) {
  const groups = exerciseGroups(exercise.id, templates);
  const preferred = groups.find((group) => group.id === preferredTemplateId);
  const source = (preferred ?? groups[0])?.exercises.find((item) => item.id === exercise.id);
  return {
    plannedSets: source?.sets ?? (exercise.minReps ? 3 : 0),
    minReps: source?.minReps ?? exercise.minReps,
    maxReps: source?.maxReps ?? exercise.maxReps,
    restSeconds: source?.restSeconds ?? exercise.restSeconds,
  };
}

export function addExistingExercises(
  session: WorkoutSession,
  exerciseIds: string[],
  library: LibraryExercise[],
  templates: WorkoutTemplate[],
  preferredTemplateId?: string,
): WorkoutSession {
  const known = new Map(uniqueLibraryExercises(library).map((item) => [item.id, item]));
  const added = new Set(session.exercises.map((exercise) => exercise.exerciseId));
  const additions: ExerciseSession[] = [];
  for (const exerciseId of exerciseIds) {
    const exercise = known.get(exerciseId);
    if (!exercise || added.has(exerciseId)) continue;
    added.add(exerciseId);
    const defaults = ["free", "lycaon-daily-v2"].includes(session.templateId)
      ? { plannedSets: 0, minReps: 0, maxReps: 0, restSeconds: 0 }
      : exerciseDefaults(exercise, templates, preferredTemplateId);
    additions.push({
      exerciseId,
      name: exercise.name,
      temporary: true,
      ...defaults,
      sets: Array.from({ length: defaults.plannedSets || 1 }, blankSet),
    });
  }
  return additions.length
    ? { ...session, exercises: [...session.exercises, ...additions] }
    : session;
}

export function hasExerciseData(exercise: ExerciseSession): boolean {
  return exercise.sets.some((set) => set.weight !== null || set.reps !== null || set.completed);
}

export function removeTemporaryExercise(
  session: WorkoutSession,
  exerciseId: string,
): WorkoutSession {
  if (!session.exercises.some((item) => item.exerciseId === exerciseId && item.temporary))
    return session;
  return {
    ...session,
    exercises: session.exercises.filter((item) => item.exerciseId !== exerciseId),
  };
}
