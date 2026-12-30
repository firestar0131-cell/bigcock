import { useEffect, useState, useRef } from "react";
import {
  digest,
  ownerFlag,
  prepare,
  privatePage,
  recover,
  type Kind,
} from "@/lib/fitness/coach-api";
import { coachDraft, requestPlan, requestReview, type Task } from "@/lib/fitness/coach";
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
  const [choice, choose] = useState("");
  const [plan, setPlan] = useState<Task | null>(null);
  const [review, setReview] = useState<Task | null>(null);
  const [error, warn] = useState("");
  const [paste, setPaste] = useState("");
  const [busy, disable] = useState(false);
  const [enabled, enable] = useState(false);
  const lock = useRef(false);
  const template =
    data.templates.find((t) => t.id === choice) ?? data.templates.find((t) => t.exercises.length);
  const latest =
    report ??
    data.sessions.filter((s) => s.finishedAt).sort((a, b) => b.finishedAt! - a.finishedAt!)[0];
  const draft = plan && coachDraft(data, plan);
  const key = "burnlog.coach." + userId + ".";
  useEffect(() => {
    let live = true;
    async function receive() {
      if ((await digest(userId)) !== ownerFlag || !live) return;
      enable(true);
      const fragment = location.hash;
      if (fragment.startsWith("#coach="))
        window.history.replaceState(window.history.state, "", location.pathname + location.search);
      const code = paste || fragment;
      if (!code.startsWith("#coach=") && !paste) return;
      try {
        const res = await recover(code, data, (k) => localStorage.getItem(key + k));
        if (!live) return;
        if (res.kind === "plan") setPlan(res.task);
        else setReview(res.task);
        warn("");
      } catch {
        if (live) warn("回覆與這台裝置的請求不符或已過期。若從主畫面開啟，請切回原 App 貼上回覆。");
      }
    }
    void receive();
    return () => {
      live = false;
    };
  }, [data, userId, key, paste]);
  if (!enabled) return null;
  async function send(kind: Kind) {
    if (lock.current) return;
    lock.current = true;
    disable(true);
    try {
      const payload = kind === "plan" ? requestPlan(template!, data) : requestReview(latest!);
      const { receipt, url } = await prepare(kind, payload);
      localStorage.setItem(key + kind, JSON.stringify(receipt));
      location.assign(url);
    } catch {
      warn("無法開啟陪練，請確認瀏覽器可儲存資料，或使用下方原課表。");
    } finally {
      lock.current = false;
      disable(false);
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
  function quick() {
    if (!template) return;
    const payload = requestPlan(template, data);
    void accept({
      id: crypto.randomUUID(),
      created: new Date().toISOString(),
      payload,
      expired: false,
      reply: {
        note: "",
        items: template.exercises.map((e, i) => ({
          index: i + 1,
          sets: e.sets,
          reps: payload.rows[i]?.[5] ?? e.minReps,
          kg: null,
        })),
      },
    });
  }
  return (
    <section className={card + " space-y-3"}>
      <h2 className="font-bold">萊卡恩陪練</h2>
      {error && (
        <p role="alert" className="text-sm">
          {error}
        </p>
      )}
      {draft && plan?.reply ? (
        <div className="space-y-3">
          <h3 className="font-bold">{draft.name} · 建議菜單</h3>
          <p className="text-sm">{plan.reply.note}</p>
          {draft.exercises.map((e) => (
            <div key={e.exerciseId} className="flex justify-between gap-2 text-sm">
              <span className="min-w-0 break-words">{e.name}</span>
              <span className="shrink-0 tabular-nums">
                {e.sets[0]?.weight == null ? "重量待填" : e.sets[0].weight + " kg"} ·{" "}
                {e.plannedSets} 組 × {e.sets[0]?.reps}
              </span>
            </div>
          ))}
          <p className="text-xs text-muted">
            以表列數值預填，不超過上次有效重量。開始後可調整，需逐組確認。
          </p>
          <button className={primary + " w-full"} disabled={busy} onClick={() => void accept(plan)}>
            接受菜單並開始訓練
          </button>
        </div>
      ) : (
        plan && <p>菜單已失效或格式不符，請重新安排。</p>
      )}
      {review?.reply && (
        <p className="text-sm">
          <strong>完訓評語 · </strong>
          {review.reply.note}
        </p>
      )}
      {latest && (
        <details open={!!report && !review}>
          <summary className="cursor-pointer py-2">
            {latest.date} · {latest.name} 訓練回顧
          </summary>
          <p className="text-xs text-muted">
            只帶入完成的動作、公斤與次數。請在私人 Google 頁確認寄送。
          </p>
          <button
            className={secondary + " mt-2"}
            disabled={busy}
            onClick={() => void send("review")}
          >
            請萊卡恩給評語
          </button>
        </details>
      )}
      {template && (
        <details open={!draft && !report && !review}>
          <summary className="cursor-pointer py-2">
            {draft ? "改排其他菜單" : "安排今日訓練"}
          </summary>
          <select
            aria-label="選擇訓練群組"
            className={input + " w-full"}
            value={template.id}
            onChange={(e) => choose(e.target.value)}
          >
            {data.templates
              .filter((t) => t.exercises.length)
              .map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
          </select>
          <p className="my-2 text-xs text-muted">
            帶入動作、目標組次和上次有效重量與次數。請在私人 Google 頁確認寄送，收到後按「帶回
            BURNLOG」。
          </p>
          <button className={primary + " w-full"} disabled={busy} onClick={() => void send("plan")}>
            請萊卡恩安排菜單
          </button>
          <button className={secondary + " mt-2 w-full"} disabled={busy} onClick={quick}>
            不等回信 · 沿用上次重量開始
          </button>
        </details>
      )}
      <p className="text-xs text-muted">
        連結含訓練資料，請勿分享。請用同一瀏覽器開啟。若使用主畫面 App，請複製回覆貼回此處。
      </p>
      <div className="flex items-center gap-2">
        <a href={privatePage} className="shrink-0 text-sm underline">
          查看回信
        </a>
        <input
          type="text"
          autoComplete="off"
          className={input + " min-w-0 flex-1"}
          aria-label="貼上陪練回覆"
          placeholder="貼上陪練回覆"
          value={paste}
          onChange={(e) => setPaste(e.target.value)}
        />
      </div>
    </section>
  );
}
