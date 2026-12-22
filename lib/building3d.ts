import {
  BoxGeometry, Color, DirectionalLight, EdgesGeometry, Group, HemisphereLight, InstancedMesh, LineBasicMaterial, LineSegments,
  Matrix4, Mesh, MeshLambertMaterial, PerspectiveCamera, Raycaster, Scene, Vector2, Vector3, WebGLRenderer,
} from "three";
import { bhkColour, type Plate } from "./building";

/** The WebGL side of the building explorer. Only ever loaded with import(), so three.js stays out of page bundles. */

export interface ViewState {
  level: "building" | "floor";
  view: "side" | "top";
  tower: number; // from 0
  floor: number; // from 1
  flat: number | null;
}

interface Options {
  host: HTMLElement;
  label: HTMLElement;
  plate: Plate;
  towers: number;
  floors: number;
  state: ViewState;
  onFloor: (tower: number, floor: number) => void;
  onFlat: (flat: number) => void;
}

interface Pose { theta: number; phi: number; target: Vector3; dist: number }

const STOREY = 3.1;
const SLAB = 0.5;
const FLAT_H = 1.3;
const FLAT_H_ON = 2.2;
const MOVE_MS = 700;
const DRAG_PX = 6;
const TAN = Math.tan((24 / 2) * (Math.PI / 180));

const BOARD = new Color("#f4c430");
const TOWER_ON = { body: new Color("#2b4d41"), slab: new Color("#8ba69a") };
const TOWER_OFF = { body: new Color("#a9bab2"), slab: new Color("#ccd7d1") };
const BELOW = { body: new Color("#c9d4ce"), slab: new Color("#dbe3de") };

/** Throws if the browser has no WebGL. */
export function createBuilding({ host, label, plate, towers, floors, state: first, onFloor, onFlat }: Options) {
  const renderer = new WebGLRenderer({ antialias: true, alpha: true });
  const canvas = renderer.domElement;
  host.prepend(canvas);

  const scene = new Scene();
  const camera = new PerspectiveCamera(24, 1, 1, 1000);
  const sun = new DirectionalLight(0xffffff, 1.5);
  sun.position.set(0.7, 1, 0.45);
  scene.add(new HemisphereLight(0xffffff, 0xaab8b1, 2.1), sun);

  const box = new BoxGeometry(1, 1, 1);
  const edges = new EdgesGeometry(box);
  const materials: (MeshLambertMaterial | LineBasicMaterial)[] = [];
  const paint = (color: Color | string) => {
    const m = new MeshLambertMaterial({ color });
    materials.push(m);
    return m;
  };
  const ink = new LineBasicMaterial({ color: "#10261f" });
  materials.push(ink);
  const block = (color: Color | string, w: number, h: number, d: number, x: number, y: number, z: number) => {
    const m = new Mesh(box, paint(color));
    m.scale.set(w, h, d);
    m.position.set(x, y, z);
    return m;
  };

  // Towers stand in one row up to three, two rows beyond that.
  const W = plate.width + 2;
  const D = plate.depth + 2;
  const perRow = towers <= 3 ? towers : Math.ceil(towers / 2);
  const rowCount = Math.ceil(towers / perRow);
  const spots = Array.from({ length: towers }, (_, i) => {
    const row = Math.floor(i / perRow);
    const inRow = Math.min(perRow, towers - row * perRow);
    return new Vector3(((i % perRow) - (inRow - 1) / 2) * (W + 10), 0, ((rowCount - 1) / 2 - row) * (D + 12));
  });
  const siteW = perRow * (W + 10) + 4;
  const siteD = rowCount * (D + 12) + 2;
  const ground = block("#d3ddd7", siteW, 0.6, siteD, 0, -0.3, 0);
  scene.add(ground);

  // One instanced mesh for the storeys and one for the slabs, whatever the number of towers.
  const bodies = new InstancedMesh(box, paint("#ffffff"), towers * floors);
  const slabs = new InstancedMesh(box, paint("#ffffff"), towers * floors);
  scene.add(bodies, slabs);
  let shown: { tower: number; floor: number }[] = [];

  // The cutaway floor. Every floor is alike, so one group is moved to wherever it is needed.
  const cut = new Group();
  cut.add(block("#f6f8f5", W, SLAB, D, 0, SLAB / 2, 0));
  const { core } = plate;
  cut.add(block("#8c9a95", core.w, 2.4, core.d, core.x, SLAB + 1.2, core.z));
  const picked = paint(BOARD);
  const typePaint = new Map<number, MeshLambertMaterial>();
  const flats = plate.flats.map((f) => {
    if (!typePaint.has(f.bhk)) typePaint.set(f.bhk, paint(bhkColour(f.bhk)));
    const mesh = new Mesh(box, typePaint.get(f.bhk));
    mesh.add(new LineSegments(edges, ink));
    mesh.position.set(f.x, 0, f.z);
    cut.add(mesh);
    return mesh;
  });
  scene.add(cut);

  let st = first;
  let pose: Pose;
  let move: { from: Pose; to: Pose; start: number | null } | null = null;
  let size = { w: 0, h: 0 };

  function arrange() {
    const cutaway = st.level === "floor";
    shown = [];
    const m = new Matrix4();
    spots.forEach((s, tower) => {
      if (cutaway && tower !== st.tower) return;
      const top = cutaway ? st.floor - 1 : floors;
      for (let floor = 1; floor <= top; floor++) {
        const i = shown.length;
        const y = (floor - 1) * STOREY;
        const on = !cutaway && tower === st.tower && floor === st.floor;
        const tone = cutaway ? BELOW : tower === st.tower ? TOWER_ON : TOWER_OFF;
        m.makeScale(W, SLAB, D).setPosition(s.x, y + SLAB / 2, s.z);
        slabs.setMatrixAt(i, m);
        slabs.setColorAt(i, on ? BOARD : tone.slab);
        m.makeScale(on ? W : W - 1.4, STOREY - SLAB, on ? D : D - 1.4).setPosition(s.x, y + (STOREY + SLAB) / 2, s.z);
        bodies.setMatrixAt(i, m);
        bodies.setColorAt(i, on ? BOARD : tone.body);
        shown.push({ tower, floor });
      }
    });
    for (const mesh of [bodies, slabs]) {
      mesh.count = shown.length;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingSphere(); // used to pick and to skip drawing, and not refreshed by itself
    }
    ground.visible = !cutaway;
    cut.visible = cutaway;
    cut.position.copy(spots[st.tower]).setY((st.floor - 1) * STOREY);
    flats.forEach((mesh, i) => {
      const f = plate.flats[i];
      const on = i === st.flat;
      const h = on ? FLAT_H_ON : FLAT_H;
      mesh.material = on ? picked : typePaint.get(f.bhk)!;
      mesh.scale.set(f.w - 0.35, h, f.d - 0.35);
      mesh.position.y = SLAB + h / 2;
    });
  }

  /** Directions of the camera's right, up and back for an angle round and an angle down from overhead. */
  function axes(theta: number, phi: number) {
    const [st, ct, sp, cp] = [Math.sin(theta), Math.cos(theta), Math.sin(phi), Math.cos(phi)];
    return { right: new Vector3(ct, 0, -st), up: new Vector3(-cp * st, sp, -cp * ct), back: new Vector3(sp * st, cp, sp * ct) };
  }

  /** How far back the camera must stand for the current subject to fit the canvas. */
  function fit(theta: number, phi: number): number {
    const { right, up, back } = axes(theta, phi);
    const points: Vector3[] = [];
    if (st.level === "floor") {
      for (const x of [-W / 2, W / 2]) for (const z of [-D / 2, D / 2]) for (const y of [-1.5, 1.5]) points.push(new Vector3(x, y, z));
    } else {
      // A drum round the towers, so turning them does not make the picture grow and shrink.
      const r = Math.hypot(siteW - 12, siteD - 12) / 2;
      const half = (floors * STOREY) / 2;
      for (let a = 0; a < 16; a++) for (const y of [-half, half]) points.push(new Vector3(r * Math.cos((a * Math.PI) / 8), y, r * Math.sin((a * Math.PI) / 8)));
    }
    const aspect = size.w / size.h;
    let dist = 0;
    for (const p of points) {
      dist = Math.max(dist, p.dot(back) + (Math.abs(p.dot(right)) * 1.1) / (TAN * aspect), p.dot(back) + (Math.abs(p.dot(up)) * 1.1) / TAN);
    }
    return dist;
  }

  function preset(): Pose {
    const top = st.level === "floor" && st.view === "top";
    const theta = top ? 0 : 0.6;
    const phi = top ? 0 : st.level === "floor" ? 0.85 : 1.25;
    const target = st.level === "floor"
      ? spots[st.tower].clone().setY((st.floor - 1) * STOREY + 1.5)
      : new Vector3(0, (floors * STOREY) / 2, 0);
    return { theta, phi, target, dist: fit(theta, phi) };
  }

  function go(animate: boolean) {
    const to = preset();
    if (!animate || matchMedia("(prefers-reduced-motion: reduce)").matches) {
      pose = to;
      move = null;
    } else {
      // Take the short way round.
      const turn = 2 * Math.PI;
      to.theta += Math.round((pose.theta - to.theta) / turn) * turn;
      move = { from: { ...pose, target: pose.target.clone() }, to, start: null };
    }
    invalidate();
  }

  // Frames are drawn only when something has changed and the canvas is on screen.
  let raf = 0;
  let dirty = false;
  let onScreen = true;
  function invalidate() {
    dirty = true;
    if (onScreen && !raf) raf = requestAnimationFrame(frame);
  }

  function frame(now: number) {
    raf = 0;
    if (!size.w || !size.h) return;
    if (move) {
      move.start ??= now;
      const t = Math.min(1, (now - move.start) / MOVE_MS);
      const e = t * t * (3 - 2 * t);
      const { from, to } = move;
      const mix = (a: number, b: number) => a + (b - a) * e;
      pose = {
        theta: mix(from.theta, to.theta), phi: mix(from.phi, to.phi), dist: mix(from.dist, to.dist),
        target: from.target.clone().lerp(to.target, e),
      };
      if (t === 1) move = null;
    }
    draw();
    if (move) invalidate();
  }

  function draw() {
    dirty = false;
    const { up, back } = axes(pose.theta, pose.phi);
    camera.up.copy(up);
    camera.position.copy(pose.target).addScaledVector(back, pose.dist);
    camera.lookAt(pose.target);
    camera.near = Math.max(1, pose.dist - 300);
    camera.far = pose.dist + 500;
    camera.updateProjectionMatrix();
    renderer.render(scene, camera);

    const f = st.level === "floor" && st.flat !== null ? plate.flats[st.flat] : null;
    label.style.display = f ? "block" : "none";
    if (!f) return;
    const at = new Vector3(f.x, SLAB + FLAT_H_ON, f.z).add(cut.position).project(camera);
    const half = label.offsetWidth / 2 + 6;
    const x = Math.min(size.w - half, Math.max(half, ((at.x + 1) / 2) * size.w));
    const y = Math.max(label.offsetHeight + 6, ((1 - at.y) / 2) * size.h);
    label.style.transform = `translate(${x}px, ${y}px) translate(-50%, -100%)`;
  }

  function resize() {
    size = { w: host.clientWidth, h: host.clientHeight };
    if (!size.w || !size.h) return;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(size.w, size.h);
    camera.aspect = size.w / size.h;
    if (move) move.to.dist = fit(move.to.theta, move.to.phi);
    else pose.dist = fit(pose.theta, pose.phi);
    draw(); // at once, because resizing clears the canvas
    if (move) invalidate();
  }

  // Pointer: a drag turns the model, a tap picks. With touch-action: pan-y in the CSS, the browser keeps vertical swipes for the page.
  const ray = new Raycaster();
  let down: { id: number; x: number; y: number; fromX: number; fromY: number; dragging: boolean } | null = null;

  function pick(e: PointerEvent) {
    const r = canvas.getBoundingClientRect();
    ray.setFromCamera(new Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), camera);
    if (st.level === "floor") {
      const hit = ray.intersectObjects(flats, false)[0];
      if (hit) onFlat(flats.indexOf(hit.object as (typeof flats)[number]));
    } else {
      const hit = ray.intersectObjects([bodies, slabs], false)[0];
      if (hit?.instanceId !== undefined) onFloor(shown[hit.instanceId].tower, shown[hit.instanceId].floor);
    }
  }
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
    }
    const dx = e.clientX - down.x;
    const dy = e.pointerType === "touch" ? 0 : e.clientY - down.y;
    down.x = e.clientX;
    down.y = e.clientY;
    if (move) return;
    pose.theta -= dx * 0.008;
    if (!(st.level === "floor" && st.view === "top")) {
      const [min, max] = st.level === "floor" ? [0.35, 1.3] : [0.6, 1.5];
      pose.phi = Math.min(max, Math.max(min, pose.phi - dy * 0.006));
    }
    pose.dist = fit(pose.theta, pose.phi);
    invalidate();
  }
  function onUp(e: PointerEvent) {
    if (!down || e.pointerId !== down.id) return;
    const tap = !down.dragging;
    down = null;
    if (tap) pick(e);
  }
  function onCancel() {
    down = null;
  }
  canvas.addEventListener("pointerdown", onDown);
  canvas.addEventListener("pointermove", onMove);
  canvas.addEventListener("pointerup", onUp);
  canvas.addEventListener("pointercancel", onCancel);
  canvas.addEventListener("webglcontextrestored", invalidate);

  arrange();
  size = { w: host.clientWidth || 1, h: host.clientHeight || 1 };
  pose = preset();
  resize();

  const sizes = new ResizeObserver(resize);
  sizes.observe(host);
  const sight = new IntersectionObserver(([entry]) => {
    onScreen = entry.isIntersecting;
    if (!onScreen) {
      cancelAnimationFrame(raf);
      raf = 0;
      if (move) dirty = true;
    } else if (dirty) invalidate();
  });
  sight.observe(host);

  return {
    set(next: ViewState) {
      const was = st;
      st = next;
      arrange();
      if (was.level !== next.level || was.view !== next.view) go(true);
      else if (next.level === "floor" && (was.tower !== next.tower || was.floor !== next.floor)) {
        // Same picture one storey up or down: carry the camera along and keep the visitor's angle.
        const { target } = preset();
        if (move) move.to.target = target;
        else pose.target = target;
        invalidate();
      } else invalidate();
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
      bodies.dispose();
      slabs.dispose();
      box.dispose();
      edges.dispose();
      materials.forEach((m) => m.dispose());
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
      label.style.display = "none";
    },
  };
}
