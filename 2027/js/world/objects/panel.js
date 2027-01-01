// The light panel: a standing board of small lamps that spell 2027 and can be drawn on.
import * as THREE from '../../vendor/three.module.min.js';
import { bar, line, turned } from '../shapes.js';
import { Spring } from '../springs.js';

const COLUMNS = 17;
const ROWS = 7;
const CELL = 0.17;
const WIDTH = COLUMNS * CELL;
const HEIGHT = ROWS * CELL;
const MIDDLE = 1.4; // height of the board's centre

const YEAR = [
  '.................',
  '.###.###.###.###.',
  '...#.#.#...#...#.',
  '.###.#.#.###...#.',
  '.#...#.#.#.....#.',
  '.###.###.###...#.',
  '.................',
].reverse().join('');

export function createPanel({ materials, add, proxy, onChange }) {
  const group = new THREE.Group();
  const board = new THREE.Group(); // turns a little when touched
  board.position.y = MIDDLE;
  group.add(board);

  const count = COLUMNS * ROWS;
  const year = Float32Array.from(YEAR, (c) => (c === '#' ? 1 : 0));
  const level = new Float32Array(count);
  const want = new Float32Array(count);
  const delay = new Float32Array(count);
  const lamps = new THREE.DataTexture(level, COLUMNS, ROWS, THREE.RedFormat, THREE.FloatType);
  lamps.needsUpdate = true; // there from the first frame, so that the entrance does not have to wait for it

  const glowing = `
    uniform sampler2D lamps;
    const vec2 GRID = vec2(${COLUMNS}.0, ${ROWS}.0);
    float lampLevel(vec2 cell) {
      vec2 inside = step(vec2(0.0), cell) * step(cell, GRID - 1.0);
      return texelFetch(lamps, ivec2(clamp(cell, vec2(0.0), GRID - 1.0)), 0).r * inside.x * inside.y;
    }
    // A lamp that is warming up is warmer in colour.
    vec3 lampColour(float l) { return mix(vec3(1.0, 0.80, 0.58), vec3(1.0, 0.975, 0.93), smoothstep(0.1, 0.9, l)); }
    vec3 lampLight(vec2 at, float reach) {
      vec3 sum = vec3(0.0);
      vec2 cell = floor(at);
      for (int x = -2; x <= 2; x++) for (int y = -2; y <= 2; y++) {
        vec2 c = cell + vec2(float(x), float(y));
        vec2 o = at - c - 0.5;
        float l = lampLevel(c);
        float far = dot(o, o);
        sum += lampColour(l) * l * exp(-far * reach) * (1.0 - smoothstep(3.2, 6.2, far));
      }
      return sum;
    }`;
  const uniforms = { lamps: { value: lamps } };

  const tiles = materials.make(`
    vec2 at = vUv * GRID;
    vec2 cell = fract(at);
    vec2 px = fwidth(at);
    vec2 gap = min(cell, 1.0 - cell);
    vec2 g = 1.0 - smoothstep(vec2(0.018), vec2(0.018) + px * 1.2, gap);
    float joint = max(g.x, g.y);
    float bevel = exp(-min(gap.x, gap.y) * 16.0);
    // Each tile is a shallow satin pan, lit from the left.
    vec3 c = mix(vec3(0.255, 0.325, 0.37), vec3(0.33, 0.405, 0.45), vUv.y) * (1.0 - 0.10 * vUv.x);
    c *= 1.0 + 0.16 * (0.5 - cell.x) + 0.10 * (cell.y - 0.5);
    c = mix(c, around(vWorld, reflect(v, n), 0.35), 0.16);
    c *= 1.0 - 0.22 * bevel;
    // The socket under the lamp.
    float r = length(cell - 0.5);
    c *= 1.0 - 0.42 * exp(-pow(r / 0.20, 4.0));
    vec3 light = lampLight(at, 7.0);
    c += light * (0.42 + 0.1 * (1.0 - bevel));
    c = mix(c, vec3(0.13, 0.17, 0.20) + light * 0.16, joint * 0.85);
    gl_FragColor = seen(c, vWorld, eye);`, { declare: glowing, uniforms });
  const front = add(board, new THREE.PlaneGeometry(WIDTH, HEIGHT), tiles, false);
  front.position.z = 0.022;

  // The bulbs: small glass domes, one mesh for all of them.
  const bulbs = new THREE.InstancedMesh(
    turned([[0.0195, 0], [0.0205, 0.009, 0.004], [0.0265, 0.014, 0.005], [0.027, 0.026, 0.01], [0.016, 0.043, 0.012], [0, 0.046]], 18).rotateX(Math.PI / 2),
    materials.make(`
      float l = lampLevel(vCell);
      vec3 c = mix(vec3(0.60, 0.68, 0.73) * matt(n, vWorld), around(vWorld, reflect(v, n), 0.04), 0.20 + 0.7 * rim);
      c *= 0.8 + 0.2 * facing;
      c += lampColour(l) * l * (1.5 + 1.2 * facing);
      gl_FragColor = seen(c, vWorld, eye);`, { declare: `${glowing}\nvarying vec2 vCell;`, uniforms }),
    count,
  );
  bulbs.material.vertexShader = bulbs.material.vertexShader
    .replace('void main() {', 'attribute vec2 cell;\n  varying vec2 vCell;\n  void main() {\n    vCell = cell;')
    .replace('modelMatrix * vec4(position, 1.0)', 'modelMatrix * instanceMatrix * vec4(position, 1.0)');
  const cells = new Float32Array(count * 2);
  const at = new THREE.Matrix4();
  for (let i = 0; i < count; i++) {
    const x = i % COLUMNS;
    const y = Math.floor(i / COLUMNS);
    cells.set([x, y], i * 2);
    bulbs.setMatrixAt(i, at.makeTranslation((x + 0.5) * CELL - WIDTH / 2, (y + 0.5) * CELL - HEIGHT / 2, 0.022));
  }
  bulbs.geometry.setAttribute('cell', new THREE.InstancedBufferAttribute(cells, 2));
  bulbs.frustumCulled = false;
  board.add(bulbs);

  // The halos, on one clear sheet in front of the board that reaches past its edges.
  const spill = 0.42;
  const halo = add(board, new THREE.PlaneGeometry(WIDTH + spill * 2, HEIGHT + spill * 2), materials.make(`
    vec2 at = (vLocal.xy + vec2(${(WIDTH / 2).toFixed(4)}, ${(HEIGHT / 2).toFixed(4)})) / ${CELL.toFixed(4)};
    vec3 light = lampLight(at, 1.2) * 0.045 + lampLight(at, 14.0) * 0.75;
    if (mirror > 0.5) light *= exp(-vWorld.y * 1.15);
    gl_FragColor = vec4(light, 0.0);`, { ...materials.clear, declare: glowing, uniforms }), false);
  halo.position.z = 0.075;
  halo.renderOrder = 3;

  // Frame, back, stand.
  const steel = materials.metal({ tint: 0x9fabb3, rough: 0.06 });
  const chrome = materials.metal();
  const dark = materials.coat({ color: 0x23292e, gloss: 0.6 });
  const outer = new THREE.Shape();
  const w = WIDTH / 2 + 0.032;
  const h = HEIGHT / 2 + 0.032;
  outer.moveTo(-w, -h).lineTo(w, -h).lineTo(w, h).lineTo(-w, h).lineTo(-w, -h);
  const hole = new THREE.Path();
  hole.moveTo(-WIDTH / 2, -HEIGHT / 2).lineTo(-WIDTH / 2, HEIGHT / 2).lineTo(WIDTH / 2, HEIGHT / 2).lineTo(WIDTH / 2, -HEIGHT / 2).lineTo(-WIDTH / 2, -HEIGHT / 2);
  outer.holes.push(hole);
  const frame = new THREE.ExtrudeGeometry(outer, { depth: 0.055, bevelThickness: 0.006, bevelSize: 0.006, bevelSegments: 3 });
  add(board, frame, steel).position.z = -0.022;
  add(board, new THREE.BoxGeometry(WIDTH, HEIGHT, 0.03), materials.coat({ color: 0x9caab3 })).position.z = 0;
  const foot = MIDDLE;
  for (const side of [-1, 1]) {
    const x = side * (WIDTH / 2 - 0.05);
    const post = add(group, new THREE.CylinderGeometry(0.0135, 0.0135, foot + HEIGHT / 2 - 0.14, 18), chrome);
    post.position.set(x, (foot + HEIGHT / 2 - 0.14) / 2 + 0.03, -0.055);
    const rest = add(group, turned([[0, -0.31], [0.017, -0.31, 0.012], [0.017, 0.31, 0.012], [0, 0.31]], 18).rotateX(Math.PI / 2), chrome);
    rest.position.set(x, 0.03, -0.055);
    for (const end of [-1, 1]) {
      const pad = add(group, turned([[0, 0], [0.034, 0, 0.006], [0.028, 0.022, 0.008], [0, 0.024]], 24), dark);
      pad.position.set(x, 0, -0.055 + end * 0.27);
    }
    const knuckle = add(group, turned([[0, 0], [0.024, 0, 0.005], [0.024, 0.06, 0.005], [0, 0.06]], 20), chrome);
    knuckle.position.set(x, 0.045, -0.055);
    for (const y of [-0.42, 0.4]) {
      const clamp = add(group, turned([[0, 0], [0.026, 0, 0.004], [0.026, 0.05, 0.004], [0, 0.05]], 20), dark);
      clamp.position.set(x, MIDDLE + y, -0.055);
    }
  }
  const brace = add(group, new THREE.CylinderGeometry(0.011, 0.011, WIDTH - 0.1, 12).rotateZ(Math.PI / 2), chrome);
  brace.position.set(0, 0.42, -0.055);

  // The cable leaves a small box under the board, droops to the floor, coils once and trails off behind.
  const box = add(group, new THREE.BoxGeometry(0.2, 0.09, 0.06), dark);
  box.position.set(WIDTH / 2 - 0.36, MIDDLE - HEIGHT / 2 - 0.075, -0.02);
  const r = 0.0085;
  const cx = WIDTH / 2 - 0.36;
  add(group, bar(line(
    [cx, 0.74, 0], [cx + 0.01, 0.6, 0.02], [cx - 0.05, 0.3, 0.1], [cx - 0.02, 0.07, 0.18], [cx + 0.12, r, 0.3],
    [cx + 0.42, r, 0.36], [cx + 0.66, r, 0.16], [cx + 0.52, r, -0.1], [cx + 0.2, r * 1.6, -0.12], [cx - 0.02, r * 2.6, 0.12],
    [cx - 0.2, r, 0.42], [cx - 0.62, r, 0.5], [cx - 1.2, r, 0.3], [cx - 1.7, r, 0.42], [cx - 2.5, r, 0.2], [cx - 3.6, r, 0.3], [cx - 5.2, r, -0.3], [cx - 6.8, r, 0], [cx - 8.6, r, -0.5],
  ), () => r, 280, 8), dark);

  const target = proxy(board, new THREE.BoxGeometry(WIDTH + 0.12, HEIGHT + 0.12, 0.12));
  proxy(group, new THREE.BoxGeometry(WIDTH, 0.75, 0.2)).position.set(0, 0.375, 0);

  /* ---------- behaviour ---------- */

  const tilt = new Spring(0, 1.5, 0.28);
  const local = new THREE.Vector3();
  const plane = new THREE.Plane();
  let hovered = -1;
  let paint = 0;
  let previous = null;
  let lit = false;
  let changed = false;

  function check() {
    const now = lit && want.some((v, i) => v !== year[i]);
    if (now !== changed) onChange?.(changed = now);
  }

  // Sets every lamp, travelling across the board from the left.
  function sweep(pattern, pace = 0.045) {
    lit = true;
    for (let i = 0; i < count; i++) {
      want[i] = pattern(i);
      delay[i] = (i % COLUMNS) * pace + Math.random() * 0.12;
    }
    check();
  }

  const cellAt = (point) => {
    board.worldToLocal(local.copy(point));
    const x = Math.floor((local.x + WIDTH / 2) / CELL);
    const y = Math.floor((local.y + HEIGHT / 2) / CELL);
    return x < 0 || y < 0 || x >= COLUMNS || y >= ROWS ? null : { x, y, i: y * COLUMNS + x };
  };
  const set = (cell) => {
    want[cell.i] = paint;
    delay[cell.i] = 0;
  };
  // Where a ray meets the front of the board, so a stroke can run past the edge and come back.
  const onBoard = (ray) => {
    plane.setFromNormalAndCoplanarPoint(local.set(0, 0, 1).transformDirection(board.matrixWorld), new THREE.Vector3(0, 0, 0.03).applyMatrix4(board.matrixWorld));
    return ray.intersectPlane(plane, new THREE.Vector3());
  };

  return {
    group,
    bounds: new THREE.Box3(new THREE.Vector3(-WIDTH / 2, 0, -0.1), new THREE.Vector3(WIDTH / 2, MIDDLE + HEIGHT / 2, 0.1)),
    anchor: new THREE.Vector3(0, MIDDLE - HEIGHT / 2 - 0.13, 0),
    cursor: () => 'pointer',
    enter: () => sweep((i) => year[i], 0.075),
    // Without the entrance: the lamps are simply on.
    settle() {
      lit = true;
      want.set(year);
      level.set(year);
      lamps.needsUpdate = true;
    },
    reset: () => sweep((i) => year[i]),
    act() {
      sweep((i) => 1 - want[i]);
      tilt.velocity += 0.35;
    },
    hover(hit) {
      hovered = hit ? (cellAt(hit.point)?.i ?? -1) : -1;
      tilt.target = hit ? 0.022 : 0;
    },
    grab(hit) {
      previous = hit.proxy === target ? cellAt(onBoard(hit.ray) ?? hit.point) : null;
      paint = previous ? 1 - want[previous.i] : 1;
      if (previous) set(previous);
      lit = true;
      check();
    },
    drag({ ray }) {
      const point = onBoard(ray);
      const cell = point && cellAt(point);
      if (cell && previous) {
        const steps = Math.max(Math.abs(cell.x - previous.x), Math.abs(cell.y - previous.y), 1);
        for (let k = 1; k <= steps; k++) {
          const x = Math.round(previous.x + ((cell.x - previous.x) * k) / steps);
          const y = Math.round(previous.y + ((cell.y - previous.y) * k) / steps);
          set({ i: y * COLUMNS + x });
        }
        check();
      }
      previous = cell;
    },
    release() {
      previous = null;
    },
    tap(hit) {
      const cell = hit.proxy === target && cellAt(hit.point);
      if (cell) {
        paint = 1 - want[cell.i];
        set(cell);
        lit = true;
        check();
      } else tilt.velocity += 0.4;
    },
    update(dt) {
      let moving = false;
      for (let i = 0; i < count; i++) {
        if (delay[i] > 0) {
          delay[i] -= dt;
          moving = true;
          continue;
        }
        const to = Math.max(want[i], i === hovered ? 0.16 : 0);
        const gap = to - level[i];
        if (Math.abs(gap) < 0.003) {
          level[i] = to;
          continue;
        }
        level[i] += gap * (1 - Math.exp(-dt * (gap > 0 ? 9 : 5)));
        moving = true;
      }
      if (moving) lamps.needsUpdate = true;
      const swaying = tilt.step(dt);
      board.rotation.x = -tilt.value;
      return moving || swaying;
    },
    dispose: () => lamps.dispose(),
  };
}
