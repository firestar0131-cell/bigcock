import type { FitnessUpdate } from "@/lib/fitness/sync";
import { useEffect, useState } from "react";
import { subMonths } from "date-fns";
import {
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  localDate,
  shiftDate,
  validDate,
  weeklyTrend,
  type FitnessData,
  type BodyMetric,
  type WeightEntry,
} from "@/lib/fitness/model";
import { BodyCompositionDashboard } from "./BodyCompositionDashboard";
import { FitdaysImport } from "./FitdaysImport";
import { FitdaysImageImport } from "./FitdaysImageImport";
import { METRICS, measurementInputValue, measurementLabel } from "@/lib/fitness/body-composition";
import { parseFitdaysTime } from "@/lib/fitness/fitdays";
import { card, input, primary, secondary, Confirm, Empty } from "./shared";

type Props = { data: FitnessData; update: FitnessUpdate; targetEntryId?: string | null };
export function WeightChart({ entries }: { entries: WeightEntry[] }) {
  const [range, setRange] = useState("4w");
  const today = localDate();
  const cutoff =
    range === "all"
      ? "0000-01-01"
      : range === "4w"
        ? shiftDate(today, -27)
        : localDate(subMonths(new Date(`${today}T12:00:00`), 3));
  const measurements = entries
    .filter((e) => e.date >= cutoff && e.date <= today)
    .sort((a, b) => a.date.localeCompare(b.date));
  const weekly = weeklyTrend(entries.filter((e) => e.date <= today));
  const points = new Map<
    string,
    {
      date: string;
      timestamp: number;
      weight: number | null;
      average: number | null;
      count?: number;
    }
  >();
  for (const e of measurements)
    points.set(e.date, {
      date: e.date,
      timestamp: new Date(`${e.date}T12:00:00`).getTime(),
      weight: e.weight,
      average: null,
    });
  // Include empty calendar weeks as explicit nulls so the average line never bridges missing weeks.
  if (measurements.length) {
    const firstWeek = weekly.find((w) => shiftDate(w.date, 6) >= cutoff)?.date;
    for (let date = firstWeek ?? today; date <= today; date = shiftDate(date, 7)) {
      const week = weekly.find((w) => w.date === date);
      const displayDate = date < cutoff ? cutoff : date;
      const existing = points.get(displayDate);
      points.set(displayDate, {
        date: displayDate,
        timestamp: new Date(`${displayDate}T12:00:00`).getTime(),
        weight: existing?.weight ?? null,
        average: week?.average ?? null,
        count: week?.count ?? 0,
      });
    }
  }
  const chart = [...points.values()].sort((a, b) => a.timestamp - b.timestamp);
  const averages = chart.filter((p) => p.count !== undefined);
  return (
    <section className={`${card} space-y-4`} aria-label="體重趨勢圖">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-bold">體重趨勢</h2>
        <div className="flex gap-1">
          {[
            ["4w", "4 週"],
            ["3m", "3 個月"],
            ["all", "全部"],
          ].map(([value, label]) => (
            <button
              key={value}
              className={`${secondary} ${range === value ? "!bg-ink !text-paper" : ""}`}
              aria-pressed={range === value}
              onClick={() => setRange(value!)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      {!measurements.length ? (
        <Empty>尚無這段期間的量測紀錄，新增第一筆體重開始追蹤。</Empty>
      ) : (
        <>
          <div className="h-64 w-full min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart margin={{ top: 10, right: 12, bottom: 10, left: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} />
                <XAxis
                  type="number"
                  dataKey="timestamp"
                  domain={
                    chart.length === 1
                      ? [chart[0]!.timestamp - 43200000, chart[0]!.timestamp + 43200000]
                      : ["dataMin", "dataMax"]
                  }
                  {...(chart.length === 1 ? { ticks: [chart[0]!.timestamp] } : {})}
                  minTickGap={24}
                  scale="time"
                  tickFormatter={(v) => localDate(new Date(v)).slice(5)}
                  tick={{ fontSize: 11 }}
                />
                <YAxis domain={["auto", "auto"]} tick={{ fontSize: 11 }} width={66} unit="kg" />
                <Tooltip
                  labelFormatter={(v) => localDate(new Date(Number(v)))}
                  formatter={(v: number, name: string) => [`${v.toFixed(2)} kg`, name]}
                />
                <Line
                  data={chart}
                  dataKey="weight"
                  name="單次量測"
                  stroke="#287b9b"
                  strokeWidth={2}
                  dot={{ r: 4 }}
                  connectNulls
                  type="linear"
                  isAnimationActive={false}
                />
                <Line
                  data={averages}
                  dataKey="average"
                  name="週平均"
                  stroke="#6653bc"
                  strokeWidth={2}
                  strokeDasharray="5 4"
                  dot={{ r: 5 }}
                  connectNulls={false}
                  type="linear"
                  isAnimationActive={false}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
          <p className="text-xs leading-relaxed text-muted">
            藍色：單次量測；紫色虛線：週一至週日的實際紀錄平均（本週尚未結束）。空白週不連線；僅一筆時只顯示點。
          </p>
          <details className="text-sm">
            <summary className="min-h-11 cursor-pointer py-3">查看週平均數據</summary>
            <ul className="space-y-2">
              {weekly
                .filter((w) => shiftDate(w.date, 6) >= cutoff)
                .map((w) => (
                  <li key={w.date}>
                    {w.date} 起：{w.average.toFixed(2)} kg（{w.count} 筆）
                  </li>
                ))}
            </ul>
          </details>
        </>
      )}
    </section>
  );
}

export function WeightPanel({ data, update, targetEntryId }: Props) {
  const [editing, setEditing] = useState<string | null>(null);
  const [selectedRecordId, setSelectedRecordId] = useState(targetEntryId ?? "");
  const [entryMode, setEntryMode] = useState<"quick" | "full" | "excel" | "image" | null>(null);
  const [openedImports, setOpenedImports] = useState({ excel: false, image: false });
  const [mode, setMode] = useState<"quick" | "full">("quick");
  const [measuredAt, setMeasuredAt] = useState(() =>
    new Date().toLocaleString("sv-SE").replace(" ", "T").slice(0, 16),
  );
  const [values, setValues] = useState<Record<string, string>>({});
  const [note, setNote] = useState("");
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!targetEntryId) return;
    setSelectedRecordId(targetEntryId);
    const manager = document.getElementById("measurement-manager") as HTMLDetailsElement | null;
    if (manager) {
      manager.open = true;
      manager.scrollIntoView({ block: "start" });
    }
  }, [targetEntryId]);
  function reset() {
    setEditing(null);
    setSelectedRecordId("");
    setMeasuredAt(new Date().toLocaleString("sv-SE").replace(" ", "T").slice(0, 16));
    setValues({});
    setNote("");
  }
  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    setMessage("");
    const previous = data.weights.find((entry) => entry.id === editing);
    const usesImportedOffset = previous?.measurementOffsetMinutes !== undefined;
    const importedTime = usesImportedOffset
      ? parseFitdaysTime(measuredAt, previous.measurementOffsetMinutes!)
      : null;
    const timestamp = usesImportedOffset
      ? new Date(importedTime?.measuredAt ?? NaN)
      : new Date(measuredAt);
    const date = usesImportedOffset ? (importedTime?.date ?? "") : localDate(timestamp);
    const weight = values["weight"] ?? "";
    const value = Number(weight);
    if (
      !validDate(date) ||
      !Number.isFinite(timestamp.getTime()) ||
      timestamp.getTime() > Date.now() ||
      !weight.trim() ||
      !Number.isFinite(value) ||
      value <= 0 ||
      value > 500
    ) {
      setMessage("請輸入有效測量時間及 0–500 kg 之間的體重（不含 0）。");
      return;
    }
    const extras: Partial<Record<Exclude<BodyMetric, "weight">, number | null>> = {};
    for (const metric of METRICS.slice(1)) {
      const key = metric.key as Exclude<BodyMetric, "weight">;
      if (mode === "quick" && previous) {
        if (previous[key] !== undefined) extras[key] = previous[key] ?? null;
        continue;
      }
      const raw = values[key]?.trim();
      if (raw) {
        const amount = Number(raw);
        if (
          !Number.isFinite(amount) ||
          amount <= 0 ||
          amount > (key === "bodyFatPercentage" ? 100 : 500)
        ) {
          setMessage("請檢查體組成數值；空白代表尚未測量，不可用 0 代替。");
          return;
        }
        extras[key] = amount;
      } else if (editing) extras[key] = null;
    }
    const provenance = { ...previous?.provenance };
    for (const { key } of METRICS) {
      const next = key === "weight" ? value : extras[key];
      if (next !== previous?.[key] && next != null)
        provenance[key] = { source: "manual", calculated: false };
      if (next == null) delete provenance[key];
    }
    const changedValue =
      !previous ||
      METRICS.some(({ key }) =>
        key === "weight"
          ? value !== previous.weight
          : (extras[key] ?? null) !== (previous[key] ?? null),
      );
    const entry: WeightEntry = {
      id: editing ?? crypto.randomUUID(),
      date,
      weight: value,
      note: note.trim(),
      measuredAt: timestamp.toISOString(),
      measurementOffsetMinutes: previous?.measurementOffsetMinutes,
      source: changedValue ? "manual" : (previous?.source ?? "manual"),
      provenance,
      ...extras,
    };
    setSaving(true);
    if (
      await update((d) => ({
        ...d,
        weights: [...d.weights.filter((e) => e.id !== entry.id), entry],
      }))
    ) {
      reset();
      setMessage("體組成已儲存至雲端。");
    } else setMessage("體組成尚未儲存，請查看上方錯誤後重試。");
    setSaving(false);
  }
  return (
    <div className="space-y-4">
      <BodyCompositionDashboard entries={data.weights} />
      <section className={`${card} space-y-3`} aria-label="新增體組成紀錄">
        <h2 className="font-disp text-lg font-bold">＋ 新增量測紀錄</h2>
        <p className="text-xs text-muted">選擇輸入方式；匯入前可預覽並確認，圖片只在此裝置辨識。</p>
        <div className="grid grid-cols-2 gap-2">
          {(
            [
              ["quick", "快速記錄體重"],
              ["full", "手動新增完整體組成"],
              ["excel", "匯入 Fitdays Excel"],
              ["image", "匯入 Fitdays 報告圖片"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={`${secondary} min-h-12 text-left ${entryMode === id ? "!bg-ink !text-paper" : ""}`}
              aria-pressed={entryMode === id}
              onClick={() => {
                if (editing) reset();
                setEntryMode(id);
                if (id === "quick" || id === "full") setMode(id);
                if (id === "excel" || id === "image")
                  setOpenedImports((current) => ({ ...current, [id]: true }));
              }}
            >
              {label}
            </button>
          ))}
        </div>
      </section>
      {openedImports.excel && (
        <div hidden={entryMode !== "excel"}>
          <FitdaysImport entries={data.weights} update={update} />
        </div>
      )}
      {openedImports.image && (
        <div hidden={entryMode !== "image"}>
          <FitdaysImageImport entries={data.weights} update={update} />
        </div>
      )}
      {(entryMode === "quick" || entryMode === "full" || editing) && (
        <form onSubmit={save} className={`${card} space-y-3`}>
          <h2 className="font-bold">{editing ? "編輯體組成紀錄" : "新增量測紀錄"}</h2>
          <label className="block text-sm">
            體重 kg
            <input
              aria-label="體重 kg"
              className={`${input} mt-1 text-2xl font-bold`}
              type="number"
              inputMode="decimal"
              min="0.01"
              max="500"
              step="any"
              required
              placeholder="56.2"
              value={values["weight"] ?? ""}
              onChange={(e) => setValues((current) => ({ ...current, weight: e.target.value }))}
            />
          </label>
          <label className="block text-sm">
            測量時間
            <input
              className={`${input} mt-1`}
              type="datetime-local"
              required
              value={measuredAt}
              onChange={(e) => setMeasuredAt(e.target.value)}
            />
          </label>
          {mode === "full" && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {METRICS.slice(1).map(({ key, label, unit }) => (
                <label key={key} className="block text-sm">
                  {label} {unit}
                  <input
                    className={`${input} mt-1`}
                    type="number"
                    inputMode="decimal"
                    min="0.001"
                    max={key === "bodyFatPercentage" ? "100" : "500"}
                    step="any"
                    placeholder="尚未測量"
                    value={values[key] ?? ""}
                    onChange={(e) =>
                      setValues((current) => ({ ...current, [key]: e.target.value }))
                    }
                  />
                </label>
              ))}
            </div>
          )}
          <label className="block text-sm">
            備註（選填）
            <input
              className={`${input} mt-1`}
              value={note}
              maxLength={500}
              placeholder="例如：起床後量測"
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
          <div className="flex gap-2">
            <button className={`${primary} flex-1`} type="submit" disabled={saving}>
              儲存量測
            </button>
            {editing && (
              <button className={secondary} type="button" onClick={reset}>
                取消編輯
              </button>
            )}
          </div>
          {message && (
            <p role="status" className="text-sm">
              {message}
            </p>
          )}
        </form>
      )}
      <details id="measurement-manager" className={`${card} space-y-3 scroll-mt-4`}>
        <summary className="min-h-11 cursor-pointer font-bold">管理既有紀錄</summary>
        {data.weights.length ? (
          <div className="space-y-3 pt-3">
            <label className="block text-sm">
              選擇量測紀錄
              <select
                className={`${input} mt-1`}
                value={selectedRecordId}
                onChange={(event) => setSelectedRecordId(event.target.value)}
              >
                <option value="">請選擇紀錄</option>
                {[...data.weights]
                  .sort((a, b) => (b.measuredAt ?? b.date).localeCompare(a.measuredAt ?? a.date))
                  .map((entry) => (
                    <option key={entry.id} value={entry.id}>
                      {measurementLabel(entry)} · {entry.weight.toFixed(2)} kg
                    </option>
                  ))}
              </select>
            </label>
            {(() => {
              const entry = data.weights.find((record) => record.id === selectedRecordId);
              if (!entry) return null;
              return (
                <div className="flex gap-2">
                  <button
                    className={secondary}
                    type="button"
                    onClick={() => {
                      setEditing(entry.id);
                      setMeasuredAt(measurementInputValue(entry));
                      setValues(
                        Object.fromEntries(
                          METRICS.map(({ key }) => [
                            key,
                            entry[key] == null ? "" : String(entry[key]),
                          ]),
                        ),
                      );
                      setMode("full");
                      setEntryMode("full");
                      setNote(entry.note);
                      setMessage("");
                      window.scrollTo({ top: 0, behavior: "smooth" });
                    }}
                  >
                    編輯
                  </button>
                  <Confirm
                    title="刪除體組成紀錄？"
                    description={`${measurementLabel(entry)} 的量測資料將被刪除，體重週平均會重新計算。`}
                    destructive
                    onConfirm={async () => {
                      if (
                        await update((d) => ({
                          ...d,
                          weights: d.weights.filter((w) => w.id !== entry.id),
                        }))
                      ) {
                        if (editing === entry.id) reset();
                        else setSelectedRecordId("");
                      }
                    }}
                  >
                    <button className={`${secondary} text-destructive`} type="button">
                      刪除
                    </button>
                  </Confirm>
                </div>
              );
            })()}
          </div>
        ) : (
          <Empty>尚無量測紀錄。</Empty>
        )}
      </details>
    </div>
  );
}
