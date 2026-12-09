import { useState } from "react";
import {
  completedSessions,
  completedCounts,
  groupColor,
  monthDays,
  sessionsOnDate,
} from "@/lib/fitness/calendar";
import { localDate, type WorkoutSession, type WorkoutTemplate } from "@/lib/fitness/model";
import { card, secondary } from "./shared";

const weekdays = ["日", "一", "二", "三", "四", "五", "六"];
const colors = [
  "bg-halo/35 text-ink",
  "bg-halo2/35 text-ink",
  "bg-halo3/35 text-ink",
  "bg-blue-500/20 text-ink",
  "bg-violet-500/20 text-ink",
  "bg-orange-500/20 text-ink",
];

export function WorkoutHistoryCalendar({
  sessions,
  templates,
  onOpen,
}: {
  sessions: WorkoutSession[];
  templates: WorkoutTemplate[];
  onOpen: (id: string) => void;
}) {
  const today = localDate();
  const [month, setMonth] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const [selected, setSelected] = useState<string | null>(null);
  const finished = completedSessions(sessions);
  const byDate = new Map<string, WorkoutSession[]>();
  for (const session of finished) {
    byDate.set(session.date, [...(byDate.get(session.date) ?? []), session]);
  }
  const templateIds = templates.map((template) => template.id);
  const selectedSessions = selected ? sessionsOnDate(finished, selected) : [];
  const changeMonth = (delta: number) => {
    setMonth((current) => new Date(current.getFullYear(), current.getMonth() + delta, 1));
    setSelected(null);
  };

  return (
    <div className="space-y-4">
      <div className={`${card} space-y-3`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-disp text-lg font-bold" aria-live="polite">
            {month.getFullYear()} 年 {month.getMonth() + 1} 月
          </h3>
          <div className="flex gap-1">
            <button
              type="button"
              className={secondary}
              aria-label="上一個月"
              onClick={() => changeMonth(-1)}
            >
              ‹
            </button>
            <button
              type="button"
              className={secondary}
              onClick={() => {
                const now = new Date();
                setMonth(new Date(now.getFullYear(), now.getMonth(), 1));
                setSelected(localDate(now));
              }}
            >
              今天
            </button>
            <button
              type="button"
              className={secondary}
              aria-label="下一個月"
              onClick={() => changeMonth(1)}
            >
              ›
            </button>
          </div>
        </div>
        <div className="grid grid-cols-7 gap-1 text-center text-xs text-muted" aria-hidden="true">
          {weekdays.map((day) => (
            <span key={day}>{day}</span>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-1">
          {monthDays(month.getFullYear(), month.getMonth()).map((date, index) => {
            if (!date) return <div key={`empty-${index}`} />;
            const daySessions = byDate.get(date) ?? [];
            const visible = daySessions.slice(0, 2);
            return (
              <button
                type="button"
                key={date}
                aria-label={`${date}，${daySessions.length} 次訓練`}
                aria-pressed={selected === date}
                aria-current={date === today ? "date" : undefined}
                onClick={() => setSelected(date)}
                className={`min-h-20 min-w-0 rounded-lg border p-1 text-left text-xs focus-visible:outline-2 focus-visible:outline-ink ${selected === date ? "border-ink bg-ink/5" : "border-ink/10"} ${date === today ? "ring-2 ring-halo" : ""}`}
              >
                <span
                  className={`inline-flex size-6 items-center justify-center rounded-full ${date === today ? "bg-ink text-paper" : ""}`}
                >
                  {Number(date.slice(-2))}
                </span>
                <span className="mt-1 block space-y-0.5">
                  {visible.map((session) => (
                    <span
                      key={session.id}
                      className={`block truncate rounded px-1 py-0.5 font-semibold ${colors[groupColor(session.templateId, templateIds)]!}`}
                      title={session.name}
                    >
                      {session.name}
                    </span>
                  ))}
                  {daySessions.length > 2 && (
                    <span className="block text-center font-bold">+{daySessions.length - 2}</span>
                  )}
                </span>
              </button>
            );
          })}
        </div>
      </div>
      {selected && (
        <section className="space-y-3" aria-live="polite">
          <h3 className="font-bold">{selected} 訓練紀錄</h3>
          {selectedSessions.length === 0 && (
            <p className="text-sm text-muted">這天沒有完成的訓練。</p>
          )}
          {selectedSessions.map((session) => {
            const counts = completedCounts(session);
            const started = new Date(session.startedAt);
            const finishedAt = session.finishedAt === null ? null : new Date(session.finishedAt);
            return (
              <article key={session.id} className={`${card} space-y-3`}>
                <h4
                  className={`inline-block rounded px-2 py-1 font-bold ${colors[groupColor(session.templateId, templateIds)]!}`}
                >
                  {session.name}
                </h4>
                <p className="text-sm text-muted">
                  {started.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                  {finishedAt &&
                    `–${finishedAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} · ${Math.max(1, Math.round((session.finishedAt! - session.startedAt) / 60000))} 分鐘`}
                  {` · ${counts.exercises} 個完成動作 · ${counts.sets} 組完成`}
                </p>
                {session.exercises.map((exercise) => (
                  <div key={exercise.exerciseId} className="text-sm">
                    <p className="font-semibold">{exercise.name}</p>
                    <ul className="text-muted">
                      {exercise.sets.map((set, index) => (
                        <li key={set.id}>
                          第 {index + 1} 組：{set.weight ?? "—"} kg × {set.reps ?? "—"} 次 ·{" "}
                          {set.completed ? "完成" : "未完成"}
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
                <button type="button" className={secondary} onClick={() => onOpen(session.id)}>
                  查看完整訓練紀錄
                </button>
              </article>
            );
          })}
        </section>
      )}
    </div>
  );
}
