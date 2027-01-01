// The mirror under the sky: one rounded pane that melts into the air at its edge. It appears in place a while after the
// camera has come out there. The first touch sends rings over it, and behind them the pane opens onto the white studio for good.
import * as THREE from '../../vendor/three.module.min.js';
import { clamp } from '../springs.js';

const HALF = { x: 1.04, y: 1.32 };
const EGG = 0.09; // how much wider it is above the middle than below
const LIFE = 4.5; // seconds until the rings have died away
const OPENING = [0.35, 1.6]; // seconds after the touch
const WAIT = 3; // seconds under the sky before it appears
const RISE = 2; // seconds
const DOOR = -1.8; // where the pod's door begins to show the sky, counted as in `approach`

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
  const ajar = { value: 0 }; // on the way back to the pod the studio behind it fades before the door takes over
  const silver = materials.make(`
    vec2 q = vLocal.xy;
    vec2 unit = vec2(q.x / (${HALF.x.toFixed(3)} * (1.0 + ${EGG.toFixed(3)} * q.y / ${HALF.y.toFixed(3)})), q.y / ${HALF.y.toFixed(3)});
    float out1 = length(unit);
    float still = passing.y;
    // Sharp rings, six of them, each bending what it shows one way and then the other.
    vec2 bend = vec2(0.0);
    float crest = 0.0;
    float trough = 0.0;
    if (ring.w > 0.0) {
      vec2 o = q - ring.xy;
      float r = length(o);
      float behind = ring.z * 1.2 - r;
      float body = smoothstep(0.0, 0.06, behind) * (1.0 - smoothstep(0.75, 1.12, behind)) * ring.w * exp(-ring.z * 0.42);
      float phase = behind * 6.2832 / 0.185;
      float s = sin(phase);
      bend += o / max(r, 0.02) * sign(s) * pow(abs(s), 0.7) * body;
      crest += pow(max(0.0, cos(phase)), 22.0) * body;
      trough += pow(max(0.0, -cos(phase)), 14.0) * body;
    }
    bend *= 1.0 - still;
    crest *= 1.0 - still;
    trough *= 1.0 - still;
    // No edge: towards the outside it blurs and lets the air through.
    float cover = shown * (1.0 - smoothstep(0.94, 1.0, out1));
    float haze = 0.025 * smoothstep(0.85, 1.0, out1) + 0.10 * (1.0 - shown);

    // The mirror itself, a little convex, so that it gathers the sky.
    vec2 lean = q * 0.11 + bend * 0.8;
    vec3 c = around(vWorld, reflect(v, normalize(n + vec3(lean, 0.0))), haze);
    c = c * vec3(0.74, 0.81, 0.89) + vec3(0.02, 0.025, 0.03);

    // Behind the rings it opens.
    float front = 0.16;
    float a = touched.z * 3.1 - length(q - touched.xy);
    float b = passing.x * 1.95 - length(q);
    float through = max(smoothstep(0.0, front, a) * step(0.001, touched.z), smoothstep(0.0, front, b) * step(0.001, passing.x)) * ajar;
    vec4 image = seen(c, vWorld, eye);
    if (through > 0.0) {
      vec2 at = vSeen.xy / vSeen.w * 0.5 + 0.5;
      vec4 far = texture2D(beyond, at + bend * vec2(0.022, 0.034));
      image = mix(image, far, through);
    }
    image.rgb *= 1.0 - 0.6 * min(1.0, trough);
    image.rgb += vec3(0.62, 0.66, 0.70) * min(1.2, crest);
    gl_FragColor = vec4(image.rgb * cover, cover);`,
  {
    ...materials.clear,
    declare: 'uniform sampler2D beyond; uniform vec4 ring; uniform vec3 touched; uniform vec2 passing; uniform float shown; uniform float ajar;',
    uniforms: { beyond: shared.beyond, ring, touched, passing, shown, ajar },
  });
  add(pane, glass, silver, false).onBeforeRender = () => {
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
    // `to` is where the camera is: coming out under the sky at -1, at rest in front of the pane at 0, and right before it
    // at 1, from where the studio takes over.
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
      // For somebody on the way through it is there in time. Wherever they stop under the sky, it comes by itself;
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
