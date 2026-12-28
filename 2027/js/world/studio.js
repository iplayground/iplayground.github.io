// The space itself: haze, floor, soft shadows, faint reflections, and the camera that frames it.
import * as THREE from '../vendor/three.module.min.js';
import { look } from './materials.js';

const EYE = 1.9;

// The floor area that can hold shadows, in metres. The camera stands at 0, 0 and looks towards -z.
const REGION = { left: -11, back: -42, width: 38, depth: 40 };

// How far a shadow runs along the floor for each metre of height: to the right, and a little away from the camera.
const FALL = new THREE.Vector2(1.3, -0.36);

// Where each object stands: metres on the floor, `turn` in radians, `size` as a factor.
// `view` is the part of the picture that must fit above the text, as slopes from the eye (sideways, up).
// `ground` is where the spheres may roll; it stops short of the pod's steps.
const LAYOUTS = {
  wide: {
    view: { left: -0.65, right: 0.65, top: 0.27, bottom: -0.365 },
    places: {
      panel: { x: -3.55, z: -8.3, turn: 0.42, size: 1 },
      pod: { x: 8.0, z: -13, turn: -0.57, size: 1.1 },
      spheres: { x: -0.35, z: -7.7, turn: 0, size: 1 },
    },
    ground: { x: 0.7, z: -15.5, across: 3.4, deep: 11.5 },
  },
  tall: {
    view: { left: -0.28, right: 0.28, top: 0.3, bottom: -0.33 },
    places: {
      panel: { x: -1.0, z: -9.6, turn: 0.2, size: 1 },
      pod: { x: 4.0, z: -16, turn: -0.46, size: 1.1 },
      spheres: { x: 0.42, z: -7.1, turn: -0.16, size: 0.55 },
    },
    ground: { x: 1.05, z: -8.8, across: 1.35, deep: 3.3 },
  },
};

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
  camera.position.set(0, EYE, 0);
  camera.updateMatrixWorld();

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
        gl_FragColor = slant > 0.5
          ? vec4(low, (1.0 - low) * (1.0 - high), high, 0.0)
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
  function renderShadows() {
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

  const reflection = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType });
  const texel = { value: new THREE.Vector2() };
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(600, 600).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
    uniforms: { ...shared, reflection: { value: reflection.texture }, texel },
    vertexShader: 'varying vec3 vWorld; void main() { vWorld = position; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }',
    fragmentShader: `
      ${look}
      uniform sampler2D reflection;
      uniform vec2 texel;
      varying vec3 vWorld;
      void main() {
        vec3 to = vWorld - cameraPosition;
        float dist = length(to);
        vec3 c = floorAt(vWorld.xz, dist);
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
    fragmentShader: `${look} varying vec3 vFar; void main() { gl_FragColor = vec4(air(normalize(vFar)), 1.0); }`,
  }));
  backdrop.frustumCulled = false;
  backdrop.renderOrder = -1;
  scene.add(backdrop);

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
  let focal = 1;
  const centre = new THREE.Vector2();
  camera.updateProjectionMatrix = () => {}; // framed by hand below

  // Fits the layout's view into the screen above `floorTop`. The camera stays level and the picture is shifted
  // instead, as with a view camera, so upright things stay upright.
  function frame(w, h, floorTop) {
    width = w;
    height = h;
    const layout = w / h < 1 ? LAYOUTS.tall : LAYOUTS.wide;
    const { left, right, top, bottom } = layout.view;
    focal = Math.min(w / (right - left), floorTop / (top - bottom));
    centre.set(w / 2 - ((left + right) / 2) * focal, floorTop + bottom * focal);
    const { near, far } = camera;
    camera.projectionMatrix.makePerspective(
      (-centre.x / focal) * near, ((w - centre.x) / focal) * near,
      (centre.y / focal) * near, (-(h - centre.y) / focal) * near, near, far, camera.coordinateSystem);
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    shared.focus.value.set(layout === LAYOUTS.tall ? 14 : 16, layout === LAYOUTS.tall ? 0.04 : 0.05);
    // The nearest floor that is still above the text.
    const nearest = -(EYE * focal) / Math.max(1, floorTop - centre.y);
    return { ...layout, nearest };
  }

  return {
    scene,
    root,
    camera,
    cast,
    frame,
    renderShadows,
    renderReflection,
    resizeReflection(w, h) {
      const k = lite ? 0.4 : 0.5;
      reflection.setSize(Math.ceil(w * k), Math.ceil(h * k));
      texel.value.set(1 / w, 1 / h);
    },
    // A point in the studio to css pixels on the screen.
    toScreen(point) {
      const p = point.clone().project(camera);
      return { x: (p.x * 0.5 + 0.5) * width, y: (0.5 - p.y * 0.5) * height };
    },
    dispose() {
      [raw, ...contact, ...shade, reflection].forEach((target) => target.dispose());
      [blur, sharpen].forEach((pass) => pass.dispose());
      [floor, backdrop].forEach((mesh) => { mesh.geometry.dispose(); mesh.material.dispose(); });
      caster.dispose();
    },
  };
}
