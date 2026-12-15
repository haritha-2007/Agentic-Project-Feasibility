import { trimNumber } from "../lib/analytics.js";

const LABEL_W = 210;
const ROW_H = 38;
const PALETTE = ["#f05a22", "#2d6a9f", "#2f9e5b", "#8d5fd3", "#d4a017", "#c2417a", "#3b8a8a", "#7a6a58"];

export default function Gantt({ plan, deadlineDays }) {
  const { tasks, makespan } = plan;
  if (!tasks.length) return null;
  const horizon = Math.max(makespan, deadlineDays || 0, 1) * 1.04;
  const chartW = 640;
  const x = (day) => LABEL_W + (day / horizon) * chartW;
  const weeks = Math.ceil(horizon / 7);
  const step = weeks > 16 ? Math.ceil(weeks / 12) : 1;
  const height = 34 + tasks.length * ROW_H + 10;
  const sorted = [...tasks].sort((a, b) => a.start - b.start || a.end - b.end);
  return (
    <div className="graph-scroll">
      <svg width={LABEL_W + chartW + 24} height={height} role="img" aria-label="Project timeline">
        {Array.from({ length: Math.floor(weeks / step) + 1 }, (_, i) => i * step).map((w) => (
          <g key={w}>
            <line x1={x(w * 7)} x2={x(w * 7)} y1="24" y2={height - 6} className="grid-line" />
            <text x={x(w * 7)} y="14" textAnchor="middle" className="axis-label">W{w + 1}</text>
          </g>
        ))}
        {deadlineDays > 0 && (
          <g>
            <line x1={x(deadlineDays)} x2={x(deadlineDays)} y1="20" y2={height - 6} className="deadline-line" />
            <text x={x(deadlineDays)} y={height - 0} textAnchor="middle" className="deadline-label">deadline</text>
          </g>
        )}
        {sorted.map((task, i) => {
          const y = 34 + i * ROW_H;
          const width = Math.max(4, x(task.end) - x(task.start));
          const label = task.title.length > 27 ? `${task.title.slice(0, 26)}…` : task.title;
          return (
            <g key={task.id}>
              <text x="0" y={y + 21} className="gantt-label">{label}</text>
              <rect
                x={x(task.start)}
                y={y + 4}
                width={width}
                height="24"
                rx="8"
                fill={PALETTE[task.member % PALETTE.length]}
                className={task.critical ? "bar bar-critical" : "bar"}
              >
                <title>
                  {task.title}: day {trimNumber(task.start)} to {trimNumber(task.end)} ({trimNumber(task.effort)} days), Member {task.member + 1}
                </title>
              </rect>
              {width > 54 && (
                <text x={x(task.start) + 9} y={y + 21} className="bar-text">M{task.member + 1} · {trimNumber(task.effort)}d</text>
              )}
            </g>
          );
        })}
      </svg>
      <p className="legend">
        {plan.members.map((m, i) => (
          <span key={m.name}><i style={{ background: PALETTE[i % PALETTE.length] }} /> {m.name}</span>
        ))}
        <span><i className="legend-critical" /> Critical path</span>
      </p>
    </div>
  );
}
