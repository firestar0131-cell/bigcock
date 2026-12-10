import { useState } from "react";
import type { WeightEntry } from "@/lib/fitness/model";
import { measurementLabel, measurementTime, METRICS } from "@/lib/fitness/body-composition";
import { compareMeasurements } from "@/lib/fitness/body-trends";
import { card, Empty, input } from "./shared";

export function BodyCompositionComparison({ entries }: { entries: WeightEntry[] }) {
  const [startId, setStartId] = useState("");
  const [endId, setEndId] = useState("");
  const ordered = [...entries].sort(
    (a, b) => measurementTime(a) - measurementTime(b) || a.id.localeCompare(b.id),
  );
  const start = ordered.find((entry) => entry.id === startId) ?? ordered[0];
  const end = ordered.find((entry) => entry.id === endId) ?? ordered.at(-1);
  const rows =
    start && end
      ? compareMeasurements(
          start,
          end,
          METRICS.map((item) => item.key),
        )
      : [];
  const options = ordered.map((entry) => (
    <option key={entry.id} value={entry.id}>
      {measurementLabel(entry)} · {entry.weight.toFixed(2)} kg · {entry.id.slice(0, 6)}
    </option>
  ));
  return (
    <section className={`${card} space-y-4`} aria-label="測量比較">
      <div>
        <h2 className="font-bold">測量比較</h2>
        <p className="text-xs text-muted">任選兩筆量測；缺少的項目不會補成 0。</p>
      </div>
      {ordered.length < 2 ? (
        <Empty>至少需要兩筆量測紀錄才能比較。</Empty>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-sm">
              起始量測
              <select
                className={`${input} mt-1`}
                value={start!.id}
                onChange={(event) => setStartId(event.target.value)}
              >
                {options}
              </select>
            </label>
            <label className="text-sm">
              結束量測
              <select
                className={`${input} mt-1`}
                value={end!.id}
                onChange={(event) => setEndId(event.target.value)}
              >
                {options}
              </select>
            </label>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[380px] border-collapse text-left text-xs sm:text-sm">
              <thead>
                <tr className="border-b border-ink/20">
                  <th scope="col" className="py-2 pr-2">
                    項目
                  </th>
                  <th scope="col" className="py-2 pr-2">
                    起始
                  </th>
                  <th scope="col" className="py-2 pr-2">
                    結束
                  </th>
                  <th scope="col" className="py-2">
                    差異
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const meta = METRICS.find((item) => item.key === row.metric)!;
                  const number = (value: number | null) =>
                    value === null ? "尚未測量" : `${value.toFixed(meta.digits)} ${meta.unit}`;
                  return (
                    <tr key={row.metric} className="border-b border-ink/10">
                      <th scope="row" className="py-3 pr-2 font-medium">
                        {meta.label}
                      </th>
                      <td className="py-3 pr-2 tabular-nums">{number(row.before)}</td>
                      <td className="py-3 pr-2 tabular-nums">{number(row.after)}</td>
                      <td className="py-3 tabular-nums">
                        {row.difference === null
                          ? "資料不足"
                          : `${row.difference > 0 ? "+" : ""}${row.difference.toFixed(meta.digits)} ${row.metric === "bodyFatPercentage" ? "百分點" : meta.unit}`}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
