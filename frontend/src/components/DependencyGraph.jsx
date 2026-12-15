import { trimNumber } from "../lib/analytics.js";

const NODE_W = 190;
const NODE_H = 54;
const GAP_X = 70;
const GAP_Y = 26;

function layout(nodes, edges) {
  const prerequisites = new Map(nodes.map((n) => [n.requirement_id, []]));
  for (const edge of edges) prerequisites.get(edge.dependent_id)?.push(edge.prerequisite_id);
  const level = new Map();
  const levelOf = (id, seen = new Set()) => {
    if (level.has(id)) return level.get(id);
    if (seen.has(id)) return 0;
    seen.add(id);
    const value = Math.max(-1, ...prerequisites.get(id).map((p) => levelOf(p, seen))) + 1;
    level.set(id, value);
    return value;
  };
  nodes.forEach((n) => levelOf(n.requirement_id));
  const columns = [];
  nodes.forEach((n) => {
    const col = level.get(n.requirement_id);
    (columns[col] ||= []).push(n);
  });
  const rows = Math.max(...columns.map((col) => col.length));
  const positions = new Map();
  columns.forEach((col, ci) => {
    const offset = ((rows - col.length) * (NODE_H + GAP_Y)) / 2;
    col.forEach((n, ri) => {
      positions.set(n.requirement_id, {
        x: 16 + ci * (NODE_W + GAP_X),
        y: 16 + offset + ri * (NODE_H + GAP_Y),
      });
    });
  });
  return {
    positions,
    width: 32 + columns.length * NODE_W + (columns.length - 1) * GAP_X,
    height: 32 + rows * NODE_H + (rows - 1) * GAP_Y,
  };
}

export default function DependencyGraph({ analysis }) {
  const { nodes, edges, critical_path_requirement_ids: critical = [] } = analysis;
  if (!nodes.length) return null;
  const { positions, width, height } = layout(nodes, edges);
  const criticalSet = new Set(critical);
  const criticalEdge = (e) => {
    const i = critical.indexOf(e.prerequisite_id);
    return i >= 0 && critical[i + 1] === e.dependent_id;
  };
  return (
    <div className="graph-scroll">
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Dependency graph">
        <defs>
          {["n", "c"].map((kind) => (
            <marker key={kind} id={`arrow-${kind}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto">
              <path d="M0 0L10 5L0 10z" className={kind === "c" ? "arrow-critical" : "arrow-normal"} />
            </marker>
          ))}
        </defs>
        {edges.map((edge) => {
          const a = positions.get(edge.prerequisite_id);
          const b = positions.get(edge.dependent_id);
          if (!a || !b) return null;
          const x1 = a.x + NODE_W;
          const y1 = a.y + NODE_H / 2;
          const x2 = b.x;
          const y2 = b.y + NODE_H / 2;
          const mid = (x1 + x2) / 2;
          const hot = criticalEdge(edge);
          return (
            <path
              key={`${edge.prerequisite_id}-${edge.dependent_id}`}
              d={`M${x1} ${y1} C${mid} ${y1} ${mid} ${y2} ${x2 - 2} ${y2}`}
              className={hot ? "edge edge-critical" : "edge"}
              markerEnd={`url(#arrow-${hot ? "c" : "n"})`}
            >
              <title>{edge.rationale}</title>
            </path>
          );
        })}
        {nodes.map((node) => {
          const p = positions.get(node.requirement_id);
          const hot = criticalSet.has(node.requirement_id);
          const title = node.title.length > 24 ? `${node.title.slice(0, 23)}…` : node.title;
          return (
            <g key={node.requirement_id} transform={`translate(${p.x} ${p.y})`}>
              <rect width={NODE_W} height={NODE_H} rx="14" className={hot ? "node node-critical" : "node"} />
              <text x="14" y="23" className="node-title">{title}</text>
              <text x="14" y="41" className="node-meta">
                {node.requirement_id} · {trimNumber(node.estimated_effort_days)} days
              </text>
              <title>{node.title}</title>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
