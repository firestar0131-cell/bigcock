import { useMemo, useState } from "react";
import {
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { BodyMetric, WeightEntry } from "@/lib/fitness/model";
import { localDate } from "@/lib/fitness/model";
import { measurementLabel, measurementTime, METRICS } from "@/lib/fitness/body-composition";
import {
  axisDomain,
  measurementsInRange,
  metricSummary,
  sevenDayWeightAverage,
  TREND_OPTIONS,
  validMetric,
  type TrendKind,
  type TrendRange,
} from "@/lib/fitness/body-trends";
import { card, Empty, secondary } from "./shared";

type Point = {
  id: string;
  timestamp: number;
  label: string;
  movingAverage: number | null;
  dailyAverage: number | null;
} & Partial<Record<BodyMetric, number | null>>;
const LEFT_COLOR = "#287b9b";
const RIGHT_COLOR = "#e9793e";
const AVERAGE_COLOR = "#6653bc";
const ranges: { key: TrendRange; label: string }[] = [
  { key: "1M", label: "1M" },
  { key: "3M", label: "3M" },
  { key: "6M", label: "6M" },
  { key: "ALL", label: "ALL" },
];

function SeriesSummary({ entries, metric }: { entries: WeightEntry[]; metric: BodyMetric }) {
  const meta = METRICS.find((item) => item.key === metric)!;
  const summary = metricSummary(entries, metric);
  const display = (entry: WeightEntry | null) =>
    entry
      ? `${measurementLabel(entry)} · ${validMetric(entry, metric)!.toFixed(meta.digits)} ${meta.unit}`
      : "尚未測量";
  return (
    <div className="rounded-xl bg-ink/5 p-3 text-xs leading-relaxed">
      <h3 className="font-bold">{meta.label}</h3>
      <p>第一筆：{display(summary.first)}</p>
      <p>最後一筆：{display(summary.last)}</p>
      <p>測量次數：{summary.count}</p>
      <p>
        絕對變化：
        {summary.change === null
          ? "資料不足"
          : `${summary.change > 0 ? "+" : ""}${summary.change.toFixed(meta.digits)} ${metric === "bodyFatPercentage" ? "百分點" : meta.unit}`}
      </p>
    </div>
  );
}

export function BodyCompositionTrends({
  entries,
  kind,
  onKindChange,
}: {
  entries: WeightEntry[];
  kind: TrendKind;
  onKindChange: (kind: TrendKind) => void;
}) {
  const [range, setRange] = useState<TrendRange>("3M");
  const [showAverage, setShowAverage] = useState(true);
  const option = TREND_OPTIONS.find((item) => item.key === kind)!;
  const data = useMemo(() => {
    const selected = measurementsInRange(entries, range);
    const averages = new Map(sevenDayWeightAverage(entries).map((day) => [day.date, day]));
    const valid = selected.filter((entry) =>
      option.metrics.some((metric) => validMetric(entry, metric) !== null),
    );
    const points: Point[] = valid.map((entry) => {
      const timestamp = measurementTime(entry);
      const day = averages.get(localDate(new Date(timestamp)));
      return {
        id: entry.id,
        timestamp,
        label: measurementLabel(entry),
        dailyAverage: kind === "weight" ? (day?.average ?? null) : null,
        movingAverage: kind === "weight" && day?.timestamp === timestamp ? day.average : null,
        ...Object.fromEntries(option.metrics.map((metric) => [metric, validMetric(entry, metric)])),
      };
    });
    const allValues = points.flatMap((point) => [
      ...option.metrics
        .map((metric) => point[metric])
        .filter((value): value is number => typeof value === "number"),
      ...(kind === "weight" && showAverage && point.movingAverage !== null
        ? [point.movingAverage]
        : []),
    ]);
    return { valid, points, domain: axisDomain(allValues, option.minSpan) };
  }, [entries, range, option, kind, showAverage]);
  const unit = kind === "bodyFatPercentage" ? "%" : "kg";
  return (
    <section
      id="body-composition-trends"
      className={`${card} space-y-4`}
      aria-label="體組成歷史趨勢"
    >
      <div>
        <h2 className="font-bold">體組成歷史趨勢</h2>
        <p className="text-xs text-muted">依實際測量時間顯示；空白日期不補數值。</p>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="group" aria-label="趨勢圖項目">
        {TREND_OPTIONS.map((item) => (
          <button
            key={item.key}
            type="button"
            className={`${secondary} ${kind === item.key ? "!bg-ink !text-paper" : ""}`}
            aria-pressed={kind === item.key}
            onClick={() => onKindChange(item.key)}
          >
            {item.label}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-4 gap-1" role="group" aria-label="時間範圍">
        {ranges.map((item) => (
          <button
            key={item.key}
            type="button"
            className={`${secondary} px-1 ${range === item.key ? "!bg-ink !text-paper" : ""}`}
            aria-pressed={range === item.key}
            onClick={() => setRange(item.key)}
          >
            {item.label}
          </button>
        ))}
      </div>
      {kind === "weight" && (
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={showAverage}
            onChange={(event) => setShowAverage(event.target.checked)}
          />{" "}
          顯示七日移動平均
        </label>
      )}
      {!data.points.length ? (
        <Empty>所選期間沒有這項量測紀錄。</Empty>
      ) : (
        <>
          <div
            className="h-72 w-full min-w-0"
            role="img"
            aria-label={`${option.label}圖表，共 ${data.valid.length} 筆有效量測`}
          >
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={data.points} margin={{ top: 8, right: 12, bottom: 8, left: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} />
                <XAxis
                  type="number"
                  dataKey="timestamp"
                  domain={
                    data.points.length === 1
                      ? [data.points[0]!.timestamp - 43200000, data.points[0]!.timestamp + 43200000]
                      : ["dataMin", "dataMax"]
                  }
                  {...(data.points.length === 1 ? { ticks: [data.points[0]!.timestamp] } : {})}
                  scale="time"
                  tickFormatter={(value) => localDate(new Date(Number(value))).slice(5)}
                  minTickGap={22}
                  tick={{ fontSize: 11 }}
                />
                <YAxis
                  domain={data.domain}
                  unit={unit}
                  width={62}
                  tick={{ fontSize: 11 }}
                  tickFormatter={(value) => Number(value).toFixed(1)}
                />
                <Tooltip
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const point = payload[0]?.payload as Point | undefined;
                    if (!point) return null;
                    const raw = point.weight;
                    return (
                      <div className="rounded-xl bg-card p-3 text-xs shadow-lg ring-1 ring-ink/10">
                        <p className="mb-1 font-bold">{point.label}</p>
                        {option.metrics.map((metric) => {
                          const meta = METRICS.find((item) => item.key === metric)!;
                          return point[metric] == null ? null : (
                            <p key={metric}>
                              {meta.label}：{point[metric]!.toFixed(meta.digits)} {meta.unit}
                            </p>
                          );
                        })}
                        {kind === "weight" &&
                          showAverage &&
                          point.dailyAverage !== null &&
                          typeof raw === "number" && (
                            <>
                              <p>七日移動平均：{point.dailyAverage.toFixed(2)} kg</p>
                              <p>原始值 − 移動平均：{(raw - point.dailyAverage).toFixed(2)} kg</p>
                            </>
                          )}
                      </div>
                    );
                  }}
                />
                {option.metrics.map((metric, index) => (
                  <Line
                    key={metric}
                    type="linear"
                    dataKey={metric}
                    name={METRICS.find((item) => item.key === metric)!.label}
                    stroke={index === 0 ? LEFT_COLOR : RIGHT_COLOR}
                    strokeWidth={2}
                    dot={{ r: 4 }}
                    activeDot={{ r: 7 }}
                    connectNulls
                    isAnimationActive={false}
                  />
                ))}
                {kind === "weight" && showAverage && (
                  <Line
                    type="linear"
                    dataKey="movingAverage"
                    name="七日移動平均"
                    stroke={AVERAGE_COLOR}
                    strokeWidth={2}
                    strokeDasharray="5 4"
                    dot={{ r: 3 }}
                    connectNulls
                    isAnimationActive={false}
                  />
                )}
              </ComposedChart>
            </ResponsiveContainer>
          </div>
          <p className="text-xs text-muted">
            {option.metrics.length === 2
              ? "藍色：左側；橘色：右側。點選測量點查看日期與數值。"
              : kind === "weight"
                ? "藍色：原始量測；紫色虛線：七日移動平均。點選測量點查看差異。"
                : "點選測量點查看日期與數值。"}
          </p>
        </>
      )}
      <div className={`grid gap-2 ${option.metrics.length === 2 ? "sm:grid-cols-2" : ""}`}>
        {option.metrics.map((metric) => (
          <SeriesSummary key={metric} entries={data.valid} metric={metric} />
        ))}
      </div>
    </section>
  );
}
