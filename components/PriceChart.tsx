import { month } from "@/lib/format";

interface Props {
  project: { date: string; rate: number }[];
  locality: { year: number; rate: number }[];
  localityName: string;
  /** What the project line shows: "This project" for asking prices, "What buyers paid" for registered ones. */
  label?: string;
}

/** Price per sq ft over time: the project's own dated prices against the locality series. Needs at least one price. Drawn on the server. */
export function PriceChart({ project, locality, localityName, label = "This project" }: Props) {
  const W = 720, H = 300, L = 54, R = 16, T = 16, B = 34;
  const t = (ym: string) => { const [y, m] = ym.split("-").map(Number); return y + (m - 1) / 12; };
  const loc = locality.map((p) => ({ x: p.year + 0.5, y: p.rate }));
  const prj = project.map((p) => ({ x: t(p.date), y: p.rate }));
  const xs = [...loc, ...prj].map((p) => p.x);
  const ys = [...loc, ...prj].map((p) => p.y);
  const x0 = Math.floor(Math.min(...xs)), x1 = Math.ceil(Math.max(...xs));
  const yTop = Math.ceil((Math.max(...ys) * 1.08) / 2000) * 2000;
  const yBot = Math.floor((Math.min(...ys) * 0.9) / 2000) * 2000;
  const sx = (x: number) => L + ((x - x0) / (x1 - x0)) * (W - L - R);
  const sy = (y: number) => T + (1 - (y - yBot) / (yTop - yBot)) * (H - T - B);
  const path = (pts: { x: number; y: number }[]) => pts.map((p, i) => `${i ? "L" : "M"}${sx(p.x).toFixed(1)} ${sy(p.y).toFixed(1)}`).join(" ");
  const ticks: number[] = [];
  for (let y = yBot; y <= yTop; y += (yTop - yBot) / 4) ticks.push(Math.round(y));
  const years: number[] = [];
  for (let y = x0; y < x1; y++) years.push(y);
  const first = project[0], last = project[project.length - 1];
  const change = Math.round((last.rate / first.rate - 1) * 100);
  return (
    <figure className="chart" data-tool="price_history">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Price per square foot from ${month(first.date)} to ${month(last.date)}`}>
        {ticks.map((y) => (
          <g key={y}>
            <line x1={L} x2={W - R} y1={sy(y)} y2={sy(y)} className="chart-grid" />
            <text x={L - 8} y={sy(y) + 4} textAnchor="end" className="chart-tick">{(y / 1000).toFixed(0)}k</text>
          </g>
        ))}
        {years.map((y) => (
          <text key={y} x={sx(y + 0.5)} y={H - 10} textAnchor="middle" className="chart-tick">{y}</text>
        ))}
        <path d={path(loc)} className="chart-locality" />
        <path d={path(prj)} className="chart-project" />
        {prj.map((p, i) => (
          <circle key={i} cx={sx(p.x)} cy={sy(p.y)} r={4.5} className="chart-dot">
            <title>{`${month(project[i].date)}: ₹${project[i].rate.toLocaleString("en-IN")} per sq ft`}</title>
          </circle>
        ))}
      </svg>
      <figcaption>
        <span className="key key-project">{label}{project.length > 1 && `, ${change >= 0 ? "up" : "down"} ${Math.abs(change)}% since ${month(first.date)}`}</span>
        {loc.length > 0 && <span className="key key-locality">{localityName} locality rate</span>}
      </figcaption>
    </figure>
  );
}
