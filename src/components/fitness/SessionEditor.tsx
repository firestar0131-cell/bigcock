import { feedback } from "./feedback";
import { Coach } from "./Coach";
import { useState } from "react";
import {
  blankSet,
  copyPrevious,
  localDate,
  previousExercise,
  validDate,
  validSet,
  volume,
  reachedRepTarget,
  setCompleted,
  startRest,
  type ExerciseSession,
  type LibraryExercise,
  type WorkoutSession,
  type WorkoutTemplate,
} from "@/lib/fitness/model";
import { hasExerciseData } from "@/lib/fitness/session-exercises";
import { card, input, primary, secondary, Confirm, Empty } from "./shared";
import { RestTimer } from "./RestTimer";
import { ExistingExercisePicker } from "./ExistingExercisePicker";

export function SessionEditor({
  session,
  history,
  onChange,
  onFinish,
  onDiscard,
  historical = false,
  library,
  templates,
  onAddExercises,
  onRemoveExercise,
}: {
  session: WorkoutSession;
  history: WorkoutSession[];
  onChange: (session: WorkoutSession) => void;
  onFinish: () => void;
  onDiscard: () => void;
  historical?: boolean;
  library?: LibraryExercise[];
  templates?: WorkoutTemplate[];
  onAddExercises?: (exerciseIds: string[], preferredTemplateId?: string) => Promise<boolean>;
  onRemoveExercise?: (exerciseId: string) => Promise<boolean>;
}) {
  const [selected, select] = useState(
    () =>
      session.restTimer?.exerciseId ??
      (historical
        ? ""
        : (session.exercises.find((e) =>
            e.sets.some(
              (s) => !s.completed && (session.templateId === "lycaon-daily-v2" || s.reps !== null),
            ),
          )?.exerciseId ?? "")),
  );
  const [expanded, expand] = useState(false);
  const resting = !historical && !!session.restTimer?.endsAt;
  const [line, say] = useState("火星，請選擇您想先做的動作。其餘的安排，我會隨時為您調整。");
  const active = session.exercises.find((e) => e.exerciseId === selected);
  const [error, setError] = useState("");
  const [pickerOpen, setPickerOpen] = useState(false);
  const completed = session.exercises.reduce(
    (sum, e) => sum + e.sets.filter((s) => s.completed && validSet(s)).length,
    0,
  );
  const total = session.exercises.reduce((sum, e) => sum + e.sets.length, 0);
  function changeExercise(index: number, next: ExerciseSession) {
    onChange({ ...session, exercises: session.exercises.map((e, i) => (i === index ? next : e)) });
    setError("");
  }
  return (
    <div className="space-y-4">
      {!historical && (
        <Coach
          compact
          title={active?.name ?? session.name}
          line={line}
          progress={completed + " / " + total + " 組"}
        />
      )}
      {!historical && session.restTimer && (
        <RestTimer
          timer={session.restTimer}
          onChange={(restTimer) => {
            say(
              !restTimer?.endsAt
                ? "明白了。下一組由您決定何時開始。"
                : "計時已更新，火星。請按自己的節奏來。",
            );
            onChange({ ...session, restTimer });
          }}
        />
      )}
      <details open={historical} className={`${card} space-y-3`}>
        <summary className="cursor-pointer text-sm">
          {historical ? "編輯歷史訓練 · " + session.name : "日期與訓練量 · " + session.date}
        </summary>
        <label className="block text-sm">
          訓練日期
          <input
            className={`${input} mt-1`}
            type="date"
            max={localDate()}
            value={session.date}
            onChange={(e) => {
              if (validDate(e.target.value) && e.target.value <= localDate())
                onChange({ ...session, date: e.target.value });
            }}
          />
        </label>
        <p className="text-sm text-muted">
          已完成 {completed} / {total} 組 ·{" "}
          {session.exercises.reduce((sum, e) => sum + volume(e), 0).toLocaleString()} kg 總訓練量
        </p>
        <p className="text-xs text-muted">
          徒手動作可填 0 kg；訓練量只計已完成組的外加重量 × 次數。
        </p>
      </details>
      {historical && (
        <label className="block text-sm">
          快速跳到動作
          <select
            className={`${input} mt-1`}
            value=""
            onChange={(e) =>
              document
                .getElementById(`exercise-${e.target.value}`)
                ?.scrollIntoView({ behavior: "smooth", block: "start" })
            }
          >
            <option value="" disabled>
              選擇動作
            </option>
            {session.exercises.map((e) => (
              <option key={e.exerciseId} value={e.exerciseId}>
                {e.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {session.exercises.map((exercise, index) => {
        if (!historical && active !== exercise) return null;
        const last = previousExercise(history, session, exercise.exerciseId);
        const next = exercise.sets.findIndex((s) => !s.completed || !validSet(s));
        const single = !historical && !expanded;
        const allDone =
          exercise.sets.length > 0 && exercise.sets.every((s) => s.completed && validSet(s));
        return (
          <section
            className={`${card} scroll-mt-36 space-y-3`}
            style={{ scrollMarginTop: 170 }}
            id={`exercise-${exercise.exerciseId}`}
            key={exercise.exerciseId}
            aria-label={exercise.name}
          >
            {!historical && <p className="text-sm text-halo">{line}</p>}
            <div>
              <h3 className="font-disp text-lg font-bold">
                {exercise.name}
                {allDone ? " ✓" : ""}
              </h3>
              <p className="text-xs text-muted">
                {exercise.plannedSets ? `目標 ${exercise.plannedSets} 組` : "自由記錄"}
                {exercise.maxReps
                  ? exercise.maxReps === exercise.minReps
                    ? ` × ${exercise.maxReps} 次`
                    : ` × ${exercise.minReps || 1}–${exercise.maxReps} 次`
                  : ""}
              </p>
              <p className="mt-1 text-xs text-muted">
                {exercise.restSeconds ? `休息 ${exercise.restSeconds} 秒` : "未設定休息計時"}
              </p>
            </div>
            {!historical && (
              <div className="space-y-2">
                {single && (
                  <>
                    <p className="text-lg font-bold">
                      {allDone
                        ? "全部組數已完成"
                        : (resting ? "下一組 · " : "") +
                          "第 " +
                          (next + 1) +
                          " / " +
                          exercise.sets.length +
                          " 組"}
                    </p>
                    {next > 0 && (
                      <p className="text-sm text-muted">
                        上一組 · {exercise.sets[next - 1]?.weight} kg ×{" "}
                        {exercise.sets[next - 1]?.reps} 次
                      </p>
                    )}
                    {resting && !allDone && (
                      <button
                        className={primary + " w-full"}
                        onClick={() => {
                          onChange({ ...session, restTimer: null });
                          say("火星，第 " + (next + 1) + " 組已備妥。請依您的節奏開始。");
                        }}
                      >
                        結束休息，開始第 {next + 1} 組
                      </button>
                    )}
                  </>
                )}
                <div className="flex gap-2">
                  <button className={secondary} onClick={() => expand(!expanded)}>
                    {expanded ? "回到單組" : "查看／修改全部組數"}
                  </button>
                  <button
                    className={secondary}
                    onClick={() =>
                      document.getElementById("choose-exercise")?.scrollIntoView({ block: "start" })
                    }
                  >
                    換動作
                  </button>
                </div>
              </div>
            )}
            {(!single || (!resting && !allDone)) && (
              <>
                {last ? (
                  <div className="rounded-xl bg-halo/15 p-3">
                    <p className="text-xs font-bold">上一次 · {last.session.date}</p>
                    <p className="mt-1 text-sm tabular-nums">
                      {last.exercise.sets
                        .filter((s) => s.completed && validSet(s))
                        .map((s) => `${s.weight} kg × ${s.reps}`)
                        .join(" ／ ")}
                    </p>
                    {!historical && reachedRepTarget(last.exercise, exercise) && (
                      <p className="mt-2 text-sm font-semibold">
                        已達本次目標次數上限，可考慮下次增加重量。重量由你自行決定。
                      </p>
                    )}
                    <button
                      className={`${secondary} mt-2`}
                      onClick={() => changeExercise(index, copyPrevious(exercise, last.exercise))}
                    >
                      帶入上次紀錄至空白組
                    </button>
                  </div>
                ) : (
                  <Empty>這個動作還沒有先前紀錄。</Empty>
                )}
                <div
                  data-single={single}
                  className="grid data-[single=true]:grid-cols-[1.5rem_1fr_1fr] grid-cols-[1.5rem_minmax(0,1fr)_minmax(0,1fr)_3rem] gap-2 text-xs text-muted"
                >
                  <span>組</span>
                  <span>重量 kg</span>
                  <span>次數</span>
                  {!single && <span>完成</span>}
                </div>
                {exercise.sets.map(
                  (set, i) =>
                    (!single || next === i) && (
                      <div key={set.id}>
                        <div
                          data-single={single}
                          className="grid data-[single=true]:grid-cols-[1.5rem_1fr_1fr] grid-cols-[1.5rem_minmax(0,1fr)_minmax(0,1fr)_3rem] items-center gap-2"
                        >
                          <span className="text-sm tabular-nums">{i + 1}</span>
                          <input
                            aria-label={`${exercise.name} 第 ${i + 1} 組重量`}
                            type="number"
                            inputMode="decimal"
                            step="any"
                            min="0"
                            max="2000"
                            placeholder="kg"
                            value={set.weight ?? ""}
                            className={input}
                            onChange={(e) =>
                              changeExercise(index, {
                                ...exercise,
                                sets: exercise.sets.map((s) =>
                                  s.id === set.id
                                    ? {
                                        ...s,
                                        weight:
                                          e.target.value === "" ? null : Number(e.target.value),
                                        completed: false,
                                      }
                                    : s,
                                ),
                              })
                            }
                          />
                          <input
                            aria-label={`${exercise.name} 第 ${i + 1} 組次數`}
                            type="number"
                            inputMode="numeric"
                            step="1"
                            min="1"
                            max="1000"
                            placeholder={
                              exercise.maxReps
                                ? exercise.minReps === exercise.maxReps
                                  ? `建議 ${exercise.maxReps}`
                                  : `${exercise.minReps || 1}–${exercise.maxReps}`
                                : "次數"
                            }
                            value={set.reps ?? ""}
                            className={input + " placeholder:text-ink/45"}
                            style={
                              set.reps === null && exercise.maxReps
                                ? { backgroundColor: "rgba(226,163,79,.12)" }
                                : undefined
                            }
                            onChange={(e) =>
                              changeExercise(index, {
                                ...exercise,
                                sets: exercise.sets.map((s) =>
                                  s.id === set.id
                                    ? {
                                        ...s,
                                        reps: e.target.value === "" ? null : Number(e.target.value),
                                        completed: false,
                                      }
                                    : s,
                                ),
                              })
                            }
                          />
                          <button
                            type="button"
                            aria-label={`${exercise.name} 第 ${i + 1} 組完成`}
                            aria-pressed={set.completed}
                            className={
                              single
                                ? primary + " col-span-full w-full"
                                : `h-12 w-12 rounded-xl border text-lg ${set.completed ? "border-ink bg-ink text-paper" : "border-ink/15 bg-ink/5"}`
                            }
                            onClick={() => {
                              if (!set.completed && !validSet(set)) {
                                setError("請先填入這組有效的重量與整數次數，再勾選完成。");
                                return;
                              }
                              if (!historical)
                                say(
                                  set.completed
                                    ? "這組已取消，請重新確認。"
                                    : feedback(history, exercise, set),
                                );
                              onChange(
                                setCompleted(session, exercise.exerciseId, set.id, !set.completed),
                              );
                              if (single)
                                requestAnimationFrame(() =>
                                  document
                                    .getElementById("exercise-" + exercise.exerciseId)
                                    ?.scrollIntoView({ block: "start" }),
                                );
                              setError("");
                            }}
                          >
                            {single ? "完成第 " + (i + 1) + " 組" : set.completed ? "✓" : "○"}
                          </button>
                        </div>
                        {exercise.plannedSets > 0 && i >= exercise.plannedSets && (
                          <Confirm
                            title="刪除額外組？"
                            description="這組已輸入的重量與次數也會刪除。"
                            destructive
                            onConfirm={() =>
                              changeExercise(index, {
                                ...exercise,
                                sets: exercise.sets.filter((s) => s.id !== set.id),
                              })
                            }
                          >
                            <button
                              className="min-h-11 px-2 text-xs text-destructive"
                              aria-label={`刪除 ${exercise.name} 第 ${i + 1} 組`}
                            >
                              刪除額外組
                            </button>
                          </Confirm>
                        )}
                      </div>
                    ),
                )}
              </>
            )}
            {!historical && exercise.temporary && !exercise.plannedSets && (
              <label className="flex items-center justify-between text-sm">
                本次組數
                <select
                  className={input + " max-w-28"}
                  value={exercise.sets.length}
                  onChange={(e) => {
                    const count = Number(e.target.value);
                    const tail = exercise.sets.slice(count);
                    if (tail.some((s) => s.completed || s.weight !== null || s.reps !== null)) {
                      setError("請先確認要保留的組數，已有輸入的組請逐組移除。");
                      return;
                    }
                    changeExercise(index, {
                      ...exercise,
                      sets: Array.from({ length: count }, (_, i) => exercise.sets[i] ?? blankSet()),
                    });
                  }}
                >
                  {Array.from({ length: Math.max(30, exercise.sets.length) }, (_, i) => (
                    <option key={i} value={i + 1}>
                      {i + 1} 組
                    </option>
                  ))}
                </select>
              </label>
            )}
            <div className="flex flex-wrap gap-2">
              <button
                className={secondary}
                onClick={() =>
                  changeExercise(index, { ...exercise, sets: [...exercise.sets, blankSet()] })
                }
              >
                ＋ 新增一組
              </button>
              <button
                className={secondary}
                hidden={single}
                disabled={allDone}
                onClick={() => {
                  if (!exercise.sets.every(validSet)) {
                    setError(`請先填好 ${exercise.name} 每組的重量與次數。`);
                    return;
                  }
                  if (!historical) say(exercise.name + " 已完成。火星，下一項請您決定。");
                  onChange({
                    ...session,
                    exercises: session.exercises.map((e, i) =>
                      i === index
                        ? { ...e, sets: e.sets.map((s) => ({ ...s, completed: true })) }
                        : e,
                    ),
                    restTimer: historical ? session.restTimer : startRest(exercise),
                  });
                  setError("");
                }}
              >
                完成此動作
              </button>
            </div>
            {!historical &&
              exercise.temporary &&
              onRemoveExercise &&
              (hasExerciseData(exercise) ? (
                <Confirm
                  title="移除這個動作？"
                  description={`${exercise.name} 已輸入的重量、次數及完成組數會從本次訓練移除。動作庫、模板與過去紀錄不受影響。`}
                  destructive
                  onConfirm={async () => {
                    if (!(await onRemoveExercise(exercise.exerciseId)))
                      setError("動作尚未移除，請查看雲端狀態後重試。");
                  }}
                >
                  <button type="button" className={`${secondary} text-destructive`}>
                    移除本次新增動作
                  </button>
                </Confirm>
              ) : (
                <button
                  type="button"
                  className={`${secondary} text-destructive`}
                  onClick={async () => {
                    if (!(await onRemoveExercise(exercise.exerciseId)))
                      setError("動作尚未移除，請查看雲端狀態後重試。");
                  }}
                >
                  移除本次新增動作
                </button>
              ))}
          </section>
        );
      })}
      {!historical && (
        <section id="choose-exercise" style={{ scrollMarginTop: 170 }} className={card}>
          <h2 className="mb-2 font-bold">選擇動作</h2>
          {session.exercises.map((e) => (
            <button
              className="exercise-choice"
              key={e.exerciseId}
              aria-pressed={active === e}
              onClick={() => {
                select(e.exerciseId);
                expand(false);
                setError("");
                say(e.name + " 的紀錄已備妥。火星，請按您的步調開始。");
                requestAnimationFrame(() =>
                  document
                    .getElementById("exercise-" + e.exerciseId)
                    ?.scrollIntoView({ block: "start" }),
                );
              }}
            >
              {active === e ? "▸ " : ""}
              {e.name}
              <span>
                {e.sets.filter((x) => x.completed && validSet(x)).length} / {e.sets.length} 組 ›
              </span>
            </button>
          ))}
        </section>
      )}
      {!historical && library && templates && onAddExercises && (
        <>
          <button
            type="button"
            className={`${secondary} w-full`}
            onClick={() => setPickerOpen(true)}
          >
            ＋ 新增訓練動作
          </button>
          <ExistingExercisePicker
            open={pickerOpen}
            onOpenChange={setPickerOpen}
            session={session}
            library={library}
            templates={templates}
            onAdd={onAddExercises}
          />
        </>
      )}
      {!historical && completed > 0 && (
        <section className={card + " space-y-4"}>
          <h3 className="font-bold">練完了嗎？今天的強度如何？</h3>
          <p className="text-xs text-muted">
            選填，再按一次取消。完訓後會隨評語請求一起寄出，供下次排課參考。
          </p>
          {session.exercises.map(
            (ex, i) =>
              ex.sets.some((s) => s.completed && validSet(s)) && (
                <fieldset key={ex.exerciseId}>
                  <legend className="text-sm font-bold mb-2">{ex.name}</legend>
                  <div className="grid grid-cols-5 gap-1">
                    {(["太輕", "輕鬆", "適中", "吃力", "太重"] as const).map((v) => (
                      <button
                        type="button"
                        key={v}
                        aria-pressed={ex.effort === v}
                        className={
                          "min-h-11 rounded-xl text-sm " +
                          (ex.effort === v ? "bg-ink text-paper" : "bg-ink/5")
                        }
                        onClick={() =>
                          changeExercise(i, { ...ex, effort: ex.effort === v ? undefined : v })
                        }
                      >
                        {v}
                      </button>
                    ))}
                  </div>
                </fieldset>
              ),
          )}
        </section>
      )}
      {error && (
        <p
          role="alert"
          className="sticky bottom-4 rounded-xl bg-paper p-3 text-sm text-destructive shadow-lg"
        >
          {error}
        </p>
      )}
      <div className={`${card} space-y-3`}>
        <p className="text-sm text-muted">
          完成後保留所有輸入，只有勾選完成的組會納入訓練量與上次表現。
        </p>
        <Confirm
          title={historical ? "儲存歷史修改？" : "結束本次訓練？"}
          description={`已完成 ${completed} / ${total} 組。${total > completed ? "未完成組保留為未完成，不計入進步統計。" : "所有組已完成。"}`}
          onConfirm={onFinish}
        >
          <button className={`${primary} w-full`} disabled={!completed}>
            {historical ? "儲存修改" : "完成訓練"}
          </button>
        </Confirm>
        <Confirm
          title={historical ? "放棄修改？" : "放棄本次訓練？"}
          description={
            historical ? "歷史紀錄將維持修改前的內容。" : "這次尚未完成的訓練資料會刪除。"
          }
          destructive
          onConfirm={onDiscard}
        >
          <button className={`${secondary} w-full text-destructive`}>
            {historical ? "取消修改" : "放棄訓練"}
          </button>
        </Confirm>
      </div>
    </div>
  );
}
