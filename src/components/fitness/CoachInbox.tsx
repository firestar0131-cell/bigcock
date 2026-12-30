import { useEffect, useState, useRef } from "react";
import { digest, ownerFlag, type Kind } from "@/lib/fitness/coach-api";
import { afterWorkout, inbox, pendingReview } from "@/lib/fitness/coach-cloud";
import { coachDraft, dailyRequest, requestReview, type Task } from "@/lib/fitness/coach";
import type { FitnessData, WorkoutSession } from "@/lib/fitness/model";
import type { FitnessUpdate } from "@/lib/fitness/sync";
import { card, input, primary, secondary } from "./shared";

export function CoachInbox({
  data,
  update,
  report,
  reset,
  userId,
}: {
  data: FitnessData;
  update: FitnessUpdate;
  report: WorkoutSession | null;
  reset: () => void;
  userId: string;
}) {
  const [message, writeMessage] = useState("");
  const [plan, setPlan] = useState<Task | null>(null);
  const [review, setReview] = useState<Task | null>(null);
  const [error, warn] = useState("");
  const [revision, refresh] = useState(0);
  const [offline, disconnected] = useState(false);
  const [busy, disable] = useState(false);
  const [enabled, enable] = useState(false);
  const lock = useRef(false);
  const latest =
    report ??
    data.sessions.filter((s) => s.finishedAt).sort((a, b) => b.finishedAt! - a.finishedAt!)[0];
  const draft = plan && coachDraft(data, plan);
  const waiting = (task: Task | null) => !!task && !task.reply && !task.expired;
  const currentReview = review && review.payload.ref === latest?.id ? review : null;
  const previouslyUsed = plan && data.sessions.some((s) => s.id === plan.id);
  useEffect(() => {
    let live = true,
      reading = false;
    let timer: number | undefined;
    async function receive() {
      if (reading || document.hidden || !live) return;
      reading = true;
      window.clearTimeout(timer);
      try {
        if ((await digest(userId)) !== ownerFlag || !live) return;
        enable(true);
        if (!report && latest && pendingReview(userId, latest)) await afterWorkout(userId, latest);
        const next = await inbox();
        if (!live || lock.current) return;
        if (!next) {
          enable(false);
          return;
        }
        disconnected(false);
        setPlan(next.plan ?? null);
        setReview(next.review ?? null);
        if (waiting(next.plan ?? null) || waiting(next.review ?? null))
          timer = window.setTimeout(receive, 15000);
      } catch {
        if (live) {
          disconnected(true);
          timer = window.setTimeout(receive, 45000);
        }
      } finally {
        reading = false;
      }
    }
    void receive();
    document.addEventListener("visibilitychange", receive);
    window.addEventListener("pageshow", receive);
    return () => {
      live = false;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", receive);
      window.removeEventListener("pageshow", receive);
    };
  }, [userId, revision, report, latest]);
  if (!enabled) return null;
  async function send(kind: Kind) {
    if (lock.current) return;
    lock.current = true;
    disable(true);
    warn("");
    try {
      const payload = kind === "plan" ? dailyRequest(data, message) : requestReview(latest!);
      if (payload.rows.length > 40 || JSON.stringify(payload).length > 22000) {
        warn("資料超過收件匣容量，請縮短留言或使用自由訓練。");
        return;
      }
      const next = await inbox(kind, payload);
      if (!next) throw Error("permission");
      setPlan(next.plan ?? null);
      setReview(next.review ?? null);
      if (kind === "plan") {
        writeMessage("");
        reset();
      }
    } catch (err) {
      warn(
        err instanceof Error && err.message === "already requested"
          ? "已有請求，正在更新。"
          : err instanceof Error && err.message === "limit"
            ? "24 小時內已達 12 封上限。"
            : "無法確認送出，請更新收件匣或稍後重試。",
      );
    } finally {
      lock.current = false;
      disable(false);
      refresh((n) => n + 1);
    }
  }
  async function accept(source: Task) {
    if (lock.current) return;
    lock.current = true;
    disable(true);
    const ok = await update((d) => {
      const next = coachDraft(d, source);
      if (!next) throw Error("stale");
      return { ...d, draft: next };
    });
    if (ok) {
      reset();
      window.scrollTo({ top: 0 });
    } else {
      warn("未能開始，請重新確認課表和連線。");
      lock.current = false;
      disable(false);
    }
  }
  return (
    <section className={card + " space-y-3"}>
      <div className="flex justify-between items-center">
        <h2 className="font-bold">萊卡恩陪練</h2>
        <button
          className="text-sm min-h-11 underline"
          disabled={busy}
          onClick={() => {
            warn("");
            refresh((n) => n + 1);
          }}
        >
          更新收件匣
        </button>
      </div>
      {offline && <p role="status">暫時無法連線，會自動重試。可直接使用下方課表。</p>}
      {waiting(plan) && (
        <p role="status">正在安排菜單，回信會自動顯示。可以先離開，15 分鐘內未收到即可重試。</p>
      )}
      {error && (
        <p role="alert" className="text-sm">
          {error}
        </p>
      )}
      {draft && plan?.reply ? (
        <div className="space-y-3">
          <h3 className="font-bold">{draft.name} · 建議菜單</h3>
          <p className="text-sm">{plan.reply.note}</p>
          {draft.exercises.map((e, i) => (
            <div key={e.exerciseId} className="flex justify-between gap-2 text-sm">
              <span className="min-w-0 break-words">
                {i + 1}. {e.name}
              </span>
              <span className="shrink-0 tabular-nums">
                {e.sets[0]?.weight == null ? "重量待填" : e.sets[0].weight + " kg"} ·{" "}
                {e.plannedSets} 組 × {e.sets[0]?.reps ?? e.maxReps} 次<br />
                休息 {e.restSeconds} 秒
              </span>
            </div>
          ))}
          <p className="text-xs text-muted">
            重量會預填，可自行調整。次數為提示，請逐組填寫實際次數。
          </p>
          <button className={primary + " w-full"} disabled={busy} onClick={() => void accept(plan)}>
            接受菜單並開始訓練
          </button>
        </div>
      ) : (
        plan && !previouslyUsed && !waiting(plan) && <p>菜單已失效或格式不符，請重新安排。</p>
      )}
      {currentReview?.reply && (
        <div role="status" className="space-y-1 text-sm">
          <strong>
            {latest?.date} · {latest?.name} 完訓評語
          </strong>
          <p>{currentReview.reply.note}</p>
        </div>
      )}
      {waiting(currentReview) && <p role="status">已送出完訓摘要，萊卡恩的評語會自動顯示。</p>}
      {latest && !currentReview?.reply && !waiting(currentReview) && (
        <details open={!!report}>
          <summary className="cursor-pointer py-2">
            {latest.date} · {latest.name} 訓練回顧
          </summary>
          <button
            disabled={busy}
            className={secondary + " mt-2"}
            onClick={() => void send("review")}
          >
            {currentReview?.expired ? "重新請求評語" : "請萊卡恩給評語"}
          </button>
        </details>
      )}
      <label className="block text-sm">
        給萊卡恩的話（選填）
        <textarea
          className={input + " mt-2 w-full min-h-24"}
          maxLength={500}
          value={message}
          onChange={(e) => writeMessage(e.target.value)}
          placeholder="例如：今天想練背，昨天腿部還很痠。"
        />
      </label>
      <p className="text-xs text-muted">
        按下後透過 Gmail 寄出留言、動作庫、各動作上次表現與強度，以及含今天在內 7
        天的體重與體組成數值。
      </p>
      <button
        className={primary + " w-full"}
        disabled={busy || waiting(plan) || !data.exerciseLibrary.length}
        onClick={() => void send("plan")}
      >
        生成今日訓練菜單
      </button>
      <p className="text-xs text-muted">
        完訓儲存後會自動寄出已完成的動作、重量、次數與所選強度。收件匣保留 24 小時。
      </p>
    </section>
  );
}
