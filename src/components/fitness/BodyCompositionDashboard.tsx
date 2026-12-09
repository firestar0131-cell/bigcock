import { useState } from "react";
import type { BodyMetric, WeightEntry } from "@/lib/fitness/model";
import {
  formatMetric,
  latestCompleteLimbs,
  latestForMetric,
  measurementLabel,
  METRICS,
} from "@/lib/fitness/body-composition";
import { card, Empty, secondary } from "./shared";

const primaryMetrics = METRICS.slice(0, 4);
const formatDifference = (left: number, right: number) => {
  const difference = Math.abs(left - right).toFixed(1);
  return `${difference} kg · ${left === right ? "兩側相同" : left > right ? "左側較高" : "右側較高"}`;
};

function BodyFigure({ entry }: { entry: WeightEntry }) {
  const spots = [
    { key: "leftArmMuscle", x: 18, y: 53, label: "左手" },
    { key: "rightArmMuscle", x: 82, y: 53, label: "右手" },
    { key: "trunkMuscle", x: 50, y: 82, label: "軀幹" },
    { key: "leftLegMuscle", x: 35, y: 145, label: "左腿" },
    { key: "rightLegMuscle", x: 65, y: 145, label: "右腿" },
  ] as const;
  return (
    <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] sm:items-center">
      <svg
        viewBox="0 0 100 190"
        className="mx-auto h-64 w-auto max-w-full"
        role="img"
        aria-label="五部位肌肉量。圖左是使用者左側，圖右是使用者右側。"
      >
        <circle cx="50" cy="18" r="12" fill="currentColor" opacity=".12" />
        <path
          d="M36 35 L64 35 L70 105 L60 110 L60 177 L50 181 L46 113 L40 181 L30 177 L30 110 L30 105 Z"
          fill="currentColor"
          opacity=".12"
        />
        <path
          d="M35 39 L15 45 L10 102 L20 105 L27 59 M65 39 L85 45 L90 102 L80 105 L73 59"
          fill="none"
          stroke="currentColor"
          strokeWidth="10"
          strokeLinecap="round"
          opacity=".12"
        />
        {spots.map(({ key, x, y, label }) => (
          <g key={key}>
            <circle cx={x} cy={y} r="12" className="fill-halo" />
            <text
              x={x}
              y={y + 1}
              textAnchor="middle"
              dominantBaseline="middle"
              fontSize="7"
              className="fill-ink"
            >
              {Number(entry[key]).toFixed(1)}
            </text>
            <title>
              {label} {Number(entry[key]).toFixed(1)} kg
            </title>
          </g>
        ))}
      </svg>
      <div className="space-y-2 text-sm">
        <p className="font-bold">圖左＝身體左側 · 圖右＝身體右側</p>
        {METRICS.slice(4).map(({ key, label }) => (
          <p key={key} className="flex justify-between gap-2">
            <span>{label}</span>
            <strong className="tabular-nums">{formatMetric(entry[key], 1, "kg")}</strong>
          </p>
        ))}
        <div className="border-t border-ink/10 pt-2">
          <p>上肢差異：{formatDifference(entry.leftArmMuscle!, entry.rightArmMuscle!)}</p>
          <p>下肢差異：{formatDifference(entry.leftLegMuscle!, entry.rightLegMuscle!)}</p>
        </div>
      </div>
    </div>
  );
}

export function BodyCompositionDashboard({ entries }: { entries: WeightEntry[] }) {
  const [trend, setTrend] = useState<BodyMetric | null>(null);
  const complete = latestCompleteLimbs(entries);
  const selected = trend ? latestForMetric(entries, trend) : [];
  const trendMeta = METRICS.find((metric) => metric.key === trend);
  return (
    <div className="space-y-4">
      <section aria-label="最新體組成數值" className="grid grid-cols-2 gap-2 sm:gap-3">
        {primaryMetrics.map(({ key, label, unit, digits }) => {
          const [latest, previous] = latestForMetric(entries, key);
          const value = latest?.[key];
          const delta =
            typeof value === "number" && previous && typeof previous[key] === "number"
              ? value - previous[key]!
              : null;
          return (
            <article key={key} className={`${card} flex flex-col gap-1`}>
              <h2 className="text-xs font-bold text-muted">{label}</h2>
              <p className="font-disp text-xl font-extrabold tabular-nums sm:text-2xl">
                {formatMetric(value, digits, unit)}
              </p>
              <p className="text-xs text-muted">{latest ? measurementLabel(latest) : "尚無紀錄"}</p>
              <p className="text-xs text-muted">
                {delta === null
                  ? "前次差異：尚無紀錄"
                  : `前次差異：${delta > 0 ? "+" : ""}${delta.toFixed(digits)} ${key === "bodyFatPercentage" ? "百分點" : unit}`}
              </p>
              <button
                className={`${secondary} mt-auto text-left`}
                onClick={() => setTrend(trend === key ? null : key)}
                aria-expanded={trend === key}
              >
                查看{label}趨勢
              </button>
            </article>
          );
        })}
      </section>
      {trendMeta && (
        <section className={`${card} space-y-2`} aria-label={`${trendMeta.label}歷史趨勢`}>
          <div className="flex items-center justify-between">
            <h2 className="font-bold">{trendMeta.label}歷史趨勢</h2>
            <button className={secondary} onClick={() => setTrend(null)}>
              收起
            </button>
          </div>
          {selected.length ? (
            <ol className="max-h-56 space-y-2 overflow-y-auto text-sm">
              {selected.map((entry) => (
                <li
                  key={entry.id}
                  className="flex justify-between gap-2 border-t border-ink/10 pt-2"
                >
                  <span>{measurementLabel(entry)}</span>
                  <strong>
                    {formatMetric(entry[trendMeta.key], trendMeta.digits, trendMeta.unit)}
                  </strong>
                </li>
              ))}
            </ol>
          ) : (
            <Empty>尚未測量</Empty>
          )}
        </section>
      )}
      <section className={`${card} space-y-3`} aria-label="五部位肌肉分布">
        <div>
          <h2 className="font-bold">五部位肌肉分布</h2>
          <p className="text-xs text-muted">
            {complete
              ? `完整量測：${measurementLabel(complete)} · 同一次測量`
              : "尚無完整五部位量測"}
          </p>
        </div>
        {complete ? (
          <BodyFigure entry={complete} />
        ) : (
          <Empty>五部位都輸入後，才會顯示人體分布圖。</Empty>
        )}
      </section>
    </div>
  );
}
