import { afterWorkout } from "@/lib/fitness/coach-cloud";
import { ExistingExercisePicker } from "./ExistingExercisePicker";
import { CoachInbox } from "./CoachInbox";
import { Coach } from "./Coach";
import type { FitnessUpdate } from "@/lib/fitness/sync";
import { useEffect, useState } from "react";
import {
  localDate,
  startWorkout,
  validDate,
  volume,
  type FitnessData,
  type WorkoutSession,
} from "@/lib/fitness/model";
import { SessionEditor } from "./SessionEditor";
import { TemplateEditor } from "./TemplateEditor";
import { WorkoutHistoryCalendar } from "./WorkoutHistoryCalendar";
import { addExistingExercises, removeTemporaryExercise } from "@/lib/fitness/session-exercises";
import { BackButton, card, input, primary, secondary, Confirm, Empty } from "./shared";

export function WorkoutPanel({
  userId,
  data,
  update,
  onOpenMeasurement,
}: {
  userId: string;
  data: FitnessData;
  update: FitnessUpdate;
  onOpenMeasurement: (id: string) => void;
}) {
  const [reviewStatus, setReviewStatus] = useState("");
  const [report, setReport] = useState<WorkoutSession | null>(null);
  const [free, setFree] = useState(false);
  const [templateId, setTemplateId] = useState<string | null>(null);
  const [editing, setEditing] = useState<WorkoutSession | null>(null);
  const [restDate, setRestDate] = useState(localDate);
  const [message, setMessage] = useState("");
  const [historyView, setHistoryView] = useState<"calendar" | "list">("calendar");
  const [openSessionId, setOpenSessionId] = useState<string | null>(null);
  useEffect(() => {
    if (historyView === "list" && openSessionId) {
      document
        .getElementById(`history-session-${openSessionId}`)
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [historyView, openSessionId]);
  const template = data.templates.find((t) => t.id === templateId);
  if (data.draft)
    return (
      <SessionEditor
        session={data.draft}
        history={data.sessions}
        library={data.exerciseLibrary}
        templates={data.templates}
        onChange={(draft) => update((d) => ({ ...d, draft }))}
        onAddExercises={(ids, preferredTemplateId) =>
          update((d) =>
            d.draft
              ? {
                  ...d,
                  draft: addExistingExercises(
                    d.draft,
                    ids,
                    d.exerciseLibrary,
                    d.templates,
                    preferredTemplateId,
                  ),
                }
              : d,
          )
        }
        onRemoveExercise={(exerciseId) =>
          update((d) =>
            d.draft ? { ...d, draft: removeTemporaryExercise(d.draft, exerciseId) } : d,
          )
        }
        onFinish={async () => {
          const finished = data.draft;
          const finishedAt = Date.now();
          const saved = await update((d) =>
            d.draft
              ? {
                  ...d,
                  sessions: [...d.sessions, { ...d.draft, finishedAt, restTimer: null }],
                  restDays: d.restDays.filter((day) => day !== d.draft!.date),
                  draft: null,
                }
              : d,
          );
          if (saved && finished) {
            const done = { ...finished, finishedAt, restTimer: null };
            setReport(done);
            setReviewStatus("正在確認完訓評語請求…");
            try {
              await afterWorkout(userId, done);
              setReviewStatus("");
            } catch {
              setReviewStatus("訓練已儲存。無法確認評語是否送出，請更新收件匣，必要時可重新請求。");
            } finally {
              setReport((prev) => (prev?.id === done.id ? { ...done } : prev));
            }
          }
        }}
        onDiscard={() => update((d) => ({ ...d, draft: null }))}
      />
    );
  if (editing)
    return (
      <SessionEditor
        session={editing}
        history={data.sessions}
        historical
        onChange={setEditing}
        onFinish={async () => {
          if (
            await update((d) => ({
              ...d,
              sessions: d.sessions.map((s) => (s.id === editing.id ? editing : s)),
              restDays: d.restDays.filter((day) => day !== editing.date),
            }))
          )
            setEditing(null);
        }}
        onDiscard={() => setEditing(null)}
      />
    );
  if (template)
    return (
      <>
        <BackButton onClick={() => setTemplateId(null)} />
        <TemplateEditor
          template={template}
          library={data.exerciseLibrary}
          onCancel={() => setTemplateId(null)}
          onSave={async (next, library) => {
            if (
              await update((d) => ({
                ...d,
                templates: d.templates.map((t) => (t.id === next.id ? next : t)),
                exerciseLibrary: library,
              }))
            )
              setTemplateId(null);
          }}
        />
      </>
    );
  return (
    <div className="space-y-4">
      {report ? (
        <div className="space-y-2">
          <Coach
            title={report.name + " · 完成"}
            progress={
              report.exercises.reduce((n, e) => n + volume(e), 0).toLocaleString() + " kg 總訓練量"
            }
            line="火星，本次紀錄已整理完畢。辛苦了，接下來請好好休息。"
          />
          <button className={secondary} onClick={() => setReport(null)}>
            返回課表
          </button>
        </div>
      ) : (
        <Coach title="今天練什麼？" line="火星，今天有特別想練的部位嗎？若沒有，就交給我安排吧。" />
      )}
      {report && reviewStatus && (
        <p role="status" className="text-sm">
          {reviewStatus}
        </p>
      )}
      <CoachInbox
        userId={userId}
        data={data}
        update={update}
        report={report}
        reset={() => setReport(null)}
      />
      <details className={card}>
        <summary className="cursor-pointer py-2 font-bold">自己選動作 · 自由訓練</summary>
        <p className="text-sm my-3">可按群組挑選動作，重量與組數只用於這次。</p>
        <button className={secondary + " w-full"} onClick={() => setFree(true)}>
          從動作庫挑選
        </button>
        {free && (
          <ExistingExercisePicker
            open
            onOpenChange={setFree}
            library={data.exerciseLibrary}
            templates={data.templates}
            session={startWorkout({ id: "free", name: "自由訓練", exercises: [] })}
            onAdd={async (ids) => {
              const saved = await update((d) => {
                if (d.draft) throw Error("已有訓練");
                const start = startWorkout({ id: "free", name: "自由訓練", exercises: [] });
                const draft = addExistingExercises(start, ids, d.exerciseLibrary, d.templates);
                if (!draft.exercises.length) throw Error("動作已變更");
                return { ...d, draft };
              });
              if (saved) {
                setFree(false);
                setReport(null);
              }
              return saved;
            }}
          />
        )}
        <details className="mt-4 space-y-3">
          <summary className="cursor-pointer text-sm">原有模板與動作管理</summary>
          {data.templates.map((t) => (
            <section key={t.id} className={`${card} space-y-3`}>
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-disp text-xl font-black">{t.name}</h3>
                <button
                  className={secondary}
                  aria-label={`編輯 ${t.name} 模板`}
                  onClick={() => setTemplateId(t.id)}
                >
                  編輯模板
                </button>
              </div>
              <p className="text-xs text-muted">
                {t.exercises.length} 個動作
                {t.exercises.every((e) => e.sets > 0) && (
                  <> · {t.exercises.reduce((sum, e) => sum + e.sets, 0)} 組</>
                )}
              </p>
              <details>
                <summary className="min-h-11 cursor-pointer py-3 text-sm">查看動作與組數</summary>
                <ul className="space-y-2 text-sm">
                  {t.exercises.map((e) => (
                    <li key={e.id} className="flex justify-between gap-3">
                      <span>{e.name}</span>
                      <span className="shrink-0 text-muted">
                        {e.sets ? `${e.sets} 組` : "未指定組數"}
                        {e.maxReps ? ` × ${e.minReps || 1}–${e.maxReps}` : ""}
                      </span>
                    </li>
                  ))}
                </ul>
              </details>
              <button
                className={`${primary} w-full`}
                onClick={() => {
                  setReport(null);
                  void update((d) => (d.draft ? d : { ...d, draft: startWorkout(t) }));
                }}
              >
                開始 {t.name}
              </button>
            </section>
          ))}
        </details>
      </details>
      <section className={`${card} space-y-3`}>
        <h2 className="font-bold">休息日</h2>
        <p className="text-sm text-muted">沒訓練不代表漏打卡。休息日不需要輸入任何組數。</p>
        <label className="block text-sm">
          休息日期
          <input
            className={`${input} mt-1`}
            type="date"
            max={localDate()}
            value={restDate}
            onChange={(e) => setRestDate(e.target.value)}
          />
        </label>
        <button
          className={secondary}
          onClick={async () => {
            if (!validDate(restDate) || restDate > localDate()) {
              setMessage("請選擇有效的休息日期。");
              return;
            }
            if (data.sessions.some((s) => s.date === restDate)) {
              setMessage("當天已有訓練紀錄，無法同時標記為休息日。");
              return;
            }
            if (await update((d) => ({ ...d, restDays: [...new Set([...d.restDays, restDate])] })))
              setMessage("已標記休息日。");
          }}
        >
          標記 Rest Day
        </button>
        <button
          className={secondary}
          onClick={async () => {
            if (!validDate(restDate) || restDate > localDate()) {
              setMessage("請選擇有效的教練課日期。");
              return;
            }
            if (data.sessions.some((s) => s.date === restDate)) {
              setMessage("當天已有訓練紀錄，無法同時標記教練課。");
              return;
            }
            if (
              await update((d) => ({
                ...d,
                coachSessions: [...new Set([...d.coachSessions, restDate])],
              }))
            )
              setMessage("已標記教練課。");
          }}
        >
          教練課
        </button>
        {message && (
          <p role="status" className="text-sm">
            {message}
          </p>
        )}
      </section>
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-disp text-xl font-bold">訓練歷史</h2>
          <div className="flex rounded-xl bg-ink/5 p-1" role="group" aria-label="歷史紀錄檢視模式">
            <button
              type="button"
              className={`${secondary} ${historyView === "calendar" ? "bg-ink text-paper" : ""}`}
              aria-pressed={historyView === "calendar"}
              onClick={() => setHistoryView("calendar")}
            >
              月曆
            </button>
            <button
              type="button"
              className={`${secondary} ${historyView === "list" ? "bg-ink text-paper" : ""}`}
              aria-pressed={historyView === "list"}
              onClick={() => setHistoryView("list")}
            >
              列表
            </button>
          </div>
        </div>
        {historyView === "calendar" && (
          <WorkoutHistoryCalendar
            sessions={data.sessions}
            templates={data.templates}
            measurements={data.weights}
            onOpenMeasurement={onOpenMeasurement}
            onOpen={(id) => {
              setOpenSessionId(id);
              setHistoryView("list");
            }}
          />
        )}
        {historyView === "list" && (
          <>
            {!data.sessions.length && !data.restDays.length && !data.coachSessions.length && (
              <Empty>尚無訓練紀錄。完成第一堂訓練後，就能在這裡回顧。</Empty>
            )}
            {[
              ...data.sessions.map((session) => ({
                date: session.date,
                id: session.id,
                session,
                kind: "session" as const,
              })),
              ...data.restDays.map((date) => ({
                date,
                id: `rest-${date}`,
                session: null,
                kind: "rest" as const,
              })),
              ...data.coachSessions.map((date) => ({
                date,
                id: `coach-${date}`,
                session: null,
                kind: "coach" as const,
              })),
            ]
              .sort(
                (a, b) =>
                  b.date.localeCompare(a.date) ||
                  (b.session?.startedAt ?? 0) - (a.session?.startedAt ?? 0),
              )
              .map((item) =>
                item.session ? (
                  <article key={item.id} id={`history-session-${item.id}`} className={card}>
                    <details open={openSessionId === item.id ? true : undefined}>
                      <summary className="min-h-12 cursor-pointer">
                        <span className="text-xs text-muted">{item.date}</span>
                        <span className="ml-3 font-bold">{item.session.name}</span>
                      </summary>
                      <div className="space-y-3 pt-2">
                        <p className="text-xs text-muted">
                          {Math.max(
                            1,
                            Math.round(
                              ((item.session.finishedAt ?? item.session.startedAt) -
                                item.session.startedAt) /
                                60000,
                            ),
                          )}{" "}
                          分鐘 ·{" "}
                          {item.session.exercises
                            .reduce((sum, e) => sum + volume(e), 0)
                            .toLocaleString()}{" "}
                          kg 訓練量
                        </p>
                        {item.session.exercises.map((e) => (
                          <div key={e.exerciseId}>
                            <h3 className="text-sm font-bold">{e.name}</h3>
                            <ul className="mt-1 space-y-1 text-sm text-muted">
                              {e.sets.map((s, i) => (
                                <li key={s.id}>
                                  第 {i + 1} 組：{s.weight ?? "—"} kg × {s.reps ?? "—"} 次 ·{" "}
                                  {s.completed ? "完成" : "未完成"}
                                </li>
                              ))}
                            </ul>
                          </div>
                        ))}
                        <button
                          className={secondary}
                          onClick={() => {
                            setEditing(structuredClone(item.session!));
                            window.scrollTo({ top: 0, behavior: "smooth" });
                          }}
                        >
                          編輯這次訓練
                        </button>
                      </div>
                    </details>
                  </article>
                ) : (
                  <article
                    key={item.id}
                    className={`${card} flex items-center justify-between gap-2`}
                  >
                    <p>
                      <span className="text-xs text-muted">{item.date}</span>
                      <span className="ml-3 font-bold">
                        {item.kind === "coach" ? "教練課" : "Rest"}
                      </span>
                    </p>
                    <Confirm
                      title="取消標記？"
                      description={`取消 ${item.date} 的活動標記。`}
                      onConfirm={async () =>
                        await update((d) => ({
                          ...d,
                          restDays:
                            item.kind === "rest"
                              ? d.restDays.filter((day) => day !== item.date)
                              : d.restDays,
                          coachSessions:
                            item.kind === "coach"
                              ? d.coachSessions.filter((day) => day !== item.date)
                              : d.coachSessions,
                        }))
                      }
                    >
                      <button className={secondary}>取消標記</button>
                    </Confirm>
                  </article>
                ),
              )}
          </>
        )}
      </section>
    </div>
  );
}
