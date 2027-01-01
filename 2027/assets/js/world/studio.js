// The space itself: haze, floor, soft shadows, faint reflections, and the camera that frames it.
import * as THREE from '../vendor/three.module.min.js';
import { look as shading } from './materials.js';

// The floor area that can hold shadows, in metres. The opening view is from 0, 0 towards -z.
const REGION = { left: -11, back: -42, width: 38, depth: 40 };

// How far a shadow runs along the floor for each metre of height: to the right, and a little away from the camera.
const FALL = new THREE.Vector2(1.3, -0.36);

// Where each object stands: metres on the floor, `turn` in radians, `size` as a factor.
// `ground` is where the spheres may roll; it stops short of the pod's steps. `row` is how far in front of the last
// but one stop they line up.
// `vault` is the size of the building around the objects. `arrival` is where the camera comes out in the studio, on its way to the
// mirror, and `landing` is where it comes out under the sky again, on its way to the stop after that.
// `stops` are the camera's places, one for each part of the page, in order: where it stands, how far it turns to the
// left, and the `view` that must fit in its part of the screen, as slopes from the eye (sideways, up). That part is
// `across` (shares of the width), and `down` (shares of the height) or else everything above the text.
const LAYOUTS = {
  wide: {
    places: {
      panel: { x: -3.55, z: -8.3, turn: 0.42, size: 1 },
      pod: { x: 8.0, z: -13, turn: -0.57, size: 1.1 },
      spheres: { x: -0.35, z: -7.7, turn: 0, size: 1 },
      mirror: { x: 0, z: -5, turn: 0, size: 1 },
    },
    ground: { x: 0.7, z: -15.5, across: 3.4, deep: 11.5 },
    row: 4.7,
    vault: 1,
    arrival: { eye: [-0.6, 1.25, 9], turn: 0.06, view: [-0.66, 0.66, 0.5, -0.34], down: [0, 1] },
    landing: { eye: [0.2, 1.9, 3.4], turn: 0, view: [-0.62, 0.62, 0.4, -0.38], down: [0, 1] },
    stops: [
      { eye: [0, 1.9, 0], turn: 0, view: [-0.65, 0.65, 0.27, -0.365] },
      { eye: [-2.9, 1.5, -3.4], turn: 0.14, view: [-0.36, 0.36, 0.2, -0.36], across: [0.47, 0.98], down: [0.16, 0.92], low: true },
      { eye: [3.7, 1.6, -7.2], turn: -0.64, view: [-0.4, 0.4, 0.26, -0.3], across: [0.02, 0.54], down: [0.14, 0.86] },
      { eye: [0, 1.3, 0], turn: 0, view: [-0.36, 0.36, 0.4, -0.4], down: [0, 1] },
      { eye: [0.6, 1.3, -3.6], turn: 0, view: [-0.62, 0.62, 0.2, -0.42] },
      { eye: [0.7, 1.15, -3.9], turn: 0, view: [-0.62, 0.62, 0.2, -0.3] },
      { eye: [0.4, 2.6, 3], turn: 0, view: [-0.6, 0.6, 0.2, -0.32] },
    ],
  },
  tall: {
    places: {
      panel: { x: -1.0, z: -9.6, turn: 0.2, size: 1 },
      pod: { x: 4.0, z: -16, turn: -0.46, size: 1.1 },
      spheres: { x: 0.42, z: -7.1, turn: -0.16, size: 0.55 },
      mirror: { x: 0, z: -5, turn: 0, size: 1 },
    },
    ground: { x: 1.05, z: -8.8, across: 1.35, deep: 3.3 },
    row: 5,
    vault: 0.66,
    arrival: { eye: [0.1, 1.25, 7], turn: 0, view: [-0.27, 0.27, 0.52, -0.5], down: [0, 1] },
    landing: { eye: [0.3, 1.8, 2.2], turn: 0, view: [-0.27, 0.27, 0.5, -0.5], down: [0, 1] },
    stops: [
      { eye: [0, 1.9, 0], turn: 0, view: [-0.28, 0.28, 0.3, -0.33] },
      { eye: [-1.6, 1.5, -4.6], turn: -0.1, view: [-0.34, 0.34, 0.2, -0.36] },
      { eye: [1.3, 1.6, -11.2], turn: -0.5, view: [-0.46, 0.46, 0.3, -0.42] },
      { eye: [0, 1.3, 0], turn: 0, view: [-0.27, 0.27, 0.45, -0.45], down: [0, 1] },
      { eye: [0.75, 1.1, -3.9], turn: 0, view: [-0.27, 0.33, 0.16, -0.4] },
      { eye: [0.6, 1.2, -2.5], turn: 0, view: [-0.3, 0.3, 0.16, -0.27] },
      { eye: [0.2, 2.6, 2.4], turn: 0, view: [-0.25, 0.25, 0.24, -0.3] },
    ],
  },
};

// The camera goes through the pod's door after one stop, and through the mirror after the next. It is under the open sky,
// and in the studio between the two. From GATE on the door shows the studio. At INSIDE, and again at BACK, the picture of the other place fills the screen, so it can take over.
export const POD = 2;
export const MIRROR = 3;
const GATE = POD + 0.1;
export const INSIDE = POD + 0.5;
export const BACK = MIRROR + 0.5;
export const inStudio = (at) => at >= INSIDE && at < BACK;

const quadVertex = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

// One triangle over the whole target, for passes that work on pictures.
export function createPass(fragmentShader, uniforms) {
  const material = new THREE.ShaderMaterial({ vertexShader: quadVertex, fragmentShader, uniforms, depthTest: false, depthWrite: false });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  const scene = new THREE.Scene();
  scene.add(mesh);
  const camera = new THREE.Camera();
  return {
    uniforms,
    render(renderer, target) {
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}

export function createStudio({ renderer, shared, lite }) {
  const scene = new THREE.Scene();
  scene.matrixWorldAutoUpdate = false;
  const root = new THREE.Group(); // everything that has a reflection
  scene.add(root);
  const camera = new THREE.PerspectiveCamera(30, 1, 0.5, 300);

  /* ---------- shadows ---------- */

  // Objects are pressed flat onto the floor along the light. Low parts go to red, higher ones to green and blue,
  // so that each can be blurred by how far its shadow has travelled. Alpha is what stands right above the floor.
  const size = lite ? 1536 : 2048;
  const raw = new THREE.WebGLRenderTarget(size, size, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  const blurred = (n) => new THREE.WebGLRenderTarget(n, n, { depthBuffer: false, type: THREE.HalfFloatType });
  const contact = [blurred(size), blurred(size)];
  const shade = [blurred(size / 4), blurred(size / 4)];
  const slant = { value: 1 };
  const caster = new THREE.ShaderMaterial({
    uniforms: { slant, region: shared.region },
    side: THREE.DoubleSide,
    depthTest: false,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendEquation: THREE.MaxEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
    vertexShader: `
      uniform float slant;
      uniform vec4 region;
      varying float height;
      void main() {
        vec4 p = modelMatrix * vec4(position, 1.0);
        height = max(p.y, 0.0);
        vec2 at = p.xz + vec2(${FALL.x.toFixed(3)}, ${FALL.y.toFixed(3)}) * height * slant;
        gl_Position = vec4((at - region.xy) * region.zw * 2.0 - 1.0, 0.0, 1.0);
      }`,
    fragmentShader: `
      uniform float slant;
      varying float height;
      void main() {
        float low = 1.0 - smoothstep(0.02, 0.5, height);
        float high = smoothstep(0.4, 2.0, height);
        float kept = 1.0 - smoothstep(3.6, 6.0, height); // what is far up no longer shows
        gl_FragColor = slant > 0.5
          ? vec4(low, (1.0 - low) * (1.0 - high), high, 0.0) * kept
          : vec4(0.0, 0.0, 0.0, exp(-height * 3.4));
      }`,
  });
  const shadowScene = new THREE.Scene();
  shadowScene.matrixWorldAutoUpdate = false;

  function cast(mesh) {
    const twin = new THREE.Mesh(mesh.geometry, caster);
    twin.matrixAutoUpdate = false;
    twin.frustumCulled = false;
    twin.matrixWorld = mesh.matrixWorld;
    twin.userData.of = mesh;
    shadowScene.add(twin);
  }

  const blur = createPass(`
    uniform sampler2D map;
    uniform vec2 step1;
    uniform vec4 radius;
    uniform float lod;
    varying vec2 vUv;
    void main() {
      vec4 sum = vec4(0.0);
      float total = 0.0;
      for (int i = -TAPS; i <= TAPS; i++) {
        float x = float(i) / float(TAPS);
        float w = exp(-3.0 * x * x);
        vec2 o = step1 * x;
        sum += w * vec4(
          textureLod(map, vUv + o * radius.r, lod).r,
          textureLod(map, vUv + o * radius.g, lod).g,
          textureLod(map, vUv + o * radius.b, lod).b,
          textureLod(map, vUv + o * radius.a, lod).a);
        total += w;
      }
      gl_FragColor = sum / total;
    }`.replaceAll('TAPS', '8'), { map: { value: null }, step1: { value: new THREE.Vector2() }, radius: { value: new THREE.Vector4() }, lod: { value: 0 } });
  const sharpen = createPass(`
    uniform sampler2D map;
    uniform vec2 step1;
    varying vec2 vUv;
    void main() {
      float sum = texture2D(map, vUv).r * 0.28;
      sum += (texture2D(map, vUv + step1).r + texture2D(map, vUv - step1).r) * 0.22;
      sum += (texture2D(map, vUv + step1 * 2.1).r + texture2D(map, vUv - step1 * 2.1).r) * 0.10;
      sum += (texture2D(map, vUv + step1 * 3.2).r + texture2D(map, vUv - step1 * 3.2).r) * 0.04;
      gl_FragColor = vec4(sum, 0.0, 0.0, 1.0);
    }`, { map: { value: null }, step1: { value: new THREE.Vector2() } });

  const SOFT = new THREE.Vector4(0.05, 0.11, 0.32, 0.13); // metres
  // Only what can be seen at the moment casts any.
  function renderShadows() {
    for (const twin of shadowScene.children) {
      twin.visible = true;
      for (let node = twin.userData.of; node; node = node.parent) if (!node.visible) twin.visible = false;
    }
    renderer.setRenderTarget(raw);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    slant.value = 1;
    renderer.render(shadowScene, camera);
    slant.value = 0;
    renderer.render(shadowScene, camera);
    blur.uniforms.radius.value.copy(SOFT);
    const across = (pass, source, target, vector) => {
      pass.uniforms.map.value = source.texture;
      pass.uniforms.step1.value.copy(vector);
      pass.render(renderer, target);
    };
    blur.uniforms.lod.value = 1.5;
    across(blur, raw, shade[0], new THREE.Vector2(1 / REGION.width, 0));
    blur.uniforms.lod.value = 0;
    across(blur, shade[0], shade[1], new THREE.Vector2(0, 1 / REGION.depth));
    across(sharpen, raw, contact[0], new THREE.Vector2(1.3 / size, 0));
    across(sharpen, contact[0], contact[1], new THREE.Vector2(0, 1.3 / size));
  }
  shared.region.value.set(REGION.left, REGION.back, 1 / REGION.width, 1 / REGION.depth);
  shared.contact.value = contact[1].texture;
  shared.shade.value = shade[1].texture;

  /* ---------- floor and haze ---------- */

  const reflection = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 });
  const texel = { value: new THREE.Vector2() };
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(600, 600).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
    uniforms: { ...shared, reflection: { value: reflection.texture }, texel },
    vertexShader: 'varying vec3 vWorld; void main() { vWorld = position; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }',
    fragmentShader: `
      ${shading}
      uniform sampler2D reflection;
      uniform vec2 texel;
      varying vec3 vWorld;
      void main() {
        vec3 to = vWorld - cameraPosition;
        float dist = length(to);
        vec3 c = floorAt(vWorld.xz, dist);
        if (sky > 0.5) {
          // Under the sky it is a calm, polished floor: it takes the light of the sky, and shows what stands on it faintly.
          vec2 at = gl_FragCoord.xy * texel;
          vec4 m = texture2D(reflection, at) * 0.16;
          for (int i = -1; i <= 1; i += 2) m += texture2D(reflection, at + vec2(0.0, float(i) * 3.0) * texel) * 0.12;
          vec3 d = to / dist;
          // Right in front, where the text stands, it shows little more than the sky.
          m *= 1.0 - 0.9 * smoothstep(0.20, 0.33, -d.y);
          vec3 up = mix(vec3(0.80, 0.885, 0.955), vec3(0.64, 0.755, 0.885), smoothstep(0.0, 0.42, -d.y));
          up = mix(up, heavenAt(vec3(d.x, -d.y, d.z), 0.12), 0.22);
          float f = 0.62 + 0.26 * pow(1.0 - clamp(-d.y, 0.0, 1.0), 5.0);
          c = mix(c, up * (1.0 - m.a) + m.rgb, f);
          // In the sun and sky around it everything throws just a soft, pale shadow.
          c *= mix(vec3(1.0), vec3(0.60, 0.67, 0.78), shadowAt(vWorld.xz) * 0.62);
          c = linesAt(vWorld.xz, c);
          gl_FragColor = seen(c, vWorld, cameraPosition);
          return;
        }
        // A satin polish: what stands on the floor shows faintly, and blurs downwards.
        vec2 uv = gl_FragCoord.xy * texel;
        vec4 r = vec4(0.0);
        for (int i = -1; i <= 1; i++) for (int j = -2; j <= 2; j++) {
          vec2 o = vec2(float(i), float(j)) / vec2(1.0, 2.0);
          r += texture2D(reflection, uv + o * vec2(2.2, 5.6) * texel * SHARP) * exp(-1.6 * dot(o, o));
        }
        r /= NORM;
        float f = 0.10 + 0.55 * pow(1.0 - clamp(-to.y / dist, 0.0, 1.0), 9.0);
        c = c * (1.0 - r.a * f) + r.rgb * f;
        gl_FragColor = seen(c, vWorld, cameraPosition);
      }`.replace('NORM', () => {
      let sum = 0;
      for (let i = -1; i <= 1; i++) for (let j = -2; j <= 2; j++) sum += Math.exp(-1.6 * (i ** 2 + (j / 2) ** 2));
      return sum.toFixed(5);
    }).replace('SHARP', lite ? '1.0' : '1.6'),
  }));
  floor.frustumCulled = false;
  scene.add(floor);

  const backdrop = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    uniforms: { ...shared },
    depthTest: false,
    depthWrite: false,
    vertexShader: `
      varying vec3 vFar;
      void main() {
        vec4 far = inverse(projectionMatrix * viewMatrix) * vec4(position.xy, 0.9, 1.0);
        vFar = far.xyz / far.w - cameraPosition;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }`,
    fragmentShader: `${shading} varying vec3 vFar; void main() { gl_FragColor = vec4(air(normalize(vFar)), 1.0 - sky); }`,
  }));
  backdrop.frustumCulled = false;
  backdrop.renderOrder = -1;
  scene.add(backdrop);

  // What the pod's door or the mirror opens onto, drawn before the place the camera is in. Only the part around the
  // opening is needed.
  const beyond = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 });
  shared.beyond.value = beyond.texture;
  const full = new THREE.Vector2();

  function renderBeyond({ x, y, r }) {
    const k = beyond.width / width;
    const left = Math.max(0, Math.floor((x - r) * k));
    const low = Math.max(0, Math.floor((height - y - r) * k));
    const across = Math.min(beyond.width, Math.ceil((x + r) * k)) - left;
    const up = Math.min(beyond.height, Math.ceil((height - y + r) * k)) - low;
    if (across <= 0 || up <= 0) return;
    full.copy(texel.value);
    texel.value.set(1 / beyond.width, 1 / beyond.height);
    const share = reflection.width / beyond.width;
    reflection.scissor.set(Math.floor(left * share), Math.floor(low * share), Math.ceil(across * share) + 2, Math.ceil(up * share) + 2);
    beyond.scissor.set(left, low, across, up);
    reflection.scissorTest = beyond.scissorTest = true;
    shared.beyond.value = null; // it cannot show itself
    renderReflection();
    renderer.setRenderTarget(beyond);
    renderer.clear();
    renderer.render(scene, camera);
    reflection.scissorTest = beyond.scissorTest = false;
    shared.beyond.value = beyond.texture;
    texel.value.copy(full);
  }

  function renderReflection() {
    // The same set upside down. Three.js turns the faces round by itself when a scale is negative.
    root.scale.y = -1;
    scene.updateMatrixWorld(true);
    floor.visible = backdrop.visible = false;
    shared.flip.value = -1;
    shared.mirror.value = 1;
    renderer.setRenderTarget(reflection);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    renderer.render(scene, camera);
    root.scale.y = 1;
    floor.visible = backdrop.visible = true;
    shared.flip.value = 1;
    shared.mirror.value = 0;
    scene.updateMatrixWorld(true);
  }

  /* ---------- camera ---------- */

  let width = 1;
  let height = 1;
  let stops = [];
  let arrival = null;
  let landing = null;
  let door = null;
  let mirror = null;
  camera.updateProjectionMatrix = () => {}; // framed by hand below

  // Fits each stop's view into its part of the screen. `lines` is where the text of each part of the page begins.
  // The camera stays level and the picture is shifted instead, as with a view camera, so upright things stay upright.
  function frame(w, h, lines) {
    width = w;
    height = h;
    const tall = w / h < 1;
    const layout = tall ? LAYOUTS.tall : LAYOUTS.wide;
    const fit = ({ eye, turn, view: [left, right, top, bottom], across = [0, 1], down, low = !down }, i) => {
      const from = down ? down[0] * h : 0;
      const to = down ? down[1] * h : lines[i];
      const wide = (across[1] - across[0]) * w;
      const focal = Math.min(wide / (right - left), (to - from) / (top - bottom));
      const x = ((across[0] + across[1]) / 2) * w - ((left + right) / 2) * focal;
      // With room to spare the view stands at the bottom of its part if it is `low`, or else in the middle.
      const y = low ? to + bottom * focal : (from + to) / 2 + ((top + bottom) / 2) * focal;
      return { eye: new THREE.Vector3(...eye), turn, focal, x, y };
    };
    stops = layout.stops.map(fit);
    arrival = fit(layout.arrival);
    landing = fit(layout.landing);
    shared.focus.value.set(tall ? 14 : 16, tall ? 0.04 : 0.05);
    const [first] = stops;
    // The nearest floor that is still above the opening text.
    const nearest = -(first.eye.y * first.focal) / Math.max(1, lines[0] - first.y);
    return { ...layout, nearest };
  }

  const mix = THREE.MathUtils.lerp;
  const share = (v) => Math.min(1, Math.max(0, v));
  const smooth = (t) => t * t * (3 - 2 * t);

  function point({ eye, turn, focal, x, y }) {
    camera.position.copy(eye);
    camera.rotation.y = turn;
    camera.updateMatrixWorld();
    const { near, far } = camera;
    camera.projectionMatrix.makePerspective(
      (-x / focal) * near, ((width - x) / focal) * near,
      (y / focal) * near, (-(height - y) / focal) * near, near, far, camera.coordinateSystem);
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  }

  const between = (a, b, t) => ({
    eye: a.eye.clone().lerp(b.eye, t),
    turn: mix(a.turn, b.turn, t),
    focal: a.focal * (b.focal / a.focal) ** t,
    x: mix(a.x, b.x, t),
    y: mix(a.y, b.y, t),
  });

  // Wide enough to be inside an opening without seeing its edge, on any screen.
  const inside = (eye, turn) => ({ eye, turn, focal: Math.max(width / 1.5, height / 1.1), x: width / 2, y: height / 2 });

  // Swings round in front of the pod's door and then goes straight in.
  function dive(t) {
    const from = stops[POD];
    const to = inside(door.middle.clone().addScaledVector(door.out, -0.35), Math.atan2(door.out.x, door.out.z));
    const before = door.middle.clone().addScaledVector(door.out, 2.6);
    before.y += 0.4; // over the steps
    const go = t * t * (2 - t);
    const view = between(from, to, smooth(share(t * 1.35)));
    // A curve that arrives along the door's own axis.
    view.eye = from.eye.clone().multiplyScalar((1 - go) ** 2).addScaledVector(before, 2 * go * (1 - go)).addScaledVector(to.eye, go * go);
    return view;
  }

  // Straight up to the mirror. It ends further from the pane than the camera's near limit, with the pane all over the screen.
  function enterMirror(t) {
    const to = inside(mirror.middle.clone().add(new THREE.Vector3(0, 0, 0.72)), 0);
    return between(stops[MIRROR], to, t * t * (2 - t));
  }

  const part = (at, from, to) => share((at - from) / (to - from));

  // The camera's view at a place along the stops: 1.5 is halfway between the second and the third. Around the two
  // openings each side has a view of its own; `inner` asks for the one in the studio.
  function viewAt(at, inner) {
    if (inner) return at <= MIRROR ? between(arrival, stops[MIRROR], smooth(part(at, GATE, MIRROR))) : enterMirror(part(at, MIRROR, BACK));
    if (at > POD && at < INSIDE) return dive(part(at, POD, INSIDE));
    if (at >= INSIDE && at < MIRROR + 1) return between(landing, stops[MIRROR + 1], smooth(part(at, MIRROR, MIRROR + 1)));
    const i = Math.min(stops.length - 2, Math.max(0, Math.floor(at)));
    return between(stops[i], stops[i + 1], share(at - i));
  }
  const look = (at, inner = inStudio(at)) => point(viewAt(at, inner));

  // How many metres the camera has come at `at`, counted from its rest in front of the mirror, on the way from the pod's
  // door to the stop behind the mirror.
  function metres(at) {
    const rest = stops[MIRROR];
    const next = stops[MIRROR + 1];
    if (at <= MIRROR) return -arrival.eye.distanceTo(rest.eye) * (1 - smooth(part(at, GATE, MIRROR)));
    const gone = rest.eye.distanceTo(enterMirror(part(at, MIRROR, BACK)).eye);
    return at < BACK ? gone : gone + landing.eye.distanceTo(next.eye) * (smooth(part(at, MIRROR, MIRROR + 1)) - 0.5);
  }

  // The opening onto the other place: how far it is open, and the circle on the screen that it takes up. Null if there
  // is none. Expects the camera where it is at `at`.
  function gate(at) {
    const inner = inStudio(at);
    if (inner ? !mirror.isOpen() : at <= GATE || at >= INSIDE) return null;
    const middle = inner ? mirror.middle : door.middle;
    const radius = inner ? mirror.half.y : door.radius;
    const { x, y, focal } = viewAt(at, inner);
    const p = middle.clone().applyMatrix4(camera.matrixWorldInverse);
    const away = Math.max(0.01, -p.z);
    const open = inner ? 0 : smooth(part(at, GATE, GATE + 0.3));
    // Close up, or once inside, it is everywhere.
    if (away < radius * 1.6) return { open, x: width / 2, y: height / 2, r: Math.max(width, height) };
    return { open, x: x + (p.x / away) * focal, y: y - (p.y / away) * focal, r: ((radius * focal) / away) * (inner ? 1.08 : 1.35) + 8 };
  }

  // The floor that a stop shows at x css pixels across, `away` metres in front of the eye. The stop must look straight on.
  function floorUnder(stop, x, away) {
    const { eye, focal, x: middle } = stops[stop];
    return new THREE.Vector3(eye.x + ((x - middle) / focal) * away, 0, eye.z - away);
  }

  return {
    scene,
    root,
    camera,
    cast,
    frame,
    look,
    metres,
    floorUnder,
    gate,
    // The pod's opening is { middle, out, radius }; the mirror tells its middle, its half size and whether it is open.
    setOpenings(pod, pane) {
      door = pod;
      mirror = pane;
    },
    renderShadows,
    renderReflection,
    renderBeyond,
    resizeReflection(w, h) {
      const k = lite ? 0.4 : 0.5;
      reflection.setSize(Math.ceil(w * k), Math.ceil(h * k));
      texel.value.set(1 / w, 1 / h);
      beyond.setSize(Math.ceil(w * 0.75), Math.ceil(h * 0.75));
    },
    // A point in the studio to css pixels on the screen, or null if it is behind the camera.
    toScreen(point) {
      if (-point.clone().applyMatrix4(camera.matrixWorldInverse).z < camera.near) return null;
      const p = point.clone().project(camera);
      return { x: (p.x * 0.5 + 0.5) * width, y: (0.5 - p.y * 0.5) * height };
    },
    dispose() {
      [raw, ...contact, ...shade, reflection, beyond].forEach((target) => target.dispose());
      [blur, sharpen].forEach((pass) => pass.dispose());
      [floor, backdrop].forEach((mesh) => { mesh.geometry.dispose(); mesh.material.dispose(); });
      caster.dispose();
    },
  };
}
