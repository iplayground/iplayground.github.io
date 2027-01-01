// The mirror in the studio: one rounded pane, flat and clear, with a broad edge that bends away. It appears in place a while after the
// camera has come out there. The first touch sends rings over it, and behind them the pane opens onto the open sky for good.
import * as THREE from '../../vendor/three.module.min.js';
import { clamp } from '../springs.js';

const HALF = { x: 1.04, y: 1.32 };
const EGG = 0.09; // how much wider it is above the middle than below
const LIFE = 4.5; // seconds until the rings have died away
const OPENING = [0.8, 1.9]; // seconds after the touch
const WAIT = 3; // seconds in the studio before it appears
const RISE = 2; // seconds
const DOOR = -1.8; // where the pod's door begins to show the studio, counted as in `approach`

const outline = (a) => {
  const y = -Math.cos(a);
  return new THREE.Vector2(HALF.x * Math.sin(a) * (1 + EGG * y), HALF.y * y);
};
const smooth = (t) => t * t * (3 - 2 * t);

export function createMirror({ materials, shared, add, proxy, onChange }) {
  const group = new THREE.Group();
  const pane = new THREE.Group();
  pane.position.y = HALF.y + 0.015;
  group.add(pane);

  const ring = { value: new THREE.Vector4(0, 0, 0, 0) }; // x, y, age, strength
  const touched = { value: new THREE.Vector3() }; // x, y, and how far the pane has opened from there
  const passing = { value: new THREE.Vector2() }; // how far it has opened from the middle, and how much it has come to rest
  const steps = 96;
  const shape = new THREE.Shape(Array.from({ length: steps }, (_, i) => outline((i / steps) * Math.PI * 2)));
  const glass = new THREE.ShapeGeometry(shape);
  const shown = { value: 0 };
  const ajar = { value: 0 }; // on the way back to the pod the sky behind it fades before the door takes over
  const silver = materials.make(`
    vec2 q = vLocal.xy;
    vec2 unit = vec2(q.x / (${HALF.x.toFixed(3)} * (1.0 + ${EGG.toFixed(3)} * q.y / ${HALF.y.toFixed(3)})), q.y / ${HALF.y.toFixed(3)});
    float out1 = length(unit);
    float still = passing.y;
    float stir = ring.w * (1.0 - still);
    vec2 bend = ripple(q) * stir;
    float cover = shown * (1.0 - smoothstep(1.0 - max(0.006, 1.5 * fwidth(out1)), 1.0, out1));

    // The pane is flat; its relief is all in the light. It is a clear mirror, a little convex so that it gathers the room,
    // with a broad edge that bends away and takes the picture round with it. Rings bend it like the skin of liquid metal:
    // nothing is painted on, they only show in what they mirror.
    vec2 outward = normalize(unit / vec2(${HALF.x.toFixed(3)}, ${HALF.y.toFixed(3)}) + 1e-5);
    float edge = clamp((out1 - 0.70) / 0.30, 0.0, 1.0);
    float roll = 0.48 * edge * edge * edge;
    vec2 lean = q * 0.11 + outward * roll;
    // Only as much blur as the bend needs to stay calm, and a breath more at the edge.
    float soft = 0.02 * edge * edge + 0.10 * (1.0 - shown);
    vec3 c = vec3(0.0);
    if (stir > 0.0) {
      // Thin lines of light run along the rings, so each pixel looks in several places.
      vec2 dx = dFdx(q);
      vec2 dy = dFdy(q);
      for (int i = 0; i < 4; i++) {
        vec2 o = vec2(i < 2 ? -0.25 : 0.25, i == 0 || i == 3 ? -0.25 : 0.25);
        vec2 at = o.x * dx + o.y * dy;
        vec3 back = reflect(v, normalize(n + vec3(lean + ripple(q + at) * stir, 0.0)));
        c += around(vWorld, back, soft + 0.004) * 0.25;
      }
    } else {
      vec3 back = reflect(v, normalize(n + vec3(lean, 0.0)));
      c = around(vWorld, back, min(0.3, length(fwidth(back)) * 0.5) + soft);
    }
    c = c * vec3(0.74, 0.81, 0.89) + vec3(0.02, 0.025, 0.03);
    // The dark end of the studio would make a hole of it, so there it is silvered more lightly.
    if (sky < 0.5) c = c * 0.62 + vec3(0.29, 0.335, 0.38);
    // The edge is milky, as thick glass is, and ends in a fine bright line.
    c = mix(c, vec3(0.80, 0.87, 0.93), 0.30 * edge * edge);
    c *= 1.0 + 0.22 * edge * edge * dot(outward, vec2(0.6, 0.8));
    c += 0.16 * smoothstep(0.975, 0.992, out1);

    // Behind the rings it opens.
    float front = 0.16;
    float a = touched.z * 3.1 - length(q - touched.xy);
    float b = passing.x * 1.95 - length(q);
    float through = max(smoothstep(0.0, front, a) * step(0.001, touched.z), smoothstep(0.0, front, b) * step(0.001, passing.x)) * ajar;
    through *= 1.0 - 0.75 * smoothstep(0.84, 0.99, out1); // the edge can still be seen
    through *= 1.0 - 0.92 * smoothstep(0.03, 0.20, length(bend)); // and so can the flanks of the rings
    vec4 image = seen(c, vWorld, eye);
    if (through > 0.0) {
      vec2 at = vSeen.xy / vSeen.w * 0.5 + 0.5;
      vec4 far = texture2D(beyond, at + bend * vec2(0.07, 0.11) - outward * roll * 0.10);
      image = mix(image, far, through);
    }
    // The studio's floor shows only the foot of things, as in seen().
    if (mirror > 0.5 && sky < 0.5) cover *= exp(-vWorld.y * 1.15);
    gl_FragColor = vec4(image.rgb * cover, cover);`,
  {
    ...materials.clear,
    declare: `
      uniform sampler2D beyond;
      uniform vec4 ring;
      uniform vec3 touched;
      uniform vec2 passing;
      uniform float shown;
      uniform float ajar;
      // How steep the surface is around the touch. The waves run outwards behind a soft front, the short ones first, and
      // die down with distance and time. Their crests are narrower than their troughs, as on any liquid.
      vec2 ripple(vec2 q) {
        vec2 o = q - ring.xy;
        float r = length(o);
        float wobble = 0.010 * sin(o.x * 5.0 + 1.3) * sin(o.y * 4.0 + ring.z * 1.5);
        float behind = ring.z * 1.5 - r + wobble * smoothstep(0.1, 0.6, r);
        if (behind <= 0.0) return vec2(0.0);
        float phase = (behind + 0.10 * (1.0 - exp(-behind * 2.5))) * 6.2832 / 0.30;
        float high = smoothstep(0.0, 0.34, behind) * smoothstep(0.0, 0.11, r) * exp(-ring.z * 0.7 - behind * 0.35) / sqrt(1.0 + r * 1.4);
        return o / max(r, 0.001) * high * 0.75 * sin(phase + 0.5 * sin(phase));
      }`,
    uniforms: { beyond: shared.beyond, ring, touched, passing, shown, ajar },
  });
  const face = add(pane, glass, silver, false);
  face.renderOrder = 4; // over the light around the panel's lamps
  face.onBeforeRender = () => {
    // In the floor's reflection alpha says how much is covered; on the screen it is the focus, and stays as it is.
    const reflected = shared.mirror.value > 0.5;
    silver.blendSrcAlpha = reflected ? THREE.OneFactor : THREE.ZeroFactor;
    silver.blendDstAlpha = reflected ? THREE.OneMinusSrcAlphaFactor : THREE.OneFactor;
  };
  proxy(pane, glass);

  /* ---------- behaviour ---------- */

  let t = -2; // where the camera is, see `approach`
  let waited = 0;
  let risen = 0;
  let up = 0; // how much of it can be seen
  let met = false; // it has been there once, so it need not keep anybody waiting again
  let free = false; // the visitor may go through without touching it
  let opening = -1; // seconds since the touch, or -1
  let asked = false; // touched by keyboard before it was there
  let told = false;
  const local = new THREE.Vector3();
  const spot = (hit) => pane.worldToLocal(local.copy(hit.point));
  const there = () => up > 0.98;

  function open(x, y) {
    if (!there()) return;
    // The rings come once. Later touches only lead on.
    if (opening < 0) {
      ring.value.set(x, y, 0, 1);
      touched.value.set(x, y, 0);
      opening = 0;
    }
    onChange?.('open');
  }

  let pressed = null;
  return {
    group,
    bounds: new THREE.Box3(new THREE.Vector3(-HALF.x * 1.05, 0, -0.02), new THREE.Vector3(HALF.x * 1.05, HALF.y * 2 + 0.03, 0.02)),
    middle: new THREE.Vector3(),
    half: HALF,
    cursor: () => (there() ? 'pointer' : ''),
    act() {
      if (there()) open(0, 0);
      else asked = true;
    },
    tap(hit) {
      const { x, y } = spot(hit);
      open(x, y);
    },
    hover() {},
    grab(hit) {
      const { x, y } = spot(hit);
      pressed = { x, y, far: 0 };
    },
    drag({ delta }) {
      pressed.far = Math.max(pressed.far, Math.hypot(delta.x, delta.y));
    },
    // A shaky click is still a click.
    release() {
      if (pressed?.far < 0.12) open(pressed.x, pressed.y);
      pressed = null;
    },
    place() {
      group.updateWorldMatrix(true, true);
      pane.getWorldPosition(this.middle);
    },
    setFree(value) {
      free = value;
    },
    // `to` is where the camera is: coming out in the studio at -1, at rest in front of the pane at 0, and right before it
    // at 1, from where the open sky takes over.
    approach(to) {
      const back = t >= 1 && to < 1;
      t = to;
      if (t < -1) {
        waited = 0;
        asked = false;
      }
      if (t < DOOR) risen = 0;
      if (t > 0.02 || back) risen = 1;
      const way = clamp((t - 0.06) / 0.66, 0, 1);
      passing.value.set(smooth(way), smooth(clamp((t - 0.74) / 0.2, 0, 1)));
      this.settle();
    },
    settle() {
      // For somebody on the way through it is there in time. Wherever they stop in the studio, it comes by itself;
      // once back in the pod's door it fades again.
      const sure = free ? clamp((t + 0.6) / 0.5, 0, 1) : 0;
      up = smooth(Math.max(risen, sure) * clamp((t - DOOR) / (-1 - DOOR), 0, 1));
      shown.value = up;
      ajar.value = smooth(clamp((t + 1) / 0.35, 0, 1));
    },
    isUp: () => up > 0,
    isOpen: () => up > 0 && (touched.value.z > 0 || passing.value.x > 0),
    update(dt) {
      if (!dt || t < -1 || t >= 1) return false; // no time passes while everything is made ready
      let moving = false;
      if (risen < 1) {
        waited += dt;
        if (met || risen > 0 || waited > WAIT) risen = Math.min(1, risen + dt / RISE);
        this.settle();
        moving = true;
      }
      if (there()) {
        met = true;
        if (!told) {
          told = true;
          onChange?.('there');
        }
        if (asked) {
          asked = false;
          open(0, 0);
        }
      }
      if (ring.value.w > 0) {
        ring.value.z += dt;
        ring.value.w = 1 - smooth(clamp(ring.value.z / LIFE, 0, 1));
        if (ring.value.z > LIFE) ring.value.w = 0;
        moving = true;
      }
      if (opening >= 0 && touched.value.z < 1) {
        opening += dt;
        touched.value.z = clamp((opening - OPENING[0]) / (OPENING[1] - OPENING[0]), 0, 1);
        moving = true;
      }
      return moving;
    },
  };
}
