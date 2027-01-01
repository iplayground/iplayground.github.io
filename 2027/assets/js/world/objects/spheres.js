// Six chrome spheres. They roll, bump into each other and slow down on the floor. They can be picked up, thrown and
// dropped, and then fall and bounce as steel does.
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
const GRAVITY = 9.81;
const BOUNCE = 0.55; // share of the speed that is left after landing at 1 m/s. Harder landings lose more, as with real metal
const REST = 0.12; // m/s below which a landing is the last one
const GRIP = 0.2; // friction of polished metal on the floor: it slides until its spin matches its way
const CARRY_SPEED = 7; // how fast a hand moves them
const CLACK = 0.9; // share of the speed that is left between two of them: steel on steel loses little
const REACH = 3.6; // how many metres up it gets
const PICKED = 0.05; // how far one comes up as soon as it is taken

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
    return { mesh, touch, r, x, y: 0, z, vx: 0, vy: 0, vz: 0, wx: 0, wz: 0, lift: new Spring(0, 0.9, 0.4), rise: new Spring(0, 1.9 + i * 0.24, 1) };
  });

  /* ---------- behaviour ---------- */

  // Positions are metres on the group's own floor, which may be scaled and turned. `y` is the height of a sphere's
  // lowest point, and `wx` and `wz` are its spin in radians per second.
  let area = { x: 0, z: 0, across: 2, deep: 1 };
  let nearest = 100;
  let played = null; // the floor they were last set out on
  let held = null;
  let goals = null; // where each sphere is rolling to by itself
  let row = null; // the spheres from left to right while they stand in line
  let patience = 0;
  let aloft = false; // waiting above, or on their way up there
  const want = new THREE.Vector3();
  let yielding = 0; // how much the hand gives way, from 0 to 1, after running into something heavier
  const offset = new THREE.Vector3(); // from the finger to the sphere it holds
  const local = new THREE.Vector3();
  const upright = new THREE.Plane(); // where a sphere is moved while it is off the floor
  const floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const facing = new THREE.Vector3(0, 0, 1);
  const spin = new THREE.Quaternion();
  const roll = new THREE.Vector3();
  const place = new THREE.Vector3();

  function kick(ball, x, z) {
    ball.vx += x;
    ball.vz += z;
  }
  const speed = (ball) => Math.hypot(ball.vx, ball.vz);
  const grounded = (ball) => ball.y <= 0 && ball.vy === 0;
  // One that is pushed along by hand hovers a little, and still counts as being on the floor.
  const low = (ball) => grounded(ball) || (ball === held && ball.y <= PICKED * 1.2);
  const resting = (ball) => grounded(ball) && !ball.vx && !ball.vz && !ball.wx && !ball.wz;

  // The spin that goes with its way over the floor.
  function rolling(ball) {
    ball.wx = ball.vz / ball.r;
    ball.wz = -ball.vx / ball.r;
  }

  // Friction where it touches the floor trades speed for spin until it rolls. `most` is the speed it can take at once.
  function grip(ball, most) {
    const x = ball.vx + ball.wz * ball.r;
    const z = ball.vz - ball.wx * ball.r;
    const slip = Math.hypot(x, z);
    if (slip < 1e-6) return;
    const taken = Math.min(most, (slip * 2) / 7) / slip; // two sevenths: a solid sphere
    kick(ball, -x * taken, -z * taken);
    ball.wz -= (2.5 * x * taken) / ball.r;
    ball.wx += (2.5 * z * taken) / ball.r;
  }

  function fly(ball, dt) {
    const scale = group.scale.x;
    ball.vy -= (GRAVITY / scale) * dt;
    ball.y += ball.vy * dt;
    if (ball.y > 0 || ball.vy >= 0) return;
    const hard = -ball.vy * scale; // in true metres
    const back = hard < REST ? 0 : -ball.vy * BOUNCE * Math.min(1, hard ** -0.25);
    grip(ball, GRIP * (back - ball.vy));
    ball.y = 0;
    ball.vy = back;
  }

  function collide(a, b) {
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    // On the floor they only push each other along it. There, two spheres of different size touch before their centres
    // are a radius sum apart.
    const flat = low(a) && low(b);
    const dy = flat ? 0 : b.y + b.r - a.y - a.r;
    const reach = flat ? 2 * Math.sqrt(a.r * b.r) : a.r + b.r;
    const gap = Math.hypot(dx, dy, dz);
    if (gap >= reach || gap < 1e-5) return;
    const nx = dx / gap;
    const ny = dy / gap;
    const nz = dz / gap;
    // Solid steel: twice as wide is eight times as heavy, also in a hand.
    const ma = a.r ** 3;
    const mb = b.r ** 3;
    if (a === held || b === held) yielding = Math.max(yielding, (a === held ? mb : ma) / (ma + mb));
    const over = reach - gap;
    const pa = over * (mb / (ma + mb));
    const pb = over * (ma / (ma + mb));
    a.x -= nx * pa;
    a.y -= ny * pa;
    a.z -= nz * pa;
    b.x += nx * pb;
    b.y += ny * pb;
    b.z += nz * pb;
    // The floor does not give way, so the upper one has to.
    const [under, upper] = a.y < b.y ? [a, b] : [b, a];
    if (under.y < 0) {
      upper.y -= under.y;
      under.y = 0;
    }
    const closing = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny + (a.vz - b.vz) * nz;
    if (closing <= 0) return;
    const push = ((1 + CLACK) * closing) / (1 / ma + 1 / mb);
    kick(a, (-push / ma) * nx, (-push / ma) * nz);
    kick(b, (push / mb) * nx, (push / mb) * nz);
    a.vy -= (push / ma) * ny;
    b.vy += (push / mb) * ny;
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
        let x = (want.x - ball.x) * 14;
        let y = (want.y - ball.y) * 14;
        let z = (want.z - ball.z) * 14;
        const fast = Math.hypot(x, y, z) / CARRY_SPEED;
        if (fast > 1) { x /= fast; y /= fast; z /= fast; }
        const ease = 1 - Math.exp(-dt * 20 * (1 - yielding) ** 2);
        yielding *= Math.exp(-dt * 3);
        kick(ball, (x - ball.vx) * ease, (z - ball.vz) * ease);
        ball.vy += (y - ball.vy) * ease;
        ball.y += ball.vy * dt;
        if (ball.y <= 0) {
          ball.y = 0;
          ball.vy = Math.max(0, ball.vy);
          rolling(ball);
        } else {
          // The hand stops its spin.
          const left = Math.exp(-dt * 8);
          ball.wx *= left;
          ball.wz *= left;
        }
      } else if (aloft) {
        ball.vx = ball.vz = ball.vy = ball.wx = ball.wz = 0;
      } else if (!grounded(ball)) {
        fly(ball, dt);
      } else if (goals) {
        const goal = goals.get(ball);
        let x = (goal.x - ball.x) * 2.6;
        let z = (goal.z - ball.z) * 2.6;
        const fast = Math.hypot(x, z);
        if (fast > ROLL_SPEED) { x *= ROLL_SPEED / fast; z *= ROLL_SPEED / fast; }
        const ease = 1 - Math.exp(-dt * 5);
        kick(ball, (x - ball.vx) * ease, (z - ball.vz) * ease);
        rolling(ball);
      } else {
        grip(ball, (GRIP * GRAVITY * dt) / group.scale.x);
        const now = speed(ball);
        if (now > 0) {
          const left = Math.max(0, now - (SLOWING + now * 0.32) * dt) / now;
          ball.vx *= left;
          ball.vz *= left;
          ball.wx *= left;
          ball.wz *= left;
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
    // Out of sight above, or let go from there. `now` puts them there, or on the floor.
    hang(high, now) {
      if (!high && !aloft) return; // already down, or on their way
      aloft = high;
      if (high) held = null;
      const top = ALOFT / group.scale.x;
      balls.forEach((ball, i) => {
        ball.rise.value = ball.y;
        ball.rise.velocity = ball.vy = 0;
        ball.rise.target = top;
        if (now) ball.y = ball.rise.value = high ? top : 0;
        // They come into sight already falling, one after the other.
        else if (!high) ball.vy = (-(12 - i * 1.3) * ball.y) / ALOFT;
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
      balls.filter(grounded).forEach(rolling);
    },
    hover(hit) {
      const over = hit?.proxy?.userData.ball;
      balls.forEach((ball, i) => { ball.lift.target = i === over && grounded(ball) ? PICKED : 0; });
    },
    holds: true, // a finger that rests on one picks it up
    grab(hit) {
      const i = hit.proxy.userData.ball;
      held = i === undefined || aloft ? null : balls[i];
      if (!held) return;
      yielding = 0;
      // From here on its height is its own.
      held.y += Math.max(0, held.lift.value);
      held.lift.value = held.lift.target = held.lift.velocity = 0;
      want.set(held.x, Math.max(held.y, PICKED), held.z);
      offset.copy(want).sub(toLocal(hit.point));
      upright.setFromNormalAndCoplanarPoint(facing, hit.point);
      floor.constant = offset.y * group.scale.x; // where the finger is when the sphere touches the floor
    },
    // Up and sideways it follows the finger through the air. Once it is down on the floor, further down is nearer.
    drag({ ray }) {
      if (!held) return;
      let point = ray.intersectPlane(upright, place);
      if (!point || toLocal(point).y + offset.y < 0) point = ray.intersectPlane(floor, place);
      if (!point) return;
      toLocal(point).add(offset);
      want.set(
        clamp(local.x, area.x - area.across, area.x + area.across),
        clamp(local.y, 0, REACH / group.scale.x),
        clamp(local.z, area.z - area.deep, Math.max(held.z, nearest - held.r)),
      );
    },
    // It keeps the speed of the hand, within reason.
    release() {
      if (!held) return;
      const fast = speed(held) / TOP_SPEED;
      if (fast > 1) {
        held.vx /= fast;
        held.vz /= fast;
      }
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
      if (grounded(ball)) rolling(ball);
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
          ball.vx = ball.vy = ball.vz = ball.wx = ball.wz = 0;
          if (!aloft) ball.y = 0;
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
      const steps = Math.max(1, Math.ceil(dt * 240));
      if (held || moving || !balls.every(resting)) for (let i = 0; i < steps; i++) step(dt / steps);
      balls.forEach((ball) => {
        if (aloft) {
          moving = ball.rise.step(dt) || moving;
          ball.y = ball.rise.value;
        }
        const turning = Math.hypot(ball.wx, ball.wz);
        if (turning > 0) ball.mesh.quaternion.premultiply(spin.setFromAxisAngle(roll.set(ball.wx / turning, 0, ball.wz / turning), turning * dt));
        if (ball !== held && grounded(ball) && speed(ball) < 0.004 && turning * ball.r < 0.02) ball.vx = ball.vz = ball.wx = ball.wz = 0;
        moving = ball.lift.step(dt) || (!aloft && !resting(ball)) || moving;
        ball.mesh.position.set(ball.x, ball.r + Math.max(0, ball.lift.value) + ball.y, ball.z);
        ball.touch.position.copy(ball.mesh.position);
        ball.mesh.updateWorldMatrix(true, false);
        place.setFromMatrixPosition(ball.mesh.matrixWorld);
        world[ball.touch.userData.ball].set(place.x, place.y, place.z, ball.r * group.scale.x);
      });
      return moving;
    },
  };
}
