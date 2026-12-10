import { useEffect, useRef, useState } from "react";
import type { FitnessUpdate } from "@/lib/fitness/sync";
import type { BodyMetric, WeightEntry } from "@/lib/fitness/model";
import { METRICS, measurementLabel } from "@/lib/fitness/body-composition";
import {
  IMAGE_FIELDS,
  findImageMatches,
  mergeImageDraft,
  parseReportTime,
  validateImageDraft,
  type ImageDraft,
} from "@/lib/fitness/fitdays-image";
import type { OcrReport } from "@/lib/fitness/fitdays-ocr";
import { card, input, primary, secondary } from "./shared";

type Item = {
  id: string;
  file: File;
  url: string;
  state: "queued" | "reading" | "ready" | "failed" | "saved";
  progress: number;
  report?: OcrReport;
  values: Partial<Record<BodyMetric, string>>;
  wallTime: string;
  targetId: string;
  replacements: BodyMetric[];
  error: string;
};
const fieldLabels = Object.fromEntries(
  METRICS.map((metric) => [metric.key, metric.label]),
) as Record<BodyMetric, string>;
function offsetValue(text: string) {
  const match = text.match(/^([+-])(\d{2}):([0-5]\d)$/);
  if (!match || Number(match[2]) > 14 || (Number(match[2]) === 14 && Number(match[3]) > 0))
    return null;
  return (match[1] === "+" ? 1 : -1) * (Number(match[2]) * 60 + Number(match[3]));
}
function wallInput(iso: string, offset: number) {
  return new Date(Date.parse(iso) + offset * 60_000).toISOString().slice(0, 19);
}
function draftFor(item: Item, offset: number): ImageDraft {
  const match = item.wallTime.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/);
  const measuredAt = match
    ? parseReportTime(
        `${match[3]}/${match[2]}/${match[1]} ${match[4]}:${match[5]}:${match[6] ?? "00"}`,
        offset,
      )
    : null;
  return {
    measuredAt: measuredAt ?? "",
    offsetMinutes: offset,
    values: Object.fromEntries(
      IMAGE_FIELDS.map((key) => [key, item.values[key]?.trim() ? Number(item.values[key]) : null]),
    ),
  };
}

export function FitdaysImageImport({
  entries,
  update,
}: {
  entries: WeightEntry[];
  update: FitnessUpdate;
}) {
  const [items, setItems] = useState<Item[]>([]);
  const [offset, setOffset] = useState("+08:00");
  const [processing, setProcessing] = useState(false);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const lock = useRef(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const itemsRef = useRef<Item[]>([]);
  itemsRef.current = items;
  useEffect(
    () => () => {
      for (const item of itemsRef.current) URL.revokeObjectURL(item.url);
    },
    [],
  );
  const minutes = offsetValue(offset);
  function changeItem(id: string, patch: Partial<Item>) {
    setItems((current) => current.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  }
  function addFiles(files: FileList | File[]) {
    setNotice("");
    const accepted = Array.from(files).slice(0, 20);
    setItems((current) => [
      ...current,
      ...accepted.map((file): Item => ({
        id: crypto.randomUUID(),
        file,
        url: URL.createObjectURL(file),
        state: "queued",
        progress: 0,
        values: {},
        wallTime: "",
        targetId: "",
        replacements: [],
        error: "",
      })),
    ]);
    if (fileInput.current) fileInput.current.value = "";
  }
  async function readAll() {
    if (processing || minutes === null) return;
    setProcessing(true);
    const queued = items.filter((item) => item.state === "queued" || item.state === "failed");
    for (const item of queued) {
      changeItem(item.id, { state: "reading", progress: 0, error: "" });
      try {
        const { recognizeFitdaysReport } = await import("@/lib/fitness/fitdays-ocr");
        const report = await recognizeFitdaysReport(item.file, minutes, (percent) =>
          changeItem(item.id, { progress: percent }),
        );
        const values = Object.fromEntries(
          IMAGE_FIELDS.map((key) => [
            key,
            report.values[key] == null ? "" : String(report.values[key]),
          ]),
        ) as Item["values"];
        const wallTime = report.measuredAt ? wallInput(report.measuredAt, minutes) : "";
        const draft: ImageDraft = {
          measuredAt: report.measuredAt ?? "",
          offsetMinutes: minutes,
          values: report.values,
        };
        const matches = findImageMatches(draft, entries);
        changeItem(item.id, {
          state: "ready",
          report,
          values,
          wallTime,
          targetId:
            matches.length === 1 && !matches[0]!.differences.length ? matches[0]!.entry.id : "",
          progress: 100,
        });
      } catch (error) {
        changeItem(item.id, {
          state: "failed",
          error: error instanceof Error ? error.message : "圖片無法辨識。",
        });
      }
    }
    setProcessing(false);
  }
  async function saveItem(item: Item) {
    if (lock.current || minutes === null || item.state !== "ready") return;
    const draft = draftFor(item, minutes);
    const issues = validateImageDraft(draft);
    if (issues.length) {
      changeItem(item.id, { error: issues.join("；") });
      return;
    }
    const matches = findImageMatches(draft, entries);
    if (
      item.targetId === "new" &&
      matches.some(({ entry }) =>
        IMAGE_FIELDS.every(
          (field) =>
            draft.values[field] == null ||
            (entry[field] != null && Math.abs(entry[field]! - draft.values[field]!) < 0.01),
        ),
      )
    ) {
      changeItem(item.id, { error: "這張報告的有效數值已存在，請選擇既有紀錄，避免重複建立。" });
      return;
    }
    if (matches.length && !item.targetId) {
      changeItem(item.id, { error: "找到可能相同的測量，請先選擇配對紀錄或明確選擇建立新紀錄。" });
      return;
    }
    if (item.targetId !== "new" && !matches.some(({ entry }) => entry.id === item.targetId)) {
      changeItem(item.id, { error: "測量時間或數值已變更，請重新選擇配對紀錄。" });
      return;
    }
    lock.current = true;
    setSavingId(item.id);
    changeItem(item.id, { error: "" });
    try {
      const saved = await update((current) => {
        const target =
          item.targetId === "new"
            ? undefined
            : current.weights.find((entry) => entry.id === item.targetId);
        if (item.targetId && item.targetId !== "new" && !target)
          throw new Error("配對紀錄已變更，請重新檢查。 ");
        const next = mergeImageDraft(draft, target, item.replacements);
        return {
          ...current,
          weights: [...current.weights.filter((entry) => entry.id !== target?.id), next],
        };
      });
      if (!saved) throw new Error("儲存未完成，請重新載入雲端資料後重試。 ");
      changeItem(item.id, { state: "saved" });
      setNotice("已儲存確認後的數值；報告圖片未上傳或永久保存。 ");
    } catch (error) {
      changeItem(item.id, { error: error instanceof Error ? error.message : "儲存失敗，請重試。" });
    } finally {
      lock.current = false;
      setSavingId(null);
    }
  }
  return (
    <details className={`${card} space-y-3`}>
      <summary className="min-h-11 cursor-pointer py-3 font-bold">匯入 Fitdays 報告圖片</summary>
      <p className="text-xs text-muted">
        目前支援繁體中文完整報告 PNG／JPEG。圖片僅在此瀏覽器辨識；逐筆確認後才儲存數值。
      </p>
      <label className="block text-sm">
        測量所在地 UTC 時差
        <input
          className={`${input} mt-1`}
          value={offset}
          onChange={(event) => setOffset(event.target.value)}
          aria-label="測量所在地 UTC 時差"
        />
      </label>
      {minutes === null && (
        <p role="alert" className="text-sm text-destructive">
          請輸入有效時差，例如 +08:00。
        </p>
      )}
      <label className="block text-sm">
        選擇報告圖片（最多一次 20 張）
        <input
          ref={fileInput}
          className={`${input} mt-1`}
          type="file"
          accept="image/png,image/jpeg"
          multiple
          onChange={(event) => event.target.files && addFiles(event.target.files)}
        />
      </label>
      {!!items.length && (
        <p className="text-xs text-muted">已選擇 {items.length} 張報告；檔名及辨識狀態列在下方。</p>
      )}
      {!!items.length && (
        <button
          type="button"
          className={secondary}
          disabled={processing || minutes === null}
          onClick={readAll}
        >
          開始／重試辨識
        </button>
      )}
      {processing && (
        <p role="status" className="text-sm">
          正在逐張辨識，請保持頁面開啟…
        </p>
      )}
      {notice && (
        <p role="status" className="text-sm">
          {notice}
        </p>
      )}
      {items.map((item, index) => {
        const draft = minutes === null ? null : draftFor(item, minutes);
        const matches = draft ? findImageMatches(draft, entries) : [];
        const selected = entries.find((entry) => entry.id === item.targetId);
        const conflicts =
          selected && draft
            ? IMAGE_FIELDS.filter(
                (field) =>
                  draft.values[field] != null &&
                  selected[field] != null &&
                  Math.abs(draft.values[field]! - selected[field]!) >
                    (field === "skeletalMuscleMass" &&
                    selected.provenance?.skeletalMuscleMass?.calculated
                      ? 0.06
                      : 0.11),
              )
            : [];
        const issues = draft && item.state === "ready" ? validateImageDraft(draft) : [];
        return (
          <section key={item.id} className="space-y-3 rounded-xl border border-ink/15 p-3 text-sm">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-bold">
                報告 {index + 1} · {item.file.name}
              </h3>
              <span>
                {item.state === "saved"
                  ? "已儲存"
                  : item.state === "failed"
                    ? "辨識失敗"
                    : item.state === "reading"
                      ? `${item.progress}%`
                      : item.state === "ready"
                        ? "待確認"
                        : "待辨識"}
              </span>
            </div>
            {item.state === "reading" && (
              <progress
                className="w-full"
                value={item.progress}
                max={100}
                aria-label={`${item.file.name} 辨識進度`}
              />
            )}
            {(item.state === "ready" || item.state === "saved") && (
              <>
                <img
                  src={item.url}
                  alt="待核對的 Fitdays 原始報告"
                  className="max-h-72 w-auto max-w-full rounded-lg border border-ink/10 object-contain"
                />
                <label className="block">
                  測量日期與時間（可修正秒數）
                  <input
                    className={`${input} mt-1`}
                    type="datetime-local"
                    step="1"
                    value={item.wallTime}
                    disabled={item.state === "saved"}
                    onChange={(event) => changeItem(item.id, { wallTime: event.target.value })}
                  />
                </label>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {IMAGE_FIELDS.map((field) => {
                    const ocr = item.report?.fields[field];
                    return (
                      <label key={field} className="block">
                        {fieldLabels[field]} {field === "bodyFatPercentage" ? "%" : "kg"}
                        {(!ocr?.value || ocr.confidence < 50) && (
                          <span className="ml-1 text-xs text-destructive">請核對</span>
                        )}
                        <input
                          className={`${input} mt-1`}
                          type="number"
                          inputMode="decimal"
                          step="any"
                          value={item.values[field] ?? ""}
                          disabled={item.state === "saved"}
                          onChange={(event) =>
                            changeItem(item.id, {
                              values: { ...item.values, [field]: event.target.value },
                            })
                          }
                        />
                        {ocr && (
                          <span className="mt-1 block text-xs text-muted">
                            辨識：{ocr.text || "無"}
                          </span>
                        )}
                      </label>
                    );
                  })}
                </div>
                <details>
                  <summary className="cursor-pointer">查看辨識裁切區域</summary>
                  <div className="grid grid-cols-2 gap-2">
                    {Object.entries(item.report?.fields ?? {}).map(([key, field]) => (
                      <div key={key}>
                        <p>{key}</p>
                        <img src={field.preview} alt={`${key} 辨識區域`} />
                      </div>
                    ))}
                  </div>
                </details>
                {!!matches.length && (
                  <p className="text-xs text-muted">
                    找到 {matches.length} 筆同分鐘、體重吻合的可能紀錄；請確認是否為同次測量。
                  </p>
                )}
                <label className="block">
                  配對方式
                  <select
                    className={`${input} mt-1`}
                    value={item.targetId}
                    disabled={item.state === "saved"}
                    onChange={(event) =>
                      changeItem(item.id, { targetId: event.target.value, replacements: [] })
                    }
                  >
                    <option value="">請選擇</option>
                    <option value="new">建立新紀錄（確認不是同次測量）</option>
                    {matches.map(({ entry }) => (
                      <option key={entry.id} value={entry.id}>
                        {measurementLabel(entry)} · {entry.weight.toFixed(2)} kg
                      </option>
                    ))}
                  </select>
                </label>
                {!!conflicts.length && (
                  <div className="rounded-lg border border-destructive/40 p-2">
                    <p className="font-bold">數值衝突：預設保留既有數值</p>
                    {conflicts.map((field) => (
                      <label key={field} className="mt-2 flex gap-2">
                        <input
                          type="checkbox"
                          checked={item.replacements.includes(field)}
                          disabled={item.state === "saved"}
                          onChange={(event) =>
                            changeItem(item.id, {
                              replacements: event.target.checked
                                ? [...item.replacements, field]
                                : item.replacements.filter((key) => key !== field),
                            })
                          }
                        />
                        以圖片 {draft?.values[field]} 取代既有 {selected?.[field]}{" "}
                        {fieldLabels[field]}
                        {field === "skeletalMuscleMass" &&
                        selected?.provenance?.skeletalMuscleMass?.calculated
                          ? "（既有值為 Excel 換算）"
                          : ""}
                      </label>
                    ))}
                  </div>
                )}
                {!!issues.length && (
                  <p role="alert" className="text-destructive">
                    {issues.join("；")}
                  </p>
                )}
                {item.state === "ready" && (
                  <button
                    type="button"
                    className={primary}
                    disabled={savingId !== null || !!issues.length || !item.targetId}
                    onClick={() => saveItem(item)}
                  >
                    {savingId === item.id ? "正在儲存…" : "確認這張報告並儲存"}
                  </button>
                )}
              </>
            )}
            {item.error && (
              <p role="alert" className="text-destructive">
                {item.error}
              </p>
            )}
            {item.state !== "reading" && item.state !== "saved" && (
              <button
                type="button"
                className={secondary}
                onClick={() => {
                  URL.revokeObjectURL(item.url);
                  setItems((current) => current.filter((row) => row.id !== item.id));
                }}
              >
                移除這張圖片
              </button>
            )}
          </section>
        );
      })}
    </details>
  );
}
