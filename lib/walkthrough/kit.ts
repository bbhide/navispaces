import {
  BoxGeometry, BufferGeometry, Color, CylinderGeometry, ExtrudeGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshLambertMaterial, Path, Shape, Vector2,
  type Material,
} from "three";
import type { Point, Poly, Rect } from "./types";

/** Drawing helpers shared by the three levels. Everything made here is remembered, so `dispose` can free it all. */
export function createKit() {
  const geometries: BufferGeometry[] = [];
  const materials: Material[] = [];
  const meshes: InstancedMesh[] = [];

  const own = <T extends BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const paint = (color: string, more: ConstructorParameters<typeof MeshLambertMaterial>[0] = {}) => {
    const m = new MeshLambertMaterial({ color, ...more });
    materials.push(m);
    return m;
  };
  const cube = own(new BoxGeometry(1, 1, 1));
  const drum = own(new CylinderGeometry(0.5, 0.5, 1, 20));
  const plain = paint("#ffffff");

  /** A solid with a flat base: a rectangle on plan, from height y0 to y1. */
  interface Block { at: Rect; y0: number; y1: number; color?: string; round?: boolean }

  /**
   * Many blocks in one draw call. `cut` slices them all off at a height, which is how the dollhouse opens the flat up:
   * the blocks are made shorter, so their tops stay closed.
   */
  function blocks(list: Block[], material: Material | Material[] = plain, round = false) {
    const mesh = new InstancedMesh(round ? drum : cube, material, list.length);
    mesh.frustumCulled = false;
    meshes.push(mesh);
    const m = new Matrix4();
    const c = new Color();
    const cut = (height: number) => {
      list.forEach(({ at: [x0, z0, x1, z1], y0, y1 }, i) => {
        const top = Math.min(y1, height);
        if (top <= y0) m.makeScale(0, 0, 0);
        else m.makeScale(x1 - x0, top - y0, z1 - z0).setPosition((x0 + x1) / 2, (y0 + top) / 2, (z0 + z1) / 2);
        mesh.setMatrixAt(i, m);
      });
      mesh.instanceMatrix.needsUpdate = true;
      mesh.boundingSphere = null;
    };
    list.forEach((b, i) => mesh.setColorAt(i, c.set(b.color ?? "#ffffff")));
    cut(Infinity);
    return { mesh, cut };
  }

  /** A plan shape pulled up to a height. `at` turns plan units into metres on the ground. */
  function slab(poly: Poly, at: (p: Point) => Point, height: number) {
    // Shapes are drawn flat in x and y, then tipped over, which turns y into minus z.
    const flat = (points: Point[]) => points.map((q) => at(q)).map(([x, z]) => new Vector2(x, -z));
    const shape = new Shape(flat(poly.points));
    shape.holes.push(...(poly.holes ?? []).map((h) => new Path(flat(h))));
    return own(new ExtrudeGeometry(shape, { depth: height, bevelEnabled: false }).rotateX(-Math.PI / 2));
  }

  return {
    own, paint, blocks, slab, plain,
    mesh: (geometry: BufferGeometry, material: Material, y = 0) => {
      const m = new Mesh(geometry, material);
      m.position.y = y;
      return m;
    },
    group: () => new Group(),
    keep: (mesh: InstancedMesh) => {
      meshes.push(mesh);
      return mesh;
    },
    dispose() {
      meshes.forEach((m) => m.dispose());
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}
export type Kit = ReturnType<typeof createKit>;
export type Block = Parameters<Kit["blocks"]>[0][number];
