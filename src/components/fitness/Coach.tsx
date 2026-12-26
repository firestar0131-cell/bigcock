import portrait from "./lycaon.png";
import "./coach.css";
export function Coach({
  title,
  line,
  progress,
  compact = false,
}: {
  title: string;
  line: string;
  progress?: string;
  compact?: boolean;
}) {
  return (
    <div className={compact ? "coach compact" : "coach"}>
      <div className="portrait">
        <img src={portrait} alt="萊卡恩" />
        <div>
          <small>BURNLOG / COACH</small>
          <strong>{title}</strong>
          {progress && <span>{progress}</span>}
        </div>
      </div>
      <div className="speech">
        <b>馮・萊卡恩</b>
        <p role="status">{line}</p>
      </div>
    </div>
  );
}
