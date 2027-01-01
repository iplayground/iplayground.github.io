// The pearl pod: a large shell with a round door that lets light out, and four steps floating up to it.
import * as THREE from '../../vendor/three.module.min.js';
import { blob, ellipsoidDistance, turned } from '../shapes.js';
import { Spring, clamp, soften } from '../springs.js';

const BODY = { centre: new THREE.Vector3(0, 1.72, 0), radii: new THREE.Vector3(2.25, 1.34, 1.42) };
const DOOR = 0.56; // radius of the opening
const OPEN = 1.75; // radians

export function createPod({ materials, shared, add, proxy, lite }) {
  const group = new THREE.Group();
  const chrome = materials.metal();
  const smoke = materials.metal({ tint: 0x76828a, rough: 0.1 });

  // The door looks out towards the front and a little down, near one end of the shell.
  const axis = new THREE.Vector3(-0.5, -0.06, 0.86).normalize();
  let reach = 0;
  while (ellipsoidDistance(axis.clone().multiplyScalar(reach), BODY.radii) < 0) reach += 0.005;
  const DISH = 1.5;
  const dish = axis.clone().multiplyScalar(reach + DISH - 0.3);
  const dent = new THREE.Vector3();
  const shell = blob((p) => {
    // A fuller belly than an ellipsoid, drawn out to one side.
    const d = ellipsoidDistance(dent.set(p.x - 0.12 * p.y * p.y, p.y, p.z), BODY.radii);
    const cut = DISH - dent.copy(p).distanceTo(dish);
    const k = 0.16;
    const h = Math.max(k - Math.abs(d - cut), 0) / k;
    return Math.max(d, cut) + h * h * k * 0.25;
  }, lite ? 120 : 200, lite ? 90 : 150);
  const middle = new THREE.Vector3();
  const pearl = materials.pearl({ cut: { middle, axis, radius: DOOR } });
  add(group, shell, pearl).position.copy(BODY.centre);

  // Everything around the door is built facing +z, then turned to face along the axis.
  const port = new THREE.Group();
  port.position.copy(BODY.centre).addScaledVector(axis, reach - 0.3);
  port.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), axis);
  group.add(port);
  const facing = (profile, segments = 96) => turned(profile, segments).rotateX(Math.PI / 2);
  add(port, facing([[DOOR - 0.03, -0.12], [DOOR - 0.03, 0.05, 0.012], [DOOR + 0.015, 0.075, 0.015], [DOOR + 0.075, 0.05, 0.015], [DOOR + 0.095, -0.02]]), chrome, false);

  // Inside: a ribbed white chamber.
  const light = { value: 0 };
  const room = Math.hypot(0.8, DOOR);
  const chamber = add(port, new THREE.SphereGeometry(room, 64, 40).translate(0, 0, -0.8), materials.make(`
    vec3 into = vLocal - vec3(0.0, 0.0, -0.8);
    float deep = clamp(0.5 - into.z / ${(room * 2).toFixed(3)}, 0.0, 1.0);
    float ribs = 0.5 + 0.5 * cos(acos(clamp(-into.z / ${room.toFixed(3)}, -1.0, 1.0)) * 24.0);
    vec3 dim = mix(vec3(0.06, 0.075, 0.09), vec3(0.20, 0.24, 0.27), ribs * 0.6 + 0.25 * deep);
    vec3 lit = mix(vec3(0.80, 0.75, 0.67), vec3(1.95, 1.80, 1.56), deep * deep) * (0.72 + 0.28 * ribs);
    vec4 c = seen(mix(dim, lit, light), vWorld, eye);
    // From the far end on, the room opens onto the studio.
    if (mirror < 0.5 && opening.z > 0.0) {
      float edge = 1.0 - opening.z * 1.32;
      float through = smoothstep(edge, edge + 0.30, deep);
      c.rgb += vec3(0.75, 0.80, 0.86) * through * (1.0 - through) * 1.6;
      c = mix(c, texture2D(beyond, gl_FragCoord.xy * opening.xy), through);
    }
    gl_FragColor = c;`,
  {
    side: THREE.BackSide,
    declare: 'uniform float light; uniform sampler2D beyond; uniform vec3 opening;',
    uniforms: { light, beyond: shared.beyond, opening: shared.opening },
  }), false);
  chamber.renderOrder = -0.5;

  // The door: a deep glass lens in a chrome rim, hinged at the top so that it lifts clear of the light.
  const hinge = new THREE.Group();
  hinge.position.set(0, DOOR + 0.05, 0.055);
  port.add(hinge);
  const door = new THREE.Group();
  door.position.y = -DOOR - 0.05;
  hinge.add(door);
  add(door, facing([[DOOR - 0.075, -0.02], [DOOR - 0.03, -0.024, 0.008], [DOOR - 0.012, 0.022, 0.014], [DOOR - 0.06, 0.045, 0.012], [DOOR - 0.085, 0.02]]), chrome);
  const dome = [];
  for (let i = 0; i <= 24; i++) {
    const a = (i / 24) * 0.92;
    dome.push([Math.sin(a) * 0.61, Math.cos(a) * 0.61 - 0.355]);
  }
  const lens = materials.make(`
    vec3 lens = around(vWorld, reflect(v, gl_FrontFacing ? n : -n), 0.015);
    vec3 through = around(vWorld, refract(v, gl_FrontFacing ? n : -n, 0.72), 0.3) * vec3(0.36, 0.44, 0.52);
    vec3 c = mix(through * 0.6, lens, 0.24 + 0.7 * rim);
    c += light * vec3(0.55, 0.52, 0.47) * (1.0 - 0.6 * facing);
    gl_FragColor = seen(c, vWorld, eye);`, { side: THREE.DoubleSide, declare: 'uniform float light;', uniforms: { light } });
  add(door, facing(dome.reverse(), 72), lens);
  for (const x of [-0.13, 0.13]) add(hinge, turned([[0, x - 0.05], [0.032, x - 0.05, 0.006], [0.032, x + 0.05, 0.006], [0, x + 0.05]], 24).rotateZ(Math.PI / 2), smoke, false);
  add(hinge, new THREE.CylinderGeometry(0.014, 0.014, 0.42, 16).rotateZ(Math.PI / 2), chrome, false);
  const handle = add(door, new THREE.TorusGeometry(0.06, 0.011, 10, 32, Math.PI).rotateX(Math.PI / 2), chrome, false);
  handle.position.set(0, -DOOR + 0.04, 0.03);

  // The foot: a chrome dish, a short neck and a seam where it meets the shell.
  add(group, turned([[0, 0], [0.98, 0, 0.012], [0.98, 0.04, 0.02], [0.66, 0.075, 0.12], [0.46, 0.2, 0.12], [0.44, 0.4, 0.05], [0.62, 0.56]], 96), materials.metal({ rough: 0.14 }));
  add(group, turned([[0.5, 0.405], [0.66, 0.42, 0.012], [0.68, 0.47, 0.012], [0.6, 0.52]], 96), smoke, false);

  // Four steps in a curve from the floor up to the door.
  const toFloor = port.position.clone();
  const out = new THREE.Vector3(axis.x, 0, axis.z).normalize();
  const aside = new THREE.Vector3(-out.z, 0, out.x);
  const plate = turned([[0, -0.012], [0.2, -0.012], [0.36, -0.02, 0.02], [0.405, 0.006, 0.02], [0.375, 0.034, 0.012], [0.19, 0.026, 0.006], [0, 0.026]], 72);
  const eye = turned([[0, 0.0275], [0.165, 0.0275, 0.004], [0.18, 0.0265]], 48);
  const white = materials.pearl();
  const steps = [0, 1, 2, 3].map((i) => {
    const t = i / 3;
    const step = new THREE.Group();
    const away = 2.35 - 1.72 * t;
    step.position.copy(toFloor).addScaledVector(out, away).addScaledVector(aside, -0.55 * (1 - t) ** 1.6);
    step.position.y = 0.17 + t * 0.62;
    step.scale.setScalar(1 - 0.1 * t);
    group.add(step);
    add(step, plate, white);
    add(step, eye, smoke, false);
    return { step, base: step.position.y, rise: new Spring(0, 1.9 - 0.1 * i, 0.4), wait: 0, up: 0, reached: 0 };
  });

  const target = proxy(group, new THREE.SphereGeometry(1, 24, 16));
  target.position.copy(BODY.centre);
  target.scale.copy(BODY.radii);
  steps.forEach(({ step }) => proxy(step, new THREE.CylinderGeometry(0.42, 0.42, 0.14, 16)));

  /* ---------- behaviour ---------- */

  const swing = new Spring(0, 2.1, 0.62);
  const rock = new Spring(0, 1.7, 0.24);
  let open = false;
  let hovering = false;
  let held = 0;
  let clock = 0;
  let float = 0;

  function aim() {
    swing.target = open ? OPEN : hovering ? 0.16 : 0;
  }
  function toggle() {
    open = !open;
    aim();
    // The steps answer one after another, from the door down.
    steps.forEach((s, i) => { s.wait = 0.25 + (3 - i) * 0.12; });
    rock.velocity += open ? 0.05 : -0.05;
  }

  // For the camera on its way in: the middle of the opening, the way it faces, and its radius.
  const entry = { middle: new THREE.Vector3(), out: new THREE.Vector3(), radius: DOOR };
  const spill = new THREE.Vector3();
  const spillTo = new THREE.Vector3();
  return {
    group,
    bounds: new THREE.Box3(new THREE.Vector3(-2.3, 0, -1.4), new THREE.Vector3(2.3, 3.06, 1.6)),
    cursor: () => 'pointer',
    isOpen: () => open,
    entry,
    // The first `count` steps, from the floor up, stand higher.
    climb(count) {
      steps.forEach((s, i) => { s.reached = i < count ? 0.12 : 0; });
    },
    // Wide open at once, for a camera that is already in the doorway.
    clearWay() {
      if (!open) toggle();
      swing.value = swing.target = OPEN;
      swing.velocity = 0;
    },
    act: toggle,
    tap: toggle,
    hover(hit) {
      hovering = Boolean(hit);
      aim();
    },
    // A drag works the door by hand.
    grab() {
      held = swing.target;
    },
    drag({ delta }) {
      // Any pull works it: away from where it is now.
      const pull = soften(Math.hypot(delta.x, delta.y) * 1.1, 2.4);
      swing.target = clamp(held + (open ? -pull : pull), 0, OPEN);
    },
    release() {
      const next = open ? swing.target > OPEN * 0.6 : swing.target > OPEN * 0.4;
      if (next !== open) toggle();
      aim();
    },
    place() {
      group.updateWorldMatrix(true, true);
      middle.set(0, 0, 0);
      port.getWorldPosition(spill);
      entry.middle.copy(spill);
      entry.out.copy(axis).transformDirection(group.matrixWorld);
      entry.radius = DOOR * group.scale.x;
      shared.door.value.copy(spill).addScaledVector(spillTo.copy(axis).transformDirection(group.matrixWorld), 0.25);
      shared.glow.value.set(spill.x, spill.z, 0, 0);
      spillTo.copy(out).transformDirection(group.matrixWorld);
      shared.glowTo.value.set(spillTo.x, spillTo.z).normalize();
    },
    update(dt, { calm }) {
      let moving = swing.step(dt);
      moving = rock.step(dt) || moving;
      swing.value = Math.max(0, swing.value);
      hinge.rotation.x = -swing.value;
      group.rotation.z = rock.value;
      const lit = clamp(swing.value / 1.1, 0, 1);
      light.value = lit * (2 - lit);
      shared.glow.value.z = light.value;

      if (!calm) clock += dt;
      const drift = calm ? 0 : 1;
      float += (drift - float) * (1 - Math.exp(-dt * 2.2));
      if (calm && float < 0.002) float = 0;
      steps.forEach((s, i) => {
        if (s.wait > 0) {
          s.wait -= dt;
          moving = true;
          if (s.wait <= 0) s.up = open ? 0.10 + i * 0.05 : 0;
        }
        s.rise.target = s.up + s.reached;
        moving = s.rise.step(dt) || moving;
        s.step.position.y = s.base + s.rise.value + Math.sin(clock * 1.05 - i * 0.8) * 0.032 * float;
        s.step.rotation.z = Math.sin(clock * 0.8 - i * 0.9) * 0.014 * float;
      });
      return moving || float > 0;
    },
  };
}
