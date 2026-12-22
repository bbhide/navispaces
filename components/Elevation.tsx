/**
 * A drawn elevation: one bar per tower, height by floor count. It stands in for developer renders in the
 * prototype and doubles as a quick read of how tall a project is next to its neighbours in a list.
 */
export function Elevation({ towers, floors, size = "sm" }: { towers: number; floors: number; size?: "sm" | "lg" }) {
  const lg = size === "lg";
  const w = lg ? 46 : 9;
  const gap = lg ? 18 : 3;
  const unit = lg ? 6.2 : 1.15; // height of one floor
  const maxH = 44 * unit;
  const shown = Math.min(towers, 5);
  const width = shown * w + (shown - 1) * gap + (lg ? 60 : 6);
  const height = maxH + (lg ? 26 : 5);
  const base = height - (lg ? 12 : 2);
  const x0 = (width - (shown * w + (shown - 1) * gap)) / 2;
  return (
    <svg
      className={lg ? "elev elev-lg" : "elev"}
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={towers && floors ? `${towers} tower${towers > 1 ? "s" : ""} of ${floors} floors` : "Number of towers and floors not known"}
      preserveAspectRatio="xMidYMax meet"
    >
      {Array.from({ length: shown }, (_, i) => {
        const f = Math.max(6, floors - (i % 2 === 1 ? Math.round(floors * 0.12) : 0));
        const h = f * unit;
        const x = x0 + i * (w + gap);
        return (
          <g key={i}>
            <rect x={x} y={base - h} width={w} height={h} className="elev-body" />
            {lg &&
              Array.from({ length: f - 1 }, (_, k) => (
                <line key={k} x1={x + 5} x2={x + w - 5} y1={base - (k + 1) * unit} y2={base - (k + 1) * unit} className="elev-floor" />
              ))}
            {lg && <rect x={x + w / 2 - 5} y={base - h - 7} width={10} height={7} className="elev-body" />}
          </g>
        );
      })}
      <line x1={0} x2={width} y1={base} y2={base} className="elev-ground" />
    </svg>
  );
}
