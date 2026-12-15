import { feasibilityLabel } from "../lib/analytics.js";

const TONE_COLOR = { good: "#2f9e5b", ok: "#6aaa3a", warn: "#e8a317", bad: "#e5533d" };

export function scoreColor(score) {
  return TONE_COLOR[feasibilityLabel(score).tone];
}

const polar = (cx, cy, r, angle) => [cx + r * Math.cos(angle), cy - r * Math.sin(angle)];

function arc(cx, cy, r, from, to) {
  const [x1, y1] = polar(cx, cy, r, from);
  const [x2, y2] = polar(cx, cy, r, to);
  return `M ${x1.toFixed(2)} ${y1.toFixed(2)} A ${r} ${r} 0 0 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`;
}

/** Half-circle gauge for a 0-100 score. */
export function Gauge({ value, label }) {
  const cx = 130;
  const cy = 128;
  const score = Math.max(0, Math.min(100, value));
  const angleAt = (pct) => Math.PI - (Math.PI * pct) / 100;
  const ticks = Array.from({ length: 21 }, (_, index) => index * 5);
  const bands = [
    [0, 45, TONE_COLOR.bad],
    [45, 65, TONE_COLOR.warn],
    [65, 80, TONE_COLOR.ok],
    [80, 100, TONE_COLOR.good],
  ];
  return (
    <figure className="gauge" aria-label={`${label || "Score"} ${score} out of 100`}>
      <svg viewBox="0 0 260 150" role="img">
        {bands.map(([from, to, color]) => (
          <path
            key={from}
            d={arc(cx, cy, 98, angleAt(from), angleAt(to))}
            stroke={color}
            strokeOpacity="0.22"
            strokeWidth="16"
            fill="none"
          />
        ))}
        {score > 0 &&
          bands.map(([from, to, color]) => {
            if (score <= from) return null;
            return (
              <path
                key={`f${from}`}
                d={arc(cx, cy, 98, angleAt(from), angleAt(Math.min(score, to)))}
                stroke={color}
                strokeWidth="16"
                fill="none"
              />
            );
          })}
        {ticks.map((tick) => {
          const major = tick % 25 === 0;
          const [x1, y1] = polar(cx, cy, 78, angleAt(tick));
          const [x2, y2] = polar(cx, cy, major ? 66 : 71, angleAt(tick));
          return <line key={tick} x1={x1} y1={y1} x2={x2} y2={y2} className="gauge-tick" />;
        })}
        <text x={cx} y={cy - 22} textAnchor="middle" className="gauge-value">
          {score}
        </text>
        <text x={cx} y={cy - 2} textAnchor="middle" className="gauge-caption">
          out of 100
        </text>
        <text x="30" y="146" textAnchor="middle" className="gauge-end">0</text>
        <text x="230" y="146" textAnchor="middle" className="gauge-end">100</text>
      </svg>
    </figure>
  );
}

/** Small circular progress used in tables. */
export function ScoreRing({ value, size = 38 }) {
  const r = (size - 7) / 2;
  const circumference = 2 * Math.PI * r;
  const score = Math.max(0, Math.min(100, value));
  return (
    <span className="ring" style={{ width: size, height: size }} aria-label={`${score} out of 100`}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <circle cx={size / 2} cy={size / 2} r={r} className="ring-track" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={scoreColor(score)}
          strokeWidth="4"
          strokeLinecap="round"
          strokeDasharray={`${(circumference * score) / 100} ${circumference}`}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </svg>
      <b>{score}</b>
    </span>
  );
}

/** Radar chart; series is [{label, values:number[], color}] for the given axes. */
export function Radar({ axes, series }) {
  const size = 300;
  const c = size / 2;
  const radius = 98;
  const angle = (i) => Math.PI / 2 - (2 * Math.PI * i) / axes.length;
  const point = (i, pct) => polar(c, c, (radius * pct) / 100, angle(i));
  const shape = (values) => values.map((v, i) => point(i, v).map((n) => n.toFixed(1)).join(",")).join(" ");
  return (
    <svg viewBox={`0 0 ${size} ${size}`} className="radar" role="img" aria-label="Radar chart of the five feasibility scores">
      {[25, 50, 75, 100].map((level) => (
        <polygon key={level} points={shape(axes.map(() => level))} className="radar-ring" />
      ))}
      {axes.map((axis, i) => {
        const [x, y] = point(i, 100);
        const [lx, ly] = point(i, 125);
        return (
          <g key={axis}>
            <line x1={c} y1={c} x2={x} y2={y} className="radar-axis" />
            <text x={lx} y={ly} textAnchor={lx < c - 4 ? "end" : lx > c + 4 ? "start" : "middle"} dominantBaseline="middle" className="radar-label">
              {axis}
            </text>
          </g>
        );
      })}
      {series.map((item) => (
        <g key={item.label}>
          <polygon points={shape(item.values)} fill={item.color} fillOpacity="0.16" stroke={item.color} strokeWidth="2" />
          {item.values.map((v, i) => {
            const [x, y] = point(i, v);
            return <circle key={i} cx={x} cy={y} r="3.2" fill={item.color} />;
          })}
        </g>
      ))}
    </svg>
  );
}

/** One column per member: a stack of dots (one per requirement) under a person-days bubble. */
export function WorkloadDots({ members }) {
  const maxTasks = Math.max(1, ...members.map((m) => m.tasks.length));
  const maxLoad = Math.max(...members.map((m) => m.load));
  return (
    <div className="dots" role="img" aria-label="Workload per team member">
      {members.map((member) => (
        <div key={member.name} className="dots-col">
          <span className={`dots-days ${member.load === maxLoad && members.length > 1 ? "is-top" : ""}`}>
            {Math.round(member.load * 10) / 10}
          </span>
          <div className="dots-stack" style={{ minHeight: maxTasks * 26 }}>
            {member.tasks.map((task) => (
              <i key={task.id} title={`${task.title} (${task.effort} days)`} className="dot dot-on" />
            ))}
            {Array.from({ length: maxTasks - member.tasks.length }, (_, i) => (
              <i key={`e${i}`} className="dot" />
            ))}
          </div>
          <span className="dots-name">{member.name.replace("Member ", "M")}</span>
        </div>
      ))}
    </div>
  );
}
