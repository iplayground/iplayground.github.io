// Six chrome spheres. They roll, bump into each other and slow down on the floor.
import * as THREE from '../../vendor/three.module.min.js';
import { Spring, clamp } from '../springs.js';
import { SPHERES } from '../materials.js';

// Metres from the middle of the group, and radius.
// They lie ever further back, which is what shows how far the floor goes.
const START = [
  [-0.2, 0.15, 0.42],
  [1.55, -2.5, 0.3],
  [0.95, 0.1, 0.16],
  [2.5, -7.6, 0.34],
  [1.75, 0.55, 0.1],
  [-0.9, -14.5, 0.4],
];
const SLOWING = 0.42; // m/s lost per second to the floor
const TOP_SPEED = 4.2;
const ROLL_SPEED = 6.5;
const ALOFT = 16; // how many metres up they wait before they come down

const HOME = new THREE.Box3(new THREE.Vector3(-0.75, 0, -2.5), new THREE.Vector3(1.95, 0.9, 0.6));

export function createSpheres({ materials, shared, add, proxy }) {
  const group = new THREE.Group();
  const world = shared.balls.value;
  const balls = START.map(([x, z, r], i) => {
    const material = materials.make(`
      vec3 d = reflect(v, n);
      float near = 1e5;
      vec4 hit = vec4(0.0);
      for (int i = 0; i < ${SPHERES}; i++) {
        if (i == self) continue;
        vec3 o = vWorld - balls[i].xyz;
        float b = dot(o, d);
        float q = b * b - dot(o, o) + balls[i].w * balls[i].w;
        if (q > 0.0 && b < 0.0 && -b - sqrt(q) < near) {
          near = -b - sqrt(q);
          hit = balls[i];
        }
      }
      vec3 c;
      if (near < 1e4) {
        vec3 p = vWorld + d * near;
        vec3 n2 = normalize(p - hit.xyz);
        c = around(p, reflect(d, n2), 0.05) * 0.86;
      } else c = around(vWorld, d, curl * 0.5);
      c *= mix(vec3(0.88, 0.905, 0.925), vec3(1.0), rim);
      // A fine seam, so that you can see them roll.
      vec3 u = normalize(vLocal);
      float w = fwidth(u.y) * 0.8;
      float seam = 1.0 - smoothstep(0.007, 0.007 + w, abs(u.y));
      seam = max(seam, (1.0 - smoothstep(0.004, 0.004 + w, abs(abs(u.y) - 0.09))) * 0.6);
      c *= 1.0 - 0.72 * seam;
      gl_FragColor = seen(c, vWorld, eye);`,
    { declare: `uniform vec4 balls[${SPHERES}]; uniform int self;`, uniforms: { balls: shared.balls, self: { value: i } } });
    const mesh = add(group, new THREE.SphereGeometry(r, 72, 48), material);
    mesh.quaternion.setFromEuler(new THREE.Euler(0.5 + i * 0.7, i * 1.3, 0.35 - i * 0.5));
    const touch = proxy(group, new THREE.SphereGeometry(Math.max(r * 1.08, 0.16), 16, 12));
    touch.userData.ball = i;
    return { mesh, touch, r, x, z, vx: 0, vz: 0, lift: new Spring(0, 0.9, 0.4), fall: new Spring(0, 1.9 + i * 0.24, 0.66) };
  });

  /* ---------- behaviour ---------- */

  // Positions are metres on the group's own floor, which may be scaled and turned.
  let area = { x: 0, z: 0, across: 2, deep: 1 };
  let nearest = 100;
  let played = null; // the floor they were last set out on
  let held = null;
  let goals = null; // where each sphere is rolling to by itself
  let row = null; // the spheres from left to right while they stand in line
  let patience = 0;
  const want = new THREE.Vector2();
  const local = new THREE.Vector3();
  const floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const spin = new THREE.Quaternion();
  const roll = new THREE.Vector3();
  const place = new THREE.Vector3();

  function kick(ball, x, z) {
    ball.vx += x;
    ball.vz += z;
  }
  const speed = (ball) => Math.hypot(ball.vx, ball.vz);

  function collide(a, b) {
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    // Two spheres of different size touch before their centres are a radius sum apart on the floor.
    const reach = 2 * Math.sqrt(a.r * b.r);
    const gap = Math.hypot(dx, dz);
    if (gap >= reach || gap < 1e-5) return;
    const nx = dx / gap;
    const nz = dz / gap;
    const ma = a === held ? 1e6 : a.r ** 3;
    const mb = b === held ? 1e6 : b.r ** 3;
    const over = reach - gap;
    a.x -= nx * over * (mb / (ma + mb));
    a.z -= nz * over * (mb / (ma + mb));
    b.x += nx * over * (ma / (ma + mb));
    b.z += nz * over * (ma / (ma + mb));
    const closing = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz;
    if (closing <= 0) return;
    const push = (1.72 * closing) / (1 / ma + 1 / mb);
    kick(a, (-push / ma) * nx, (-push / ma) * nz);
    kick(b, (push / mb) * nx, (push / mb) * nz);
  }

  function bounce(ball, nx, nz, over) {
    ball.x += nx * over;
    ball.z += nz * over;
    const into = ball.vx * nx + ball.vz * nz;
    if (into < 0) kick(ball, -1.5 * into * nx, -1.5 * into * nz);
  }

  function step(dt) {
    for (const ball of balls) {
      if (ball === held) {
        let x = (want.x - ball.x) * 11;
        let z = (want.y - ball.z) * 11;
        const fast = Math.hypot(x, z);
        if (fast > TOP_SPEED) { x *= TOP_SPEED / fast; z *= TOP_SPEED / fast; }
        const ease = 1 - Math.exp(-dt * 16);
        kick(ball, (x - ball.vx) * ease, (z - ball.vz) * ease);
      } else if (goals) {
        const goal = goals.get(ball);
        let x = (goal.x - ball.x) * 2.6;
        let z = (goal.z - ball.z) * 2.6;
        const fast = Math.hypot(x, z);
        if (fast > ROLL_SPEED) { x *= ROLL_SPEED / fast; z *= ROLL_SPEED / fast; }
        const ease = 1 - Math.exp(-dt * 5);
        kick(ball, (x - ball.vx) * ease, (z - ball.vz) * ease);
      } else {
        const now = speed(ball);
        if (now > 0) {
          const next = Math.max(0, now - (SLOWING + now * 0.32) * dt);
          ball.vx *= next / now;
          ball.vz *= next / now;
        }
      }
      ball.x += ball.vx * dt;
      ball.z += ball.vz * dt;
    }
    for (let i = 0; i < balls.length; i++) for (let j = i + 1; j < balls.length; j++) collide(balls[i], balls[j]);
    // On their own way they may leave the floor they play on.
    if (goals) return;
    for (const ball of balls) {
      // The edge of their floor is an ellipse.
      const ex = (ball.x - area.x) / (area.across - ball.r);
      const ez = (ball.z - area.z) / (area.deep - ball.r);
      const out = Math.hypot(ex, ez);
      if (out > 1) {
        const nx = -ex / (area.across - ball.r);
        const nz = -ez / (area.deep - ball.r);
        const n = Math.hypot(nx, nz);
        const back = (out - 1) * Math.min(area.across, area.deep);
        bounce(ball, nx / n, nz / n, back);
      }
      if (ball.z > nearest - ball.r) bounce(ball, 0, -1, ball.z - nearest + ball.r);
    }
  }

  const toLocal = (point) => group.worldToLocal(local.copy(point));

  return {
    group,
    bounds: HOME.clone(),
    // Rolls them into line at the given places, each to the nearest one from the left. They stay until `scatter`.
    gather(places) {
      const spots = places.map((point) => toLocal(point).clone());
      row ??= [...balls].sort((a, b) => a.x - b.x);
      goals = new Map(row.map((ball, i) => [ball, spots[i]]));
      patience = Infinity;
      this.bounds.makeEmpty();
      row.forEach(({ r }, i) => {
        this.bounds.expandByPoint(local.set(spots[i].x - r, 0, spots[i].z - r));
        this.bounds.expandByPoint(local.set(spots[i].x + r, r * 2, spots[i].z + r));
      });
    },
    scatter() {
      balls.forEach((ball) => { ball.lift.target = 0; });
      goals = new Map(balls.map((ball) => [ball, ball.home]));
      row = null;
      patience = 7;
      this.bounds.copy(HOME);
    },
    // Out of sight above, or down on the floor, where they land with a small bounce. `now` puts them there.
    hang(high, now) {
      balls.forEach(({ fall }) => {
        fall.target = high ? ALOFT / group.scale.x : 0;
        if (!now) return;
        fall.value = fall.target;
        fall.velocity = 0;
      });
    },
    raise(i) {
      balls.forEach((ball) => { ball.lift.target = row && ball === row[i] ? 0.3 : 0; });
    },
    cursor: (grabbing) => (grabbing ? 'grabbing' : 'grab'),
    // The biggest one rolls into the others.
    act() {
      const [big, ...others] = balls;
      const next = others.reduce((a, b) => (Math.hypot(a.x - big.x, a.z - big.z) < Math.hypot(b.x - big.x, b.z - big.z) ? a : b));
      const gap = Math.hypot(next.x - big.x, next.z - big.z) || 1;
      kick(big, ((next.x - big.x) / gap) * 2.6, ((next.z - big.z) / gap) * 2.6);
      others.forEach((ball, i) => kick(ball, Math.cos(i * 2.4) * 0.7, Math.sin(i * 2.4) * 0.7));
    },
    hover(hit) {
      const over = hit?.proxy?.userData.ball;
      balls.forEach((ball, i) => { ball.lift.target = i === over ? 0.05 : 0; });
    },
    grab(hit) {
      const i = hit.proxy.userData.ball;
      held = i === undefined ? null : balls[i];
      if (!held) return;
      floor.constant = -hit.point.y;
      const point = toLocal(hit.point);
      held.dx = held.x - point.x;
      held.dz = held.z - point.z;
      want.set(held.x, held.z);
    },
    drag({ ray }) {
      const point = held && ray.intersectPlane(floor, new THREE.Vector3());
      if (!point) return;
      toLocal(point);
      want.set(clamp(local.x + held.dx, area.x - 4, area.x + 4), clamp(local.z + held.dz, area.z - 4, area.z + 4));
    },
    release() {
      held = null;
    },
    // A tap sends it off away from the finger.
    tap(hit) {
      const ball = balls[hit.proxy.userData.ball];
      if (!ball) return;
      const point = toLocal(hit.point);
      const x = ball.x - point.x;
      const z = Math.min(-0.25 * ball.r, ball.z - point.z);
      const n = Math.hypot(x, z) || 1;
      kick(ball, (x / n) * 2.3, (z / n) * 2.3);
    },
    // `ground` is in studio metres; `front` is the last visible floor above the text.
    place({ ground, nearest: front }) {
      group.updateWorldMatrix(true, true);
      const centre = toLocal(place.set(ground.x, 0, ground.z));
      const scale = group.scale.x;
      area = { x: centre.x, z: centre.z, across: ground.across / scale, deep: ground.deep / scale };
      nearest = centre.z + (front - 0.25 - ground.z) / scale;
      if (played !== ground) {
        // Another layout: set them out afresh. What does not fit on this floor is moved onto it.
        played = ground;
        goals = null;
        balls.forEach((ball, i) => {
          [ball.x, ball.z] = START[i];
          ball.vx = ball.vz = 0;
        });
        for (let i = 0; i < 40; i++) step(0);
        balls.forEach((ball) => { ball.home = { x: ball.x, z: ball.z }; });
      } else if (!goals) for (let i = 0; i < 40; i++) step(0);
    },
    update(dt) {
      let moving = Boolean(held);
      if (goals) {
        patience -= dt;
        const there = balls.every((ball) => Math.hypot(goals.get(ball).x - ball.x, goals.get(ball).z - ball.z) < 0.02);
        // At home they are free again.
        if (!row && (there || patience < 0)) goals = null;
        else if (!there) moving = true;
      }
      const before = balls.map((ball) => [ball.x, ball.z]);
      const steps = Math.max(1, Math.ceil(dt * 240));
      if (held || moving || balls.some((ball) => speed(ball) > 0)) for (let i = 0; i < steps; i++) step(dt / steps);
      balls.forEach((ball, i) => {
        const dx = ball.x - before[i][0];
        const dz = ball.z - before[i][1];
        const far = Math.hypot(dx, dz);
        if (far > 1e-7) ball.mesh.quaternion.premultiply(spin.setFromAxisAngle(roll.set(dz / far, 0, -dx / far), far / ball.r));
        if (speed(ball) < 0.004 && ball !== held) ball.vx = ball.vz = 0;
        moving = ball.lift.step(dt) || speed(ball) > 0 || moving;
        moving = ball.fall.step(dt) || moving;
        if (ball.fall.value < 0) {
          ball.fall.value = 0;
          ball.fall.velocity *= -0.3;
        }
        ball.mesh.position.set(ball.x, ball.r + Math.max(0, ball.lift.value) + ball.fall.value, ball.z);
        ball.touch.position.copy(ball.mesh.position);
        ball.mesh.updateWorldMatrix(true, false);
        place.setFromMatrixPosition(ball.mesh.matrixWorld);
        world[i].set(place.x, place.y, place.z, ball.r * group.scale.x);
      });
      return moving;
    },
  };
}
