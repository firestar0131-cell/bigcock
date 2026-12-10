import { useEffect, useMemo, useRef, useState } from "react";
import type { WeightEntry } from "@/lib/fitness/model";
import type { FitnessUpdate } from "@/lib/fitness/sync";
import { METRICS, measurementLabel } from "@/lib/fitness/body-composition";
import { readFitdaysFile } from "@/lib/fitness/fitdays-file";
import { planFitdaysImport, type ConflictDecision } from "@/lib/fitness/fitdays-merge";
import type { FitdaysParse } from "@/lib/fitness/fitdays";
import { card, input, primary, secondary } from "./shared";

const fieldNames: Record<string, string> = {
  ...Object.fromEntries(METRICS.map((item) => [item.key, item.label])),
  skeletalMusclePercentage: "骨骼肌率",
};
function offsetMinutes(text: string): number | null {
  const match = text.match(/^([+-])(\d{2}):([0-5]\d)$/);
  if (!match) return null;
  const hours = Number(match[2]);
  const minutes = Number(match[3]);
  if (hours > 14 || (hours === 14 && minutes > 0)) return null;
  return (match[1] === "+" ? 1 : -1) * (hours * 60 + minutes);
}
function showCore(entry: WeightEntry) {
  return [
    `${entry.weight.toFixed(2)} kg`,
    entry.bodyFatPercentage == null ? null : `體脂 ${entry.bodyFatPercentage.toFixed(1)}%`,
    entry.fatMass == null ? null : `脂肪 ${entry.fatMass.toFixed(1)} kg`,
    entry.skeletalMusclePercentage == null
      ? null
      : `骨骼肌率 ${entry.skeletalMusclePercentage.toFixed(1)}%`,
    entry.skeletalMuscleMass == null ? null : `骨骼肌重 ${entry.skeletalMuscleMass.toFixed(1)} kg`,
  ]
    .filter(Boolean)
    .join(" · ");
}
const decisionOptions: Record<string, { value: ConflictDecision; label: string }[]> = {
  same_time: [
    { value: "keep_existing", label: "保留既有衝突值，補充空欄" },
    { value: "use_excel", label: "以 Excel 值取代衝突欄位" },
    { value: "keep_both", label: "兩筆都保留" },
    { value: "skip", label: "略過 Excel 這筆" },
  ],
  manual_date: [
    { value: "merge_manual", label: "確認是同次測量，合併並補上時間" },
    { value: "keep_both", label: "不是同次測量，兩筆都保留" },
    { value: "skip", label: "略過 Excel 這筆" },
  ],
  minute_precision: [
    { value: "keep_both", label: "不是同次測量，兩筆都保留" },
    { value: "skip", label: "略過 Excel 這筆" },
  ],
  within_file: [
    { value: "keep_both", label: "保留這筆測量" },
    { value: "skip", label: "略過這筆測量" },
  ],
};

export function FitdaysImport({
  entries,
  update,
}: {
  entries: WeightEntry[];
  update: FitnessUpdate;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [offset, setOffset] = useState("+08:00");
  const [confirmedZone, setConfirmedZone] = useState(false);
  const [skipInvalid, setSkipInvalid] = useState(false);
  const [parsed, setParsed] = useState<FitdaysParse | null>(null);
  const [parsing, setParsing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [decisions, setDecisions] = useState<Record<string, ConflictDecision>>({});
  const savingLock = useRef(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const plan = useMemo(
    () => (parsed ? planFitdaysImport(parsed, entries, decisions) : null),
    [parsed, entries, decisions],
  );
  const minutes = offsetMinutes(offset);

  useEffect(() => {
    if (!file || minutes === null) {
      setParsed(null);
      return;
    }
    let active = true;
    setParsing(true);
    setError("");
    setParsed(null);
    setDecisions({});
    void readFitdaysFile(file, minutes)
      .then((result) => {
        if (active) setParsed(result);
      })
      .catch((cause) => {
        if (active) setError(cause instanceof Error ? cause.message : "檔案無法辨識。");
      })
      .finally(() => {
        if (active) setParsing(false);
      });
    return () => {
      active = false;
    };
  }, [file, minutes]);

  function cancel() {
    setFile(null);
    setParsed(null);
    setDecisions({});
    setError("");
    setMessage("");
    setConfirmedZone(false);
    setSkipInvalid(false);
    if (fileInput.current) fileInput.current.value = "";
  }
  async function confirm() {
    if (
      savingLock.current ||
      !parsed ||
      !plan ||
      !confirmedZone ||
      plan.unresolvedCount ||
      (plan.invalidCount && !skipInvalid) ||
      !(plan.newCount + plan.updateCount)
    )
      return;
    savingLock.current = true;
    setSaving(true);
    setError("");
    setMessage("");
    let added = plan.newCount;
    let updated = plan.updateCount;
    try {
      const saved = await update((current) => {
        const fresh = planFitdaysImport(parsed, current.weights, decisions);
        if (fresh.unresolvedCount || (fresh.invalidCount && !skipInvalid))
          throw new Error("匯入預覽已變更");
        added = fresh.newCount;
        updated = fresh.updateCount;
        return { ...current, weights: fresh.nextWeights };
      });
      if (!saved)
        throw new Error(
          "整批寫入未獲確認，不會只儲存部分筆數。請按上方「重新載入雲端資料」，重新檢查預覽後安全重試。",
        );
      setMessage(
        `匯入完成：新增 ${added} 筆、補充或更新 ${updated} 筆。再次匯入同一檔案會重新比對。`,
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "匯入失敗。請重新載入後重試。");
    } finally {
      savingLock.current = false;
      setSaving(false);
    }
  }

  return (
    <details className={`${card} space-y-3`}>
      <summary className="min-h-11 cursor-pointer py-3 font-bold">匯入 Fitdays Excel</summary>
      <p className="text-xs leading-relaxed text-muted">
        檔案只在此瀏覽器解析。預覽確認後，才儲存到目前登入的帳號。支援 XLSX 與 UTF-8 CSV，單檔最多
        10 MB。
      </p>
      <label className="block text-sm">
        選擇檔案
        <input
          ref={fileInput}
          className={`${input} mt-1 file:mr-2`}
          type="file"
          accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
          onChange={(event) => {
            setMessage("");
            setConfirmedZone(false);
            setSkipInvalid(false);
            setFile(event.target.files?.[0] ?? null);
          }}
        />
      </label>
      <div
        className="rounded-xl border border-dashed border-ink/25 p-4 text-center text-xs text-muted"
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          setMessage("");
          setConfirmedZone(false);
          setSkipInvalid(false);
          setFile(event.dataTransfer.files[0] ?? null);
        }}
      >
        也可將 XLSX 或 CSV 拖曳至此
      </div>
      <label className="block text-sm">
        測量所在地的 UTC 時差（檔案沒有時區）
        <input
          className={`${input} mt-1`}
          type="text"
          inputMode="text"
          pattern="[+-][0-9]{2}:[0-5][0-9]"
          value={offset}
          onChange={(event) => {
            setOffset(event.target.value);
            setConfirmedZone(false);
          }}
          placeholder="+08:00"
          aria-describedby="fitdays-timezone-help"
        />
      </label>
      <p id="fitdays-timezone-help" className="text-xs text-muted">
        台灣為 +08:00。若測量發生於其他地區，請依當時當地時差修改；這會影響重複紀錄比對。
      </p>
      {minutes === null && (
        <p role="alert" className="text-sm text-destructive">
          請填入有效時差，例如 +08:00。
        </p>
      )}
      {parsing && (
        <p role="status" className="text-sm">
          正在本地解析檔案…
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {parsed && plan && (
        <div className="space-y-3">
          <p className="text-xs text-muted">
            工作表：{parsed.sheetName} · 欄位：{parsed.headers.filter(Boolean).join("、")}
          </p>
          <div className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
            {[
              ["檔案總紀錄", plan.totalRows],
              ["檔案內重複", plan.internalDuplicates],
              ["預計新增", plan.newCount],
              ["已存在", plan.existingCount],
              ["預計補充／更新", plan.updateCount],
              ["衝突", plan.conflictCount],
              ["無效紀錄", plan.invalidCount],
              ["檔案內欄位合併", plan.internalMerged],
            ].map(([label, count]) => (
              <div key={label} className="rounded-xl bg-ink/5 p-2">
                <p className="text-xs text-muted">{label}</p>
                <p className="font-bold tabular-nums">{count}</p>
              </div>
            ))}
          </div>
          <div
            className="max-h-48 overflow-y-auto rounded-xl bg-ink/5 p-3 text-xs"
            aria-label="匯入預覽"
          >
            {plan.items.map((item) => (
              <p key={item.key} className="border-b border-ink/10 py-1">
                第 {item.rowNumbers.join("、")} 列 · {measurementLabel(item.entry)} ·{" "}
                {showCore(item.entry)} ·{" "}
                {item.action === "new"
                  ? "新增"
                  : item.action === "existing"
                    ? "已存在"
                    : item.action === "update"
                      ? "補充／更新"
                      : item.action === "skip"
                        ? "略過"
                        : "待處理衝突"}
              </p>
            ))}
          </div>
          {plan.items
            .filter((item) => item.conflictKind)
            .map((item) => {
              const target = entries.find((entry) => entry.id === item.targetId);
              const other = plan.items.find(
                (candidate) =>
                  candidate.key !== item.key &&
                  candidate.entry.measuredAt === item.entry.measuredAt,
              );
              const comparison =
                target ?? (item.conflictKind === "within_file" ? other?.entry : undefined);
              return (
                <div key={item.key} className="rounded-xl border border-destructive/40 p-3 text-sm">
                  <p className="font-bold">
                    第 {item.rowNumbers.join("、")} 列：
                    {item.conflictKind === "minute_precision"
                      ? "可能與圖片報告相同（圖片時間精確至秒）"
                      : item.conflictKind === "manual_date"
                        ? "可能與舊手動紀錄相同（舊紀錄沒有時間）"
                        : item.conflictKind === "within_file"
                          ? "檔案內同時間不同數值"
                          : "同時間數值衝突"}
                  </p>
                  <p className="text-xs">Excel：{showCore(item.entry)}</p>
                  {comparison && (
                    <p className="text-xs">
                      {item.conflictKind === "within_file" ? "另一筆" : "既有"}：
                      {showCore(comparison)}
                    </p>
                  )}
                  {!!item.conflictFields?.length && (
                    <p className="text-xs text-muted">
                      不同欄位：
                      {item.conflictFields.map((field) => fieldNames[field] ?? field).join("、")}
                    </p>
                  )}
                  <label className="mt-2 block">
                    處理方式
                    <select
                      className={`${input} mt-1`}
                      value={decisions[item.key] ?? ""}
                      onChange={(event) =>
                        setDecisions((current) => ({
                          ...current,
                          [item.key]: event.target.value as ConflictDecision,
                        }))
                      }
                    >
                      <option value="">請選擇</option>
                      {item.conflictKind === "minute_precision" &&
                        item.matchCandidateIds?.map((id) => {
                          const candidate = entries.find((entry) => entry.id === id);
                          return candidate ? (
                            <option key={id} value={`merge:${id}`}>
                              確認合併至 {measurementLabel(candidate)} ·{" "}
                              {candidate.weight.toFixed(2)} kg
                            </option>
                          ) : null;
                        })}
                      {(decisionOptions[item.conflictKind!] ?? []).map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              );
            })}
          {!!parsed.invalid.length && (
            <div className="rounded-xl bg-destructive/10 p-3 text-sm">
              <p className="font-bold">無效列</p>
              {parsed.invalid.map((item) => (
                <p key={item.rowNumber}>
                  第 {item.rowNumber} 列：{item.reason}
                </p>
              ))}
              <label className="mt-2 flex gap-2">
                <input
                  type="checkbox"
                  checked={skipInvalid}
                  onChange={(event) => setSkipInvalid(event.target.checked)}
                />
                我確認略過無效列
              </label>
            </div>
          )}
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              checked={confirmedZone}
              onChange={(event) => setConfirmedZone(event.target.checked)}
            />
            我確認檔案中的測量時間使用上方時差，並已檢查新增、補充與衝突預覽。
          </label>
          <div className="flex gap-2">
            <button
              type="button"
              className={`${primary} flex-1`}
              disabled={
                saving ||
                parsing ||
                !confirmedZone ||
                !!plan.unresolvedCount ||
                (!!plan.invalidCount && !skipInvalid) ||
                !(plan.newCount + plan.updateCount)
              }
              onClick={confirm}
            >
              {saving ? "正在儲存…" : "確認匯入"}
            </button>
            <button type="button" className={secondary} disabled={saving} onClick={cancel}>
              取消
            </button>
          </div>
          {message && (
            <p role="status" className="text-sm">
              {message}
            </p>
          )}
        </div>
      )}
    </details>
  );
}
