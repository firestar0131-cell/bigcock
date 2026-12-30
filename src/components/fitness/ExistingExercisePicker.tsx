import { useState } from "react";
import {
  normalizeExerciseName,
  type LibraryExercise,
  type WorkoutSession,
  type WorkoutTemplate,
} from "@/lib/fitness/model";
import {
  exerciseDefaults,
  exerciseGroups,
  uniqueLibraryExercises,
} from "@/lib/fitness/session-exercises";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import { input, primary, secondary } from "./shared";

export function ExistingExercisePicker({
  open,
  onOpenChange,
  session,
  library,
  templates,
  onAdd,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  session: WorkoutSession;
  library: LibraryExercise[];
  templates: WorkoutTemplate[];
  onAdd: (exerciseIds: string[], preferredTemplateId?: string) => Promise<boolean>;
}) {
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState("all");
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const added = new Set(session.exercises.map((exercise) => exercise.exerciseId));
  const search = normalizeExerciseName(query);
  const options = uniqueLibraryExercises(library).filter((exercise) => {
    const matchesName = normalizeExerciseName(exercise.name).includes(search);
    const matchesGroup =
      group === "all" || exerciseGroups(exercise.id, templates).some((item) => item.id === group);
    return matchesName && matchesGroup;
  });
  function close() {
    setSelected([]);
    setQuery("");
    setGroup("all");
    setError("");
    onOpenChange(false);
  }
  return (
    <Drawer open={open} onOpenChange={(next) => (next ? onOpenChange(true) : close())}>
      <DrawerContent className="max-h-[90dvh] bg-paper text-ink">
        <DrawerHeader className="text-left">
          <DrawerTitle>新增訓練動作</DrawerTitle>
          <DrawerDescription>從已建立的動作中選取；只加入目前這次訓練。</DrawerDescription>
        </DrawerHeader>
        <div className="space-y-3 overflow-y-auto px-4 pb-2">
          <label className="block text-sm">
            搜尋動作
            <input
              className={`${input} mt-1`}
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="輸入動作名稱"
            />
          </label>
          <label className="block text-sm">
            訓練群組
            <select
              className={`${input} mt-1`}
              value={group}
              onChange={(event) => setGroup(event.target.value)}
            >
              <option value="all">所有群組與動作庫</option>
              {templates.map((template) => (
                <option key={template.id} value={template.id}>
                  {template.name}
                </option>
              ))}
            </select>
          </label>
          <div className="space-y-2" role="group" aria-label="選擇訓練動作">
            {options.length === 0 && (
              <p className="py-4 text-sm text-muted">沒有符合條件的動作。</p>
            )}
            {options.map((exercise) => {
              const groups = exerciseGroups(exercise.id, templates);
              const alreadyAdded = added.has(exercise.id);
              const checked = selected.includes(exercise.id);
              const defaults = exerciseDefaults(
                exercise,
                templates,
                group === "all" ? undefined : group,
              );
              return (
                <label
                  key={exercise.id}
                  className={`flex min-h-14 items-center gap-3 rounded-xl border border-ink/10 p-3 ${alreadyAdded ? "opacity-60" : "cursor-pointer"}`}
                >
                  <input
                    type="checkbox"
                    className="size-5 shrink-0 accent-ink"
                    checked={alreadyAdded || checked}
                    disabled={alreadyAdded || busy}
                    onChange={() =>
                      setSelected((current) =>
                        checked
                          ? current.filter((id) => id !== exercise.id)
                          : [...current, exercise.id],
                      )
                    }
                    aria-label={`${exercise.name}${alreadyAdded ? "，已加入" : ""}`}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold">{exercise.name}</span>
                    <span className="block text-xs text-muted">
                      {groups.length ? groups.map((item) => item.name).join("、") : "動作庫"} ·{" "}
                      {!["free", "lycaon-daily-v2"].includes(session.templateId) &&
                      defaults.plannedSets
                        ? `${defaults.plannedSets} 組`
                        : "自由記錄"}
                    </span>
                  </span>
                  {alreadyAdded && <span className="shrink-0 text-xs font-bold">已加入</span>}
                </label>
              );
            })}
          </div>
        </div>
        <DrawerFooter className="border-t border-ink/10 bg-paper">
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <button
            type="button"
            className={primary}
            disabled={!selected.length || busy}
            onClick={async () => {
              setBusy(true);
              setError("");
              try {
                if (await onAdd(selected, group === "all" ? undefined : group)) close();
                else setError("動作尚未儲存，請查看雲端狀態後重試。");
              } finally {
                setBusy(false);
              }
            }}
          >
            加入 {selected.length} 個動作
          </button>
          <button type="button" className={secondary} onClick={close}>
            取消
          </button>
        </DrawerFooter>
      </DrawerContent>
    </Drawer>
  );
}
