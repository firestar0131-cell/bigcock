import cat from "./sandcat.png";
import { useId, useState } from "react";
import type { WeightEntry } from "@/lib/fitness/model";
import {
  formatMetric,
  latestCompleteLimbs,
  latestForMetric,
  measurementLabel,
  METRICS,
} from "@/lib/fitness/body-composition";
import { card, Empty } from "./shared";
import { BodyCompositionTrends } from "./BodyCompositionTrends";
import { BodyCompositionComparison } from "./BodyCompositionComparison";
import type { TrendKind } from "@/lib/fitness/body-trends";

const primaryMetrics = METRICS.slice(0, 4);
const formatDifference = (left: number, right: number) => {
  const difference = Math.abs(left - right).toFixed(1);
  return `${difference} kg · ${left === right ? "兩側相同" : left > right ? "左側較高" : "右側較高"}`;
};

function BodyFigure({
  entry,
  onSelect,
}: {
  entry: WeightEntry;
  onSelect: (kind: TrendKind) => void;
}) {
  const clip = useId();
  const spots = [
    { key: "leftArmMuscle", x: 334, y: 104, a: 245, b: 129, label: "左手", trend: "arms" },
    { key: "rightArmMuscle", x: 46, y: 104, a: 134, b: 129, label: "右手", trend: "arms" },
    { key: "trunkMuscle", x: 334, y: 204, a: 191, b: 153, label: "軀幹", trend: "trunkMuscle" },
    { key: "leftLegMuscle", x: 334, y: 322, a: 225, b: 262, label: "左腿", trend: "legs" },
    { key: "rightLegMuscle", x: 46, y: 322, a: 155, b: 262, label: "右腿", trend: "legs" },
  ] as const;
  return (
    <div className="body-map">
      <svg
        viewBox="0 0 380 414"
        className="mx-auto w-full max-w-[390px]"
        role="group"
        aria-label="五部位肌肉量。圖左為右側，圖右為左側。"
      >
        <defs>
          <clipPath id={clip}>
            <path
              d="M183 105L174 94L197 99L181 87L208 92L198 80Q221 83 231 98L224 79L239 92L249 81L246 97L267 91L260 104L287 100L275 108Q343 108 338 119Q330 146 297 162L311 173L290 171L301 186L278 178L279 192L266 185L263 203Q276 224 313 232Q352 240 353 287L363 352Q383 384 386 421L402 464L398 466L411 513Q399 558 364 564L378 536L374 510L366 531L356 531L351 513L357 487Q334 462 305 449Q345 468 357 498L355 530L365 533L374 515L376 536L366 559Q394 622 339 681Q343 724 331 770Q342 796 331 812L351 868Q378 865 378 897Q375 916 308 909Q286 907 297 865L282 804L283 768L268 706Q210 708 219 681L260 609L239 542L232 509L225 540L195 639Q215 689 178 759L171 807L168 895Q163 916 99 909Q68 905 99 868L114 862L133 808Q118 794 134 768Q114 694 143 631L135 546L140 522L158 457L115 484L113 531L104 533L92 508L96 542L113 564Q76 567 55 519L63 463L79 415L93 367L108 292Q111 235 159 230Q195 224 201 201L200 186L185 192L190 179L167 189L178 172L159 175L172 158Q141 144 133 116Q135 107 183 105Z M164 329L139 375Q134 415 102 451L100 473L113 485L158 458L175 412L181 368Z M302 329L286 369L295 414L305 448Q334 459 356 485L364 462L329 409L321 367Z"
              clipRule="evenodd"
            />
          </clipPath>
        </defs>
        <image
          href={cat}
          width="1536"
          height="1024"
          clipPath={`url(#${clip})`}
          transform="translate(81 -26) scale(.465)"
        />
        <g stroke="#668c9a" opacity=".2" fill="none">
          <circle cx="190" cy="201" r="132" />
          <circle cx="190" cy="201" r="108" />
        </g>
        {spots.map(({ key, x, y, a, b, label, trend }) => (
          <g
            key={key}
            role="button"
            tabIndex={0}
            aria-label={`查看${label}肌肉量趨勢`}
            className="cursor-pointer"
            onClick={() => onSelect(trend)}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                onSelect(trend);
              }
            }}
          >
            <g color={x < 190 ? "#81afff" : "#52ebd9"}>
              <path
                d={`M${x} ${y} H${x < 190 ? 104 : 276} L${a} ${b}`}
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
              />
              <circle cx={a} cy={b} r="7" fill="currentColor" stroke="#112534" strokeWidth="2" />
              <rect
                x={x - 43}
                y={y - 30}
                width="86"
                height="60"
                rx="11"
                fill="#10202e"
                stroke="currentColor"
                strokeOpacity=".55"
              />
              <text x={x} y={y - 7} textAnchor="middle" fontSize="15" fill="white">
                {label}
              </text>
              <text
                x={x}
                y={y + 18}
                textAnchor="middle"
                fontSize="22"
                fontWeight="700"
                fill="currentColor"
              >
                {Number(entry[key]).toFixed(1)}
              </text>
            </g>
            <title>
              {label} {Number(entry[key]).toFixed(1)} kg
            </title>
          </g>
        ))}
      </svg>
      <div className="text-xs text-muted">
        <p className="text-center pb-3">以角色自身左右為準 · 點選部位查看趨勢</p>
        <div className="flex flex-wrap justify-between gap-2 border-t border-line pt-3">
          <p>上肢差異：{formatDifference(entry.leftArmMuscle!, entry.rightArmMuscle!)}</p>
          <p>下肢差異：{formatDifference(entry.leftLegMuscle!, entry.rightLegMuscle!)}</p>
        </div>
      </div>
    </div>
  );
}

export function BodyCompositionDashboard({ entries }: { entries: WeightEntry[] }) {
  const [trend, setTrend] = useState<TrendKind>("weight");
  const complete = latestCompleteLimbs(entries);
  function selectTrend(next: TrendKind) {
    setTrend(next);
    requestAnimationFrame(() =>
      document
        .getElementById("body-composition-trends")
        ?.scrollIntoView({ behavior: "smooth", block: "start" }),
    );
  }
  return (
    <div className="space-y-4">
      <h1 className="dashboard-title">身體組成</h1>
      <section aria-label="最新體組成數值" className="metrics">
        {primaryMetrics.map(({ key, label, unit, digits }) => {
          const [latest, previous] = latestForMetric(entries, key);
          const value = latest?.[key];
          const delta =
            typeof value === "number" && previous && typeof previous[key] === "number"
              ? value - previous[key]!
              : null;
          return (
            <button
              type="button"
              key={key}
              aria-label={`查看${label}趨勢 · ${formatMetric(value, digits, unit)} · ${latest ? measurementLabel(latest) : "尚無紀錄"}`}
              onClick={() => selectTrend(key as TrendKind)}
            >
              <span>{label}</span>
              <strong>
                {typeof value === "number" ? (
                  <>
                    {value.toFixed(digits)} <small>{unit}</small>
                  </>
                ) : (
                  "尚未測量"
                )}
              </strong>
              <span>{latest ? measurementLabel(latest) : "尚無紀錄"}</span>
              {delta !== null && (
                <span>
                  較前次 {delta > 0 ? "+" : ""}
                  {delta.toFixed(digits)} {key === "bodyFatPercentage" ? "百分點" : unit}
                </span>
              )}
            </button>
          );
        })}
      </section>
      <section className={`${card} space-y-3`} aria-label="五部位肌肉分布">
        <div>
          <h2 className="font-bold">肌肉分布 · kg</h2>
          <p className="text-xs text-muted">
            {complete
              ? `完整量測：${measurementLabel(complete)} · 同一次測量`
              : "尚無完整五部位量測"}
          </p>
        </div>
        {complete ? (
          <BodyFigure entry={complete} onSelect={selectTrend} />
        ) : (
          <Empty>五部位都輸入後，才會顯示人體分布圖。</Empty>
        )}
      </section>
      <BodyCompositionTrends entries={entries} kind={trend} onKindChange={setTrend} />
      <BodyCompositionComparison entries={entries} />
    </div>
  );
}
