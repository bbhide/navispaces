import { Color, IcosahedronGeometry, InstancedMesh, Matrix4, Mesh, MeshLambertMaterial, Plane, Vector3, type Object3D, type Raycaster } from "three";
import { furnish } from "./furniture";
import { cells, subtract, wallPieces } from "./geometry";
import type { Block, Kit } from "./kit";
import type { Finish, Point, Poly, Rect, Tone, Unit, ViewState, Walkthrough } from "./types";

/** The three things the model can show. Each builds its own group and answers the same few questions. */
export interface Level {
  group: Object3D;
  /** Points that must fit in the picture, before the camera looks at `centre`. */
  bounds: Vector3[];
  centre: Vector3;
  labels: { id: string; text: string; at: Vector3 }[];
  /** Repaints for the current choice and says which labels to show. */
  show: (state: ViewState) => { labels: string[]; on: string | null };
  /** The id of whatever is under the pointer. */
  pick: (ray: Raycaster) => string | null;
  /** Where to look when the picture is enlarged. */
  focus: (state: ViewState) => Vector3 | null;
}

const BOARD = "#f4c430";
const floorPlane = new Plane(new Vector3(0, 1, 0), 0);
const corners = ([x0, z0, x1, z1]: Rect, ys: number[]) => ys.flatMap((y) => [x0, x1].flatMap((x) => [z0, z1].map((z) => new Vector3(x, y, z))));
const around = (rects: Rect[]): Rect => [
  Math.min(...rects.map((r) => r[0])), Math.min(...rects.map((r) => r[1])), Math.max(...rects.map((r) => r[2])), Math.max(...rects.map((r) => r[3])),
];
const middle = ([x0, z0, x1, z1]: Rect, y: number) => new Vector3((x0 + x1) / 2, y, (z0 + z1) / 2);

// ------------------------------------------------------------------------------------------------------------- Site

const TONES: Record<Tone, string> = {
  water: "#4fb3d9", lawn: "#7fb257", planting: "#5e8f4c", paving: "#c3c8c4", wood: "#b08a5e", play: "#f0b184", court: "#63a98c",
  road: "#e2dbcb", roof: "#f3efe4", room: "#d9c8e0",
};

export function buildSite(kit: Kit, { site }: Walkthrough): Level {
  const group = kit.group();
  const [cx, cy] = [0, 1].map((i) => {
    const all = site.ground.points.map((q) => q[i]);
    return (Math.min(...all) + Math.max(...all)) / 2;
  });
  const k = 1 / site.scale;
  // On the ground x is east and z is south, whichever way up the master plan is drawn.
  const at = ([x, y]: Point): Point => (site.north === "left" ? [(cy - y) * k, (x - cx) * k] : [(x - cx) * k, (y - cy) * k]);
  const spot = (poly: Poly, y: number) => {
    const pts = poly.points.map(at);
    return middle([Math.min(...pts.map((q) => q[0])), Math.min(...pts.map((q) => q[1])), Math.max(...pts.map((q) => q[0])), Math.max(...pts.map((q) => q[1]))], y);
  };

  const tones = Object.fromEntries(Object.entries(TONES).map(([t, c]) => [t, kit.paint(c)])) as unknown as Record<Tone, MeshLambertMaterial>;
  const chosen = kit.paint(BOARD, { emissive: "#6b5200" });
  const deck = kit.group();
  const ground = kit.group();
  const low = kit.group();
  group.add(deck, ground, low);

  group.add(kit.mesh(kit.slab(site.ground, at, 0.6), kit.paint("#a9c08d"), -0.6));
  deck.add(kit.mesh(kit.slab(site.podium, at, site.deckHeight), kit.paint("#d5d9d2")));
  low.add(kit.mesh(kit.slab(site.podium, at, 0.12), kit.paint("#cfd0cd"), 0));

  site.paths.forEach((s, i) => {
    const y = s.level === "deck" ? site.deckHeight : 0;
    (s.level === "deck" ? deck : ground).add(kit.mesh(kit.slab(s.shape, at, 0.1 + i * 0.004), tones[s.tone], y));
  });

  const itemMeshes = new Map<Mesh, string>();
  const items = new Map<string, { meshes: Mesh[]; tone: Tone; at: Vector3 }>();
  site.items.forEach((item, i) => {
    const base = item.level === "deck" ? site.deckHeight : 0;
    const h = item.height ?? 0.22 + i * 0.004;
    const meshes = item.shapes.map((s) => kit.mesh(kit.slab(s, at, h), tones[item.tone], base));
    meshes.forEach((m) => itemMeshes.set(m, item.id));
    (item.level === "deck" ? deck : ground).add(...meshes);
    const first = item.shapes[0];
    const label = spot(first, base + h + 0.6);
    if (first.holes) {
      // The middle of a ring road is inside the building, so it is labelled halfway along its westmost edge instead.
      const pts = first.points.map(at);
      label.x = Math.min(...pts.map((q) => q[0])) + 2;
      const low = pts.filter((q) => q[0] < label.x + 2).map((q) => q[1]);
      label.z = (Math.min(...low) + Math.max(...low)) / 2;
    }
    items.set(item.id, { meshes, tone: item.tone, at: label });
  });

  // Towers: one body each, with a thin slab at every floor. The slabs of a tower are one instanced mesh.
  const glass = kit.paint("#8ea9a2");
  const glassOn = kit.paint("#f4c430", { emissive: "#4d3b00" });
  const band = kit.paint("#f4f5f0");
  const plinth = kit.paint("#b7c1bc");
  const full = site.storeys * site.storeyHeight;
  const wings = site.wings.map((w) => {
    const body = kit.mesh(kit.slab(w.shape, at, full), glass);
    const slabs = kit.keep(new InstancedMesh(kit.slab(w.shape, at, 0.9), band, site.storeys + 1));
    const m = new Matrix4();
    // The bands stand a little proud of the glass, by growing each one about the middle of its tower.
    const mid = spot(w.shape, 0);
    const g = 1.012;
    for (let f = 0; f <= site.storeys; f++) slabs.setMatrixAt(f, m.makeScale(g, 1, g).setPosition(mid.x * (1 - g), f * site.storeyHeight - 0.45, mid.z * (1 - g)));
    const foot = kit.mesh(kit.slab(w.shape, at, 0.2), plinth);
    deck.add(body, slabs);
    low.add(foot);
    return { ...w, body, slabs, foot, mid };
  });

  const leaf = kit.own(new IcosahedronGeometry(1, 1));
  for (const level of ["deck", "ground"] as const) {
    const spots = site.trees.filter((t) => t.level === level).flatMap((t) => {
      const out: { p: Point; r: number }[] = [];
      let carry = 0;
      t.line.slice(1).forEach((b, i) => {
        const a = t.line[i];
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        for (; carry <= len; carry += t.gap) out.push({ p: at([a[0] + ((b[0] - a[0]) * carry) / len, a[1] + ((b[1] - a[1]) * carry) / len]), r: t.radius * k });
        carry -= len;
      });
      return out;
    });
    const mesh = kit.keep(new InstancedMesh(leaf, kit.plain, spots.length));
    const m = new Matrix4();
    const c = new Color();
    const y = level === "deck" ? site.deckHeight : 0;
    spots.forEach(({ p: [x, z], r }, i) => {
      const s = r * (0.85 + ((i * 7) % 5) * 0.06);
      mesh.setMatrixAt(i, m.makeScale(s, s * 1.15, s).setPosition(x, y + s * 1.1, z));
      mesh.setColorAt(i, c.set(["#6d9a4a", "#7fab55", "#5b8a45"][i % 3]));
    });
    (level === "deck" ? deck : ground).add(mesh);
  }

  const edge = site.ground.points.map(at);
  const bounds = edge.map(([x, z]) => new Vector3(x, 0, z));
  const roof = site.wings.flatMap((w) => w.shape.points.map(at)).map(([x, z]) => new Vector3(x, full, z));
  let level: ViewState["siteLevel"] = "deck";

  return {
    group,
    get bounds() {
      return level === "deck" ? [...bounds, ...roof] : bounds;
    },
    centre: spot(site.ground, 12),
    labels: [
      ...wings.map((w) => ({ id: `wing:${w.id}`, text: w.name, at: w.mid.clone().setY(full + 2) })),
      ...site.items.map((i) => ({ id: i.id, text: i.no ? `${i.no}. ${i.name}` : i.name, at: items.get(i.id)!.at })),
    ],
    show(state) {
      level = state.siteLevel;
      const high = level === "deck";
      deck.visible = high;
      low.visible = !high;
      items.forEach((i, id) => i.meshes.forEach((m) => (m.material = id === state.item ? chosen : tones[i.tone])));
      wings.forEach((w) => {
        const on = w.id === state.wing;
        w.body.material = on ? glassOn : glass;
        w.foot.material = on ? glassOn : plinth;
      });
      this.labels.forEach((l) => {
        if (l.id.startsWith("wing:")) l.at.y = high ? full + 2 : 2;
      });
      return { labels: [...wings.map((w) => `wing:${w.id}`), ...(state.item ? [state.item] : [])], on: state.item ?? (state.wing && `wing:${state.wing}`) };
    },
    pick(ray) {
      const towers = new Map<Object3D, string>(wings.flatMap((w) => (level === "deck" ? [[w.body, `wing:${w.id}`]] : [[w.foot, `wing:${w.id}`]]) as [Object3D, string][]));
      const seen = [...itemMeshes.keys()].filter((m) => m.parent?.visible);
      const hit = ray.intersectObjects([...towers.keys(), ...seen], false)[0];
      return hit ? (towers.get(hit.object) ?? itemMeshes.get(hit.object as Mesh) ?? null) : null;
    },
    focus: (state) => (state.item ? items.get(state.item)!.at : state.wing ? (wings.find((w) => w.id === state.wing)?.mid.clone().setY(level === "deck" ? full / 2 : 0) ?? null) : null),
  };
}

// ------------------------------------------------------------------------------------------------------------ Floor

const PARTS = { passage: "#ece7db", stairs: "#a4aeaa", lift: "#7d8a86", shaft: "#8c9a95" };
export const FLAT_OPEN = "#9cc7bf";
export const FLAT_SHUT = "#dfe5e1";

export function buildFloor(kit: Kit, { floor }: Walkthrough): Level {
  const group = kit.group();
  const wallTop = [kit.paint("#ffffff"), kit.paint("#ffffff"), kit.paint("#3f4f49"), kit.paint("#ffffff"), kit.paint("#ffffff"), kit.paint("#ffffff")];
  const WALL = 1.1;

  const flats = floor.flats.map((f) => {
    const material = kit.paint(f.unit ? FLAT_OPEN : FLAT_SHUT);
    const plates = kit.blocks(cells([...f.solid, ...f.rooms], (x, z) => ([...f.solid, ...f.rooms].some((r) => x > r[0] && x < r[2] && z > r[1] && z < r[3]) ? "p" : null)).map((c) => ({ at: c.at, y0: -0.25, y1: 0 })), material);
    group.add(plates.mesh);
    const box = around(f.rooms);
    return { ...f, material, mesh: plates.mesh, id: `flat:${f.no}`, at: middle(box, WALL + 0.2) };
  });
  group.add(kit.blocks(floor.flats.flatMap((f) => subtract(f.solid, [...f.rooms, ...f.gaps]).map((at) => ({ at, y0: 0, y1: WALL, color: "#e8ece8" }))), wallTop).mesh);

  group.add(kit.blocks(floor.parts.map((p) => ({ at: p.at, y0: -0.25, y1: p.kind === "passage" ? -0.02 : p.kind === "stairs" ? 0.1 : WALL, color: PARTS[p.kind] }))).mesh);
  const treads: Block[] = floor.parts.filter((p) => p.kind === "stairs").flatMap(({ at: [x0, z0, x1, z1] }) =>
    // Two flights side by side, one rising, one carrying on up.
    Array.from({ length: 9 }, (_, i) => {
      const w = (x1 - x0 - 1.8) / 9;
      const x = x0 + 0.9 + i * w;
      return [
        { at: [x, z0 + 0.5, x + w, (z0 + z1) / 2 - 0.1] as Rect, y0: 0.1, y1: 0.2 + i * 0.09, color: "#c3ccc8" },
        { at: [x, (z0 + z1) / 2 + 0.1, x + w, z1 - 0.5] as Rect, y0: 0.1, y1: 1.8 - i * 0.09, color: "#c3ccc8" },
      ];
    }).flat(),
  );
  group.add(kit.blocks(treads).mesh);

  const all = around(floor.flats.flatMap((f) => f.solid));
  const parts = floor.parts.filter((p) => p.kind !== "passage" && p.kind !== "shaft").map((p, i) => ({ id: `part:${i}`, text: p.name, at: middle(p.at, WALL + 0.4) }));
  return {
    group,
    bounds: corners(all, [0, WALL]),
    centre: middle(all, 0.5),
    labels: [...flats.map((f) => ({ id: f.id, text: `${f.no}\n${f.type.replace("BHK ", "BHK\n")}`, at: f.at })), ...parts],
    show(state) {
      flats.forEach((f) => f.material.color.set(f.no === state.flat ? BOARD : f.unit ? FLAT_OPEN : FLAT_SHUT));
      return { labels: this.labels.map((l) => l.id), on: state.flat ? `flat:${state.flat}` : null };
    },
    pick(ray) {
      const hit = ray.intersectObjects(flats.map((f) => f.mesh), false)[0];
      return flats.find((f) => f.mesh === hit?.object)?.id ?? null;
    },
    focus: (state) => flats.find((f) => f.no === state.flat)?.at ?? null,
  };
}

// ------------------------------------------------------------------------------------------------------------- Flat

const FLOORS: Record<Finish, string> = { tile: "#dfd6c2", kitchen: "#d5cdbd", wet: "#b9cfcf", utility: "#c39a7c" };
export const CUT = 1.2;

export interface FlatLevel extends Level { cut: (height: number) => void }

export function buildFlat(kit: Kit, unit: Unit, ceiling: number): FlatLevel {
  const group = kit.group();
  const { rooms, walls, openings, furniture } = unit;

  const whole = [...walls, ...rooms.flatMap((r) => r.rects)];
  const footprint = cells(whole, (x, z) => (whole.some((r) => x > r[0] && x < r[2] && z > r[1] && z < r[3]) ? "f" : null)).map((c) => c.at);
  group.add(kit.blocks(footprint.map((at) => ({ at, y0: -0.3, y1: -0.01, color: "#c8c0ae" }))).mesh);
  // The ceiling faces down only, so it is there when you stand in a room and gone when you look in from above.
  const lid = kit.blocks(footprint.map((at) => ({ at, y0: ceiling, y1: ceiling + 0.02 })), [
    ...Array.from({ length: 2 }, () => kit.paint("#fff", { visible: false })), kit.paint("#fff", { visible: false }), kit.paint("#fbfbf8", { emissive: "#8f8d86" }),
    ...Array.from({ length: 2 }, () => kit.paint("#fff", { visible: false })),
  ]);
  group.add(lid.mesh);

  const floors = rooms.map((r) => {
    const material = kit.paint(FLOORS[r.finish]);
    const { mesh } = kit.blocks(r.rects.map((at) => ({ at, y0: -0.05, y1: 0 })), material);
    group.add(mesh);
    return { id: r.id, mesh, material, color: FLOORS[r.finish] };
  });

  const side = kit.paint("#ffffff");
  const top = kit.paint("#3f4f49");
  const pieces = wallPieces(unit, ceiling);
  const shell = kit.blocks(pieces.map((p) => ({ ...p, color: "#f4f1ea" })), [side, side, top, side, side, side]);
  // Skirting: the bottom of the same walls, a centimetre fatter.
  const skirting = pieces.filter((p) => p.y0 === 0 && p.y1 === ceiling).map(({ at: [a, b, c, d] }): Block => ({ at: [a - 0.012, b - 0.012, c + 0.012, d + 0.012], y0: 0, y1: 0.09, color: "#c9bfae" }));

  const solid: Block[] = [];
  const panes: Block[] = [];
  const frame = (at: Rect, sill: number, head: number, color: string, mullions: number) => {
    const [x0, z0, x1, z1] = at;
    const wide = x1 - x0 > z1 - z0;
    const mid = wide ? (z0 + z1) / 2 : (x0 + x1) / 2;
    const t = 0.05;
    const bar = (from: number, to: number, y0: number, y1: number, deep = 0.035): Block => ({ at: wide ? [from, mid - deep, to, mid + deep] : [mid - deep, from, mid + deep, to], y0, y1, color });
    const [a, b] = wide ? [x0, x1] : [z0, z1];
    solid.push(bar(a, a + t, sill, head), bar(b - t, b, sill, head), bar(a, b, head - t, head));
    if (sill) solid.push(bar(a, b, sill, sill + t));
    for (let i = 1; i <= mullions; i++) solid.push(bar(a + ((b - a) * i) / (mullions + 1) - 0.02, a + ((b - a) * i) / (mullions + 1) + 0.02, sill, head));
    if (sill) panes.push(bar(a + t, b - t, sill + t, head - t, 0.006));
  };
  for (const o of openings) {
    const head = o.head ?? 2.1;
    const long = Math.max(o.at[2] - o.at[0], o.at[3] - o.at[1]);
    if (o.kind === "window") frame(o.at, o.sill ?? 0.75, head, "#5c6a66", long > 1.6 ? 2 : long > 0.65 ? 1 : 0);
    if (o.kind === "slide") frame(o.at, 0, head, "#5c6a66", 0);
    if (o.kind === "door") {
      // Architrave: a lining as deep as the wall, standing a little proud of it.
      const [x0, z0, x1, z1] = o.at;
      const wide = x1 - x0 > z1 - z0;
      const [p, t] = [0.015, 0.035];
      const wood = "#8a6a48";
      solid.push(
        { at: wide ? [x0, z0 - p, x0 + t, z1 + p] : [x0 - p, z0, x1 + p, z0 + t], y0: 0, y1: head, color: wood },
        { at: wide ? [x1 - t, z0 - p, x1, z1 + p] : [x0 - p, z1 - t, x1 + p, z1], y0: 0, y1: head, color: wood },
        { at: wide ? [x0, z0 - p, x1, z1 + p] : [x0 - p, z0, x1 + p, z1], y0: head - t, y1: head, color: wood },
      );
      if (o.leaf) solid.push({ at: o.leaf, y0: 0.01, y1: head - t, color: "#a98258" });
    }
  }
  furniture.filter((f) => f.kind === "screen").forEach((f) => panes.push({ at: f.at, y0: 0.05, y1: 1.95, color: "#dff1ef" }));

  const stuff = [...skirting, ...solid, ...furniture.flatMap(furnish)];
  const square = kit.blocks(stuff.filter((b) => !b.round));
  const round = kit.blocks(stuff.filter((b) => b.round), undefined, true);
  const glass = kit.blocks(panes, kit.paint("#eaf6f8", { transparent: true, opacity: 0.22, depthWrite: false, emissive: "#8fb3bb" }));
  group.add(shell.mesh, square.mesh, round.mesh, glass.mesh);

  const all = around(whole);
  return {
    group,
    bounds: corners(all, [0, CUT]),
    centre: middle(all, 0.4),
    labels: rooms.map((r) => ({ id: r.id, text: r.short, at: middle(r.rects[0], 0.9) })),
    show(state) {
      const mark = state.view !== "walk";
      floors.forEach((f) => f.material.color.set(mark && f.id === state.room ? BOARD : f.color));
      return { labels: mark ? rooms.map((r) => r.id) : [], on: state.room };
    },
    pick(ray) {
      const point = ray.ray.intersectPlane(floorPlane, new Vector3());
      if (!point) return null;
      return rooms.find((r) => r.rects.some((q) => point.x > q[0] && point.x < q[2] && point.z > q[1] && point.z < q[3]))?.id ?? null;
    },
    focus: (state) => {
      const r = rooms.find((x) => x.id === state.room);
      return r ? middle(r.rects[0], 0.4) : null;
    },
    cut(height) {
      [shell, square, round, glass].forEach((b) => b.cut(height));
    },
  };
}
