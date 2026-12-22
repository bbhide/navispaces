import { Color, DirectionalLight, Euler, HemisphereLight, PerspectiveCamera, Quaternion, Raycaster, Scene, Vector2, Vector3, WebGLRenderer } from "three";
import { route } from "./geometry";
import { createKit, type Kit } from "./kit";
import { buildFlat, buildFloor, buildSite, CUT, type FlatLevel, type Level } from "./levels";
import type { Point, Unit, ViewState, Walkthrough } from "./types";

/** The WebGL side of a walkthrough. Only ever loaded with import(), so three.js stays out of page bundles. */

interface Options {
  host: HTMLElement;
  /** Filled with the names drawn over the model. */
  labels: HTMLElement;
  /** Turned so that it points north. */
  compass: HTMLElement;
  project: Walkthrough;
  state: ViewState;
  onPick: (id: string) => void;
  /** The camera has finished walking to a room. */
  onArrive: (room: string) => void;
  /** The visitor has started looking around for themselves. */
  onLook: () => void;
}

/** Looking at a point from outside. `theta` goes round it, `phi` comes down from overhead. */
interface Orbit { theta: number; phi: number; zoom: number }
/** Standing in a room. Yaw 0 faces north, like theta. */
interface Stand { x: number; z: number; yaw: number; pitch: number }
interface Shot { pos: Vector3; quat: Quaternion; fov: number }

const EYE = 1.5;
const LEVEL_LOOK = 0.1; // walking, the eyes are a little below level
const MOVE_MS = 1100;
const DRAG_PX = 6;
const WALK_SPEED = 1.5; // metres a second
const TURN_RATE = 4.5;
const RAD = Math.PI / 180;
const ORBIT_FOV = 26;
const PLAN_FOV = 9;
const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
/** The short way round from one angle to another. */
const swing = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));
/** How far to look down to see what stands at `to`: hardly at all across a room, a good way in a small one. */
const tilt = (from: Point, to: Point) => -Math.min(0.6, Math.max(LEVEL_LOOK, Math.atan2(EYE - 0.7, Math.hypot(to[0] - from[0], to[1] - from[1]))));
const facing = (from: Point, to: Point) => Math.atan2(-(to[0] - from[0]), -(to[1] - from[1]));

/** Throws if the browser has no WebGL. */
export function createWalkthrough({ host, labels, compass, project, state: first, onPick, onArrive, onLook }: Options) {
  const renderer = new WebGLRenderer({ antialias: true });
  const canvas = renderer.domElement;
  host.prepend(canvas);
  const scene = new Scene();
  const camera = new PerspectiveCamera(ORBIT_FOV, 1, 0.05, 2000);
  const sun = new DirectionalLight(0xffffff, 1.35);
  sun.position.set(-0.55, 1, 0.75);
  const fill = new DirectionalLight(0xffffff, 0.35);
  fill.position.set(0.8, 0.3, -0.4);
  const sky = new HemisphereLight(0xffffff, 0xb9b4a6, 1.95);
  scene.add(sky, sun, fill);
  const backdrop = { out: new Color("#e9efeb"), in: new Color("#cfe3ec") };

  let st = first;
  let size = { w: 1, h: 1 };
  let level: Level;
  let kit: Kit | null = null;
  let built = "";
  let cut = Infinity;
  let orbit: Orbit = { theta: 0, phi: 1, zoom: 1 };
  let stand: Stand = { x: 0, z: 0, yaw: 0, pitch: -0.08 };
  let tags = new Map<string, { el: HTMLElement; at: Vector3 }>();
  let shown: { labels: string[]; on: string | null } = { labels: [], on: null };

  let blend: { from: Shot; cutFrom: number; start: number | null } | null = null;
  /** `names` are the points of `way`. After an interruption the first has none, and `ends` are the two points it lies between. */
  let walk: { way: Point[]; names: string[]; ends: string[]; long: number; gone: number; room: string; look: number; tilt: number; last: number | null; free: boolean } | null = null;
  let spin: { left: number; last: number | null } | null = null;

  const walking = () => st.level === "flat" && st.view === "walk";
  const unit = (): Unit => project.floor.flats.find((f) => f.no === st.flat)!.unit!;

  /** Swaps the model when the visitor moves between the site, the floor and a flat. */
  function build() {
    const want = st.level === "flat" ? `flat:${st.flat}` : st.level;
    if (want === built) return false;
    if (kit) {
      scene.remove(level.group);
      kit.dispose();
    }
    built = want;
    kit = createKit();
    level = st.level === "site" ? buildSite(kit, project) : st.level === "floor" ? buildFloor(kit, project) : buildFlat(kit, unit(), project.ceiling);
    scene.add(level.group);
    cut = Infinity;
    tags = new Map(level.labels.map((l) => {
      const el = document.createElement("span");
      el.textContent = l.text;
      return [l.id, { el, at: l.at }];
    }));
    labels.replaceChildren(...[...tags.values()].map((t) => t.el));
    return true;
  }

  function preset() {
    const plan = st.level === "flat" && st.view === "plan";
    orbit = st.level === "site"
      ? { theta: -0.75, phi: 0.95, zoom: 1 }
      : plan ? { theta: 0, phi: 0, zoom: 1 } : st.level === "floor" ? { theta: 0.16, phi: 0.45, zoom: 1 } : { theta: 0.45, phi: 0.68, zoom: 1 };
  }

  const pose = new Quaternion();
  const look = (yaw: number, pitch: number) => pose.clone().setFromEuler(new Euler(pitch, yaw, 0, "YXZ"));

  /** Where the camera belongs right now, were nothing moving. */
  function shot(): Shot {
    const aspect = size.w / size.h;
    if (walking()) {
      // Wide enough to take in a small room, without the stretched edges of a very wide lens.
      const fov = Math.min(78, Math.max(58, (2 * Math.atan(Math.tan(34 * RAD) / Math.min(aspect, 1.25))) / RAD));
      return { pos: new Vector3(stand.x, EYE, stand.z), quat: look(stand.yaw, stand.pitch), fov };
    }
    const fov = st.level === "flat" && st.view === "plan" ? PLAN_FOV : ORBIT_FOV;
    const quat = look(orbit.theta, orbit.phi - Math.PI / 2);
    const right = new Vector3(1, 0, 0).applyQuaternion(quat);
    const up = new Vector3(0, 1, 0).applyQuaternion(quat);
    const back = new Vector3(0, 0, 1).applyQuaternion(quat);
    const tan = Math.tan((fov / 2) * RAD);
    // Far enough back for everything to fit, and centred on what is seen rather than on the middle of the model.
    const fit = (centre: Vector3) => {
      let dist = 0;
      for (const p of level.bounds) {
        const v = p.clone().sub(centre);
        dist = Math.max(dist, v.dot(back) + (Math.abs(v.dot(right)) * 1.08) / (tan * aspect), v.dot(back) + (Math.abs(v.dot(up)) * 1.12) / tan);
      }
      return dist;
    };
    const centre = level.centre.clone();
    const dist = fit(centre);
    const [xs, ys] = [right, up].map((axis) => level.bounds.map((p) => {
      const v = p.clone().sub(centre);
      return v.dot(axis) / (dist - v.dot(back));
    }));
    const mid = (v: number[]) => ((Math.min(...v) + Math.max(...v)) / 2) * dist;
    centre.addScaledVector(right, mid(xs)).addScaledVector(up, mid(ys));
    const from = fit(centre) / orbit.zoom;
    const focus = orbit.zoom > 1 ? level.focus(st) : null;
    if (focus) centre.lerp(focus, Math.min(1, orbit.zoom - 1));
    return { pos: centre.addScaledVector(back, from), quat, fov };
  }

  const now = (): Shot => ({ pos: camera.position.clone(), quat: camera.quaternion.clone(), fov: camera.fov });
  const wantedCut = () => (st.level === "flat" && st.view !== "walk" ? CUT : project.ceiling);

  function startBlend() {
    if (still()) {
      blend = null;
      setCut(wantedCut());
    } else blend = { from: now(), cutFrom: Math.min(cut, project.ceiling), start: null };
  }
  function setCut(height: number) {
    if (st.level !== "flat" || Math.abs(height - cut) < 0.001) return;
    cut = height;
    (level as FlatLevel).cut(height >= project.ceiling ? Infinity : height);
  }

  /** Stands in a room at once, facing the way the tour faces. */
  function place(id: string) {
    const u = unit();
    const room = u.rooms.find((r) => r.id === id)!;
    const [x, z] = u.path.points[room.stop];
    stand = { x, z, yaw: facing([x, z], room.look), pitch: tilt([x, z], room.look) };
    here = room.stop;
  }
  let here = "";

  function walkTo(id: string) {
    const u = unit();
    const room = u.rooms.find((r) => r.id === id)!;
    if (still()) {
      place(id);
      walk = null;
      onArrive(id);
      return;
    }
    const points = u.path.points;
    const from = here;
    const named = route(u.path, from, room.stop);
    let way = named.map((n) => points[n]);
    let ends = [from, named[1] ?? from];
    if (walk) {
      // Interrupted between two points: carry on along that stretch, to whichever end of it makes the shorter walk.
      const { at, next } = along(walk.way, walk.gone);
      ends = next <= 1 ? walk.ends : walk.names.slice(next - 1, next + 1);
      const ways = ends.map((n) => route(u.path, n, room.stop));
      const [a, b] = ways.map((w) => [at, ...w.map((n) => points[n])]);
      const pick = span(a) <= span(b) ? 0 : 1;
      way = pick ? b : a;
      named.splice(0, named.length, "", ...ways[pick]);
    }
    here = room.stop;
    walk = { way, names: named, ends, long: span(way), gone: 0, room: id, look: facing(way[way.length - 1], room.look), tilt: tilt(way[way.length - 1], room.look), last: null, free: false };
  }
  const span = (way: Point[]) => way.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - way[i][0], p[1] - way[i][1]), 0);
  function along(way: Point[], gone: number): { at: Point; next: number } {
    let left = gone;
    for (let i = 1; i < way.length; i++) {
      const [a, b] = [way[i - 1], way[i]];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (left <= len) return { at: len ? [a[0] + ((b[0] - a[0]) * left) / len, a[1] + ((b[1] - a[1]) * left) / len] : a, next: i };
      left -= len;
    }
    return { at: way[way.length - 1], next: way.length - 1 };
  }

  function stepWalk(t: number) {
    if (!walk) return;
    const dt = walk.last === null ? 0 : Math.min(0.05, (t - walk.last) / 1000);
    walk.last = t;
    const left = walk.long - walk.gone;
    // Ease in and out of each walk, and slow down while still turning towards the way ahead.
    const ahead = along(walk.way, Math.min(walk.long, walk.gone + 0.7)).at;
    const wish = left > 0.45 ? facing([stand.x, stand.z], ahead) : walk.look;
    const off = walk.free ? 0 : Math.abs(swing(stand.yaw, wish));
    const pace = WALK_SPEED * Math.min(1, 0.25 + left * 1.2, 0.25 + walk.gone * 1.5) * Math.max(0.12, 1 - off / 1.3);
    walk.gone = Math.min(walk.long, walk.gone + pace * dt);
    const { at } = along(walk.way, walk.gone);
    stand.x = at[0];
    stand.z = at[1];
    if (!walk.free) {
      stand.yaw += swing(stand.yaw, wish) * (1 - Math.exp(-dt * TURN_RATE));
      stand.pitch += ((left > 0.45 ? -LEVEL_LOOK : walk.tilt) - stand.pitch) * (1 - Math.exp(-dt * TURN_RATE));
    }
    if (left < 0.002 && (walk.free || Math.abs(swing(stand.yaw, walk.look)) + Math.abs(stand.pitch - walk.tilt) < 0.01)) {
      const { room } = walk;
      walk = null;
      onArrive(room);
    }
  }

  // Frames are drawn only when something has changed and the canvas is on screen.
  let raf = 0;
  let dirty = false;
  let onScreen = true;
  function invalidate() {
    dirty = true;
    if (onScreen && !raf) raf = requestAnimationFrame(frame);
  }
  function frame(t: number) {
    raf = 0;
    if (blend) {
      blend.start ??= t;
      const s = Math.min(1, (t - blend.start) / MOVE_MS);
      const e = s * s * (3 - 2 * s);
      const to = shot();
      camera.position.lerpVectors(blend.from.pos, to.pos, e);
      camera.quaternion.slerpQuaternions(blend.from.quat, to.quat, e);
      camera.fov = blend.from.fov + (to.fov - blend.from.fov) * e;
      setCut(blend.cutFrom + (wantedCut() - blend.cutFrom) * e);
      if (s === 1) blend = null;
    } else {
      stepWalk(t);
      if (spin) {
        const dt = spin.last === null ? 0 : Math.min(0.05, (t - spin.last) / 1000);
        spin.last = t;
        const part = still() ? spin.left : spin.left * (1 - Math.exp(-dt * 8));
        spin.left -= part;
        turnBy(part);
        if (Math.abs(spin.left) < 0.003) spin = null;
      }
      aim();
    }
    draw();
    if (blend || walk || spin) invalidate();
  }
  function aim() {
    const s = shot();
    camera.position.copy(s.pos);
    camera.quaternion.copy(s.quat);
    camera.fov = s.fov;
  }
  const turnBy = (angle: number) => {
    if (walking()) stand.yaw += angle;
    else orbit.theta += angle;
  };

  function draw() {
    dirty = false;
    const inside = walking();
    scene.background = inside && !blend ? backdrop.in : backdrop.out;
    // Under a ceiling the rooms need more light than the open model does. The cut height says how far open it is.
    const lid = st.level === "flat" ? Math.max(0, Math.min(1, (cut - CUT) / (project.ceiling - CUT))) : 0;
    sky.intensity = 1.95 + lid * 0.85;
    fill.intensity = 0.35 + lid * 0.25;
    const far = camera.position.distanceTo(level.centre);
    camera.near = st.level === "flat" && far < 40 ? 0.05 : Math.max(0.5, far * 0.2);
    camera.far = far + 600;
    camera.updateProjectionMatrix();
    renderer.render(scene, camera);

    const yaw = new Euler().setFromQuaternion(camera.quaternion, "YXZ").y;
    compass.style.transform = `rotate(${yaw}rad)`;
    const visible = blend ? new Set<string>() : new Set(shown.labels);
    // Room is kept for the compass, and for the room name beside it.
    const boxes: number[][] = [[size.w - 64, 0, size.w, 66], ...(st.level === "flat" ? [[0, 0, 170, 48]] : [])];
    // The chosen label is placed first, then the rest where they do not run into one already there.
    const order = [...tags].sort(([a], [b]) => Number(b === shown.on) - Number(a === shown.on));
    for (const [id, { el, at }] of order) {
      el.style.visibility = "hidden";
      el.classList.toggle("is-on", id === shown.on);
      if (!visible.has(id)) continue;
      const p = at.clone().project(camera);
      const half = [el.offsetWidth / 2, el.offsetHeight / 2];
      if (p.z > 1) continue;
      if (Math.abs(p.x) > 1 || Math.abs(p.y) > 1) continue;
      // On the site a name stands above its shape, so that a small one is not hidden by it.
      const lift = st.level === "site" ? half[1] + 14 : 0;
      const x = Math.min(size.w - half[0] - 3, Math.max(half[0] + 3, ((p.x + 1) / 2) * size.w));
      const y = Math.min(size.h - half[1] - 3, Math.max(half[1] + 3, ((1 - p.y) / 2) * size.h - lift));
      const box = [x - half[0], y - half[1], x + half[0], y + half[1]];
      if (boxes.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1])) continue;
      boxes.push(box);
      el.style.visibility = "visible";
      el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`;
    }
  }

  function resize() {
    const next = { w: host.clientWidth, h: host.clientHeight };
    if (!next.w || !next.h) return;
    size = next;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(size.w, size.h);
    camera.aspect = size.w / size.h;
    if (!blend) aim();
    draw(); // at once, because resizing clears the canvas
    if (blend || walk) invalidate();
  }

  // Pointer: a drag turns the model or looks around, a tap picks. With touch-action: pan-y in the CSS, the browser keeps
  // vertical swipes for the page.
  const ray = new Raycaster();
  let down: { id: number; x: number; y: number; fromX: number; fromY: number; dragging: boolean } | null = null;
  function onDown(e: PointerEvent) {
    if (!e.isPrimary || e.button !== 0) return;
    down = { id: e.pointerId, x: e.clientX, y: e.clientY, fromX: e.clientX, fromY: e.clientY, dragging: false };
  }
  function onMove(e: PointerEvent) {
    if (!down || e.pointerId !== down.id) return;
    if (!down.dragging) {
      if (Math.hypot(e.clientX - down.fromX, e.clientY - down.fromY) < DRAG_PX) return;
      down.dragging = true;
      canvas.setPointerCapture(e.pointerId);
      spin = null;
      if (walking()) {
        if (walk) walk.free = true;
        onLook();
      }
    }
    const dx = e.clientX - down.x;
    const dy = e.pointerType === "touch" ? 0 : e.clientY - down.y;
    down.x = e.clientX;
    down.y = e.clientY;
    if (blend) return;
    if (walking()) {
      // The room follows the finger, as if you had hold of it.
      const perPixel = (camera.fov * RAD) / size.h;
      stand.yaw += dx * perPixel * 1.3;
      stand.pitch = Math.min(0.9, Math.max(-0.9, stand.pitch + dy * perPixel));
    } else {
      orbit.theta -= dx * 0.008;
      if (!(st.level === "flat" && st.view === "plan")) orbit.phi = Math.min(1.35, Math.max(0.15, orbit.phi - dy * 0.006));
    }
    invalidate();
  }
  function onUp(e: PointerEvent) {
    if (!down || e.pointerId !== down.id) return;
    const tap = !down.dragging;
    down = null;
    if (!tap || walking() || blend) return;
    const r = canvas.getBoundingClientRect();
    ray.setFromCamera(new Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), camera);
    const id = level.pick(ray);
    if (id) onPick(id);
  }
  function onCancel() {
    down = null;
  }
  canvas.addEventListener("pointerdown", onDown);
  canvas.addEventListener("pointermove", onMove);
  canvas.addEventListener("pointerup", onUp);
  canvas.addEventListener("pointercancel", onCancel);
  canvas.addEventListener("webglcontextrestored", invalidate);

  function enter() {
    build();
    preset();
    walk = null;
    spin = null;
    blend = null;
    shown = level.show(st);
    setCut(wantedCut());
    if (walking()) {
      place(st.room);
      onArrive(st.room);
    }
  }
  enter();
  resize();

  const sizes = new ResizeObserver(resize);
  sizes.observe(host);
  const sight = new IntersectionObserver(([entry]) => {
    onScreen = entry.isIntersecting;
    if (!onScreen) {
      cancelAnimationFrame(raf);
      raf = 0;
      if (blend || walk || spin) dirty = true;
    } else if (dirty) invalidate();
  });
  sight.observe(host);

  return {
    set(next: ViewState) {
      const was = st;
      st = next;
      if (was.level !== next.level || (next.level === "flat" && was.flat !== next.flat)) {
        enter();
        aim();
      } else {
        shown = level.show(st);
        if (was.view !== next.view && next.level === "flat") {
          startBlend();
          walk = null;
          spin = null;
          if (walking()) {
            place(next.room);
            onArrive(next.room);
          } else preset();
        } else if (walking() && was.room !== next.room) walkTo(next.room);
        else if (was.siteLevel !== next.siteLevel) startBlend();
        else if (orbit.zoom > 1 && !walking()) startBlend();
      }
      invalidate();
    },
    /** Turns the view, for people who are not dragging. */
    turn(angle: number) {
      if (walk) walk.free = true;
      spin = { left: (spin?.left ?? 0) + angle, last: null };
      invalidate();
    },
    zoom(by: number) {
      if (walking()) return;
      const zoom = Math.min(4, Math.max(1, orbit.zoom * by));
      if (zoom === orbit.zoom) return;
      startBlend();
      orbit.zoom = zoom;
      invalidate();
    },
    dispose() {
      cancelAnimationFrame(raf);
      onScreen = false;
      sizes.disconnect();
      sight.disconnect();
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("pointercancel", onCancel);
      canvas.removeEventListener("webglcontextrestored", invalidate);
      kit?.dispose();
      labels.replaceChildren();
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}
