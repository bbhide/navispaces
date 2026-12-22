import type { Block } from "./kit";
import type { Furniture, Rect, Side } from "./types";

/** Turns each piece of furniture on the plan into a few plain blocks. Finishes and heights are indicative. */

const WOOD = "#b08a5e";
const DARK = "#5d4a3a";
const CLOTH = "#7d9a92";
const LINEN = "#f3efe6";
const BLANKET = "#8fb0ab";
const CERAMIC = "#ffffff";
const STONE = "#4a4f50";
const STEEL = "#b9c2c4";

/** A strip of `r` along one side, `d` deep. */
function edge([x0, z0, x1, z1]: Rect, side: Side, d: number): Rect {
  if (side === "n") return [x0, z0, x1, z0 + d];
  if (side === "s") return [x0, z1 - d, x1, z1];
  if (side === "w") return [x0, z0, x0 + d, z1];
  return [x1 - d, z0, x1, z1];
}
/** What is left of `r` when that strip is taken off. */
function rest([x0, z0, x1, z1]: Rect, side: Side, d: number): Rect {
  if (side === "n") return [x0, z0 + d, x1, z1];
  if (side === "s") return [x0, z0, x1, z1 - d];
  if (side === "w") return [x0 + d, z0, x1, z1];
  return [x0, z0, x1 - d, z1];
}
const inset = ([x0, z0, x1, z1]: Rect, d: number): Rect => [x0 + d, z0 + d, x1 - d, z1 - d];
const across = (s: Side): [Side, Side] => (s === "n" || s === "s" ? ["w", "e"] : ["n", "s"]);
const front: Record<Side, Side> = { n: "s", s: "n", e: "w", w: "e" };
const depth = ([x0, z0, x1, z1]: Rect, s: Side) => (s === "n" || s === "s" ? z1 - z0 : x1 - x0);
const length = ([x0, z0, x1, z1]: Rect, s: Side) => (s === "n" || s === "s" ? x1 - x0 : z1 - z0);

/** The nth of `n` equal parts of `r`, side by side along the wall it backs on to. */
function part(r: Rect, back: Side, i: number, n: number, gap: number): Rect {
  const w = length(r, back) / n;
  const [x0, z0, x1, z1] = r;
  return back === "n" || back === "s" ? [x0 + i * w + gap, z0, x0 + (i + 1) * w - gap, z1] : [x0, z0 + i * w + gap, x1, z0 + (i + 1) * w - gap];
}

function chair(at: Rect, back: Side): Block[] {
  return [
    { at, y0: 0.4, y1: 0.46, color: CLOTH },
    { at: inset(at, 0.05), y0: 0, y1: 0.4, color: DARK },
    { at: edge(at, back, 0.05), y0: 0.46, y1: 0.88, color: CLOTH },
  ];
}

export function furnish({ kind, at, back = "n", seats = 0 }: Furniture): Block[] {
  const d = depth(at, back);
  switch (kind) {
    case "rug":
      return [{ at, y0: 0, y1: 0.012, color: "#d9d2c0" }];
    case "sofa": {
      const [a, b] = across(back);
      const seat = rest(edgeFree(at, a, b, 0.14), back, 0.2);
      return [
        { at, y0: 0.05, y1: 0.24, color: "#6b877f" },
        { at: edge(at, back, 0.2), y0: 0.24, y1: 0.8, color: CLOTH },
        { at: edge(rest(at, back, 0.2), a, 0.14), y0: 0.24, y1: 0.6, color: CLOTH },
        { at: edge(rest(at, back, 0.2), b, 0.14), y0: 0.24, y1: 0.6, color: CLOTH },
        ...[0, 1, 2].map((i) => ({ at: part(seat, back, i, 3, 0.008), y0: 0.24, y1: 0.44, color: "#9db5ae" })),
      ];
    }
    case "armchair": {
      const [a, b] = across(back);
      return [
        { at: inset(at, 0.03), y0: 0.05, y1: 0.42, color: "#d8a94f" },
        { at: edge(at, back, 0.16), y0: 0.05, y1: 0.8, color: "#c99a40" },
        { at: edge(at, a, 0.13), y0: 0.05, y1: 0.58, color: "#c99a40" },
        { at: edge(at, b, 0.13), y0: 0.05, y1: 0.58, color: "#c99a40" },
      ];
    }
    case "table":
      return [{ at, y0: 0.34, y1: 0.4, color: WOOD }, { at: inset(at, 0.08), y0: 0, y1: 0.34, color: DARK }];
    case "side":
      return [{ at, y0: 0.05, y1: 0.48, color: WOOD }, { at: inset(at, 0.14), y0: 0.48, y1: 0.72, color: "#f6e7b8", round: true }];
    case "media": {
      const mid = part(at, back, 1, 5, 0);
      const last = part(at, back, 3, 5, 0);
      const screen: Rect = back === "n" || back === "s" ? [mid[0], at[1], last[2], at[3]] : [at[0], mid[1], at[2], last[3]];
      return [
        { at, y0: 0.12, y1: 0.45, color: WOOD },
        { at: edge(screen, back, 0.06), y0: 0.8, y1: 1.4, color: "#23292b" },
      ];
    }
    case "dining": {
      const [x0, z0, x1, z1] = at;
      const w = (x1 - x0) / seats;
      const places = Array.from({ length: seats }, (_, i) => x0 + (i + 0.5) * w);
      return [
        { at, y0: 0.7, y1: 0.75, color: WOOD },
        { at: [x0 + 0.15, (z0 + z1) / 2 - 0.12, x1 - 0.15, (z0 + z1) / 2 + 0.12], y0: 0, y1: 0.7, color: DARK },
        ...places.flatMap((x) => [...chair([x - 0.21, z0 - 0.26, x + 0.21, z0 + 0.16], "n"), ...chair([x - 0.21, z1 - 0.16, x + 0.21, z1 + 0.26], "s")]),
      ];
    }
    case "chair":
      return chair(at, back);
    case "desk":
      return [{ at, y0: 0.71, y1: 0.75, color: WOOD }, ...across(back).map((s) => ({ at: edge(at, s, 0.04), y0: 0, y1: 0.71, color: DARK }))];
    case "bed": {
      const top = rest(at, back, 0.06);
      return [
        { at, y0: 0.05, y1: 0.28, color: DARK },
        { at: edge(at, back, 0.06), y0: 0.28, y1: 1.05, color: WOOD },
        { at: inset(top, 0.02), y0: 0.28, y1: 0.5, color: LINEN },
        { at: rest(top, back, (d - 0.06) * 0.38), y0: 0.3, y1: 0.53, color: BLANKET },
        ...[0, 1].map((i) => ({ at: inset(part(edge(top, back, 0.44), back, i, 2, 0.04), 0.04), y0: 0.5, y1: 0.6, color: CERAMIC })),
      ];
    }
    case "wardrobe": {
      const doors = Math.max(2, Math.round(length(at, back) / 0.5));
      return [
        { at: rest(at, front[back], 0.02), y0: 0, y1: 2.1, color: "#c4a67d" },
        ...Array.from({ length: doors }, (_, i) => ({ at: part(edge(at, front[back], 0.02), back, i, doors, 0.006), y0: 0.06, y1: 2.08, color: "#dcc7a4" })),
      ];
    }
    case "counter": {
      const doors = Math.max(2, Math.round(length(at, back) / 0.55));
      return [
        { at: rest(at, front[back], 0.05), y0: 0, y1: 0.84, color: "#c9d3ce" },
        ...Array.from({ length: doors }, (_, i) => ({ at: part(edge(rest(at, front[back], 0.03), front[back], 0.02), back, i, doors, 0.006), y0: 0.1, y1: 0.82, color: "#e6ece9" })),
        { at, y0: 0.84, y1: 0.88, color: STONE },
      ];
    }
    case "hob": {
      const [x0, z0, x1, z1] = inset(at, 0.12);
      const ring = (x: number, z: number): Block => ({ at: [x - 0.07, z - 0.07, x + 0.07, z + 0.07], y0: 0.9, y1: 0.93, color: "#8b9496", round: true });
      return [{ at, y0: 0.88, y1: 0.9, color: "#16191a" }, ring(x0, z0), ring(x1, z0), ring(x0, z1), ring(x1, z1)];
    }
    case "sink":
      return [{ at, y0: 0.88, y1: 0.895, color: STEEL }, { at: inset(at, 0.07), y0: 0.895, y1: 0.9, color: "#7f898c" }, tap(at, back, 0.88)];
    case "fridge":
      return [
        { at: rest(at, front[back], 0.04), y0: 0.03, y1: 1.7, color: "#aeb9bc" },
        { at: edge(at, front[back], 0.035), y0: 0.03, y1: 1.12, color: STEEL },
        { at: edge(at, front[back], 0.035), y0: 1.14, y1: 1.7, color: STEEL },
      ];
    case "washer": {
      const [x0, , x1] = at;
      const face = edge(at, front[back], 0.02);
      return [{ at, y0: 0.02, y1: 0.85, color: CERAMIC }, { at: [x0 + 0.12, face[1] - 0.012, x1 - 0.12, face[3] + 0.012], y0: 0.28, y1: 0.6, color: STONE }];
    }
    case "basin":
      return [
        { at: inset(at, 0.03), y0: 0, y1: 0.76, color: WOOD },
        { at, y0: 0.76, y1: 0.84, color: CERAMIC },
        { at: inset(at, 0.09), y0: 0.84, y1: 0.845, color: "#cfdcdd" },
        tap(at, back, 0.84),
      ];
    case "wc":
      return [
        { at: edge(at, back, 0.17), y0: 0, y1: 0.78, color: CERAMIC },
        { at: rest(at, back, 0.17), y0: 0, y1: 0.4, color: CERAMIC, round: true },
        { at: rest(at, back, 0.13), y0: 0.4, y1: 0.44, color: "#dfe7e6", round: true },
      ];
    case "screen":
      return []; // Glass, drawn with the windows.
  }
}

const edgeFree = (r: Rect, a: Side, b: Side, d: number) => rest(rest(r, a, d), b, d);

function tap(at: Rect, back: Side, y: number): Block {
  const [x0, z0, x1, z1] = edge(at, back, 0.06);
  const [x, z] = [(x0 + x1) / 2, (z0 + z1) / 2];
  return { at: [x - 0.018, z - 0.018, x + 0.018, z + 0.018], y0: y, y1: y + 0.2, color: "#8b9799" };
}
