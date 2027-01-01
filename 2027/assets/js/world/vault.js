// The building around the objects: silver ribs, one behind the other, that carry a roof high above a mirror floor. Between
// them there is open sky. It bends slowly to the right, so there is always more of it than can be seen.
import * as THREE from '../vendor/three.module.min.js';

const RIBS = 17;
const APART = 14; // metres from one rib to the next
const FIRST = 12; // the first stands behind the camera
const SPAN = 20; // half of it
const RISE = 12.5;
const LEAN = -9; // how far the crown reaches ahead
const SHEAR = 7; // how much further ahead the right foot stands than the left

// The middle of the building at z, and the lines of light in its floor, as metres from there. In the shader `vault` is
// its size. Shared with the floor in studio.js.
const MIDDLE = 7;
const BEND = 0.0030;
const middleAt = (z) => MIDDLE + BEND * Math.min(0, z) ** 2;
export const glsl = `
  uniform float vault;
  const vec3 GOLD = vec3(1.45, 1.12, 0.74);
  // Two fine lines of warm light run along the floor. They end before the text.
  vec3 linesAt(vec2 at, vec3 c) {
    vec2 p = at / vault;
    float aside = p.x - ${MIDDLE.toFixed(2)} - ${BEND.toFixed(4)} * p.y * p.y * step(p.y, 0.0);
    float px = max(fwidth(aside), 0.0005);
    vec2 off = abs(aside - vec2(-2.9, -15.6));
    vec2 line = (1.0 - smoothstep(vec2(0.022), vec2(0.022) + px * 1.4, off)) * min(1.0, 0.05 / px + 0.25);
    vec2 halo = exp(-off * 5.0) * 0.16;
    float here = smoothstep(-4.2, -7.5, p.y);
    c = mix(c, GOLD, clamp(line.x + line.y, 0.0, 1.0) * here);
    return c + GOLD * vec3(0.9, 0.7, 0.45) * (halo.x + halo.y) * here * 0.6;
  }`;

// A smooth band swept along a curve. at(t) gives { point, side, wide, thick }: its middle, the way it is wide, and its half
// width and half thickness there. u runs along it and v around it.
function band(at, segments, sides) {
  const position = [];
  const way = [];
  const uv = [];
  const index = [];
  const tangent = new THREE.Vector3();
  const up = new THREE.Vector3();
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const { point, side, wide, thick } = at(t);
    tangent.copy(at(Math.min(1, t + 0.002)).point).sub(at(Math.max(0, t - 0.002)).point).normalize();
    side.addScaledVector(tangent, -side.dot(tangent)).normalize();
    up.crossVectors(side, tangent).normalize();
    for (let j = 0; j < sides; j++) {
      const a = (j / sides) * Math.PI * 2;
      const u = Math.cos(a) * wide;
      const v = Math.sin(a) * thick;
      position.push(point.x + side.x * u + up.x * v, point.y + side.y * u + up.y * v, point.z + side.z * u + up.z * v);
      way.push(side.x, side.y, side.z);
      uv.push(t, Math.cos(a)); // the same on both faces, so that it closes without a seam
      if (i === segments) continue;
      const k = i * sides + j;
      const l = i * sides + ((j + 1) % sides);
      index.push(k, l, k + sides, l, l + sides, k + sides);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setAttribute('side', new THREE.Float32BufferAttribute(way, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

// The air in here is clearer than under the open sky, or the far ribs would be lost in it.
const HAZE = `
  vec4 hazy(vec3 c, vec3 p, vec3 eye) {
    float dist = length(p - eye);
    c = mix(min(c, 2.4), vec3(0.80, 0.90, 0.97), 1.0 - exp(-pow(dist / 135.0, 1.6)));
    float left = 0.6 * exp(-p.y * 0.55); // the floor shows only the foot of it, or it would be too busy
    return mirror > 0.5 ? vec4(min(c, 1.05) * left, left) : vec4(c, clamp((dist - 40.0) * 0.003, 0.0, 0.14));
  }`;

// Lacquered silver. Shallow flutes run along the sweep and swell and narrow on the way, so that the light is drawn out into
// long, crisp streaks with deep slate between them.
const SHELL = `
  if (vWorld.y < 0.0) discard;
  float y = vUv.y;
  float x = vUv.x;
  float fine = fwidth(y);
  vec3 across = normalize(vSide - n * dot(vSide, n));
  float w = y + 0.20 * sin(x * 5.0 + seed) + 0.05 * sin(x * 11.0 - seed * 2.0);
  float flute = 0.34 * sin(w * 3.6 + seed) + 0.10 * sin(w * 8.0 - x * 4.0 + seed);
  float line = (pow(0.5 + 0.5 * sin(w * 21.0 + 2.0 * sin(x * 4.0)), 12.0) - 0.15) * (1.0 - smoothstep(0.02, 0.07, fine));
  // Far off and at the foot the flutes flatten, or their lights would only flicker.
  float calm = smoothstep(0.0, 4.5, vWorld.y) * 0.75 + 0.25;
  calm *= mix(1.0, 0.35, smoothstep(35.0, 95.0, length(vWorld - eye)));
  flute *= calm;
  vec3 bent = normalize(n + across * (flute + 0.06 * line));
  vec3 d = reflect(v, bent);
  float rimmed = pow(1.0 - abs(dot(bent, v)), 4.0);

  // What the lacquer mirrors: slate below and ahead, a pale vault above, and long windows with clean edges.
  float soft = 0.045 + curl;
  vec3 c = mix(vec3(0.47, 0.56, 0.675), vec3(0.78, 0.845, 0.915), smoothstep(-0.6, 0.8, d.y));
  float slate = smoothstep(0.02 - soft, 0.16 + soft, d.z + 0.35 * d.y) * (1.0 - smoothstep(0.42, 0.72 + soft, d.z + 0.35 * d.y));
  c = mix(c, vec3(0.29, 0.375, 0.495), 0.85 * slate);
  float window = smoothstep(0.50 - soft, 0.53 + soft, d.y + 0.25 * d.x) * (1.0 - smoothstep(0.66 - soft, 0.69 + soft, d.y + 0.25 * d.x));
  window += 0.8 * smoothstep(-0.44 - soft, -0.41 + soft, d.y - 0.2 * d.x) * (1.0 - smoothstep(-0.34 - soft, -0.31 + soft, d.y - 0.2 * d.x));
  c = mix(c, vec3(1.16, 1.17, 1.18), 0.85 * clamp(window, 0.0, 1.0));
  // Hollows are deeper, ridges catch the light, and so does the edge.
  c *= 0.90 + 0.16 * smoothstep(-0.5, 0.5, bent.y);
  c += vec3(0.10) * max(0.0, line) * (0.4 + window);
  float edge = smoothstep(0.90 - fine, 0.97 + fine, abs(y));
  c = mix(c, vec3(1.18, 1.19, 1.20), 0.8 * edge);
  // The sun, warm, and the sky at a low angle.
  c += vec3(1.0, 0.94, 0.85) * pow(max(0.0, dot(d, normalize(vec3(0.62, 0.62, 0.48)))), 60.0) * 1.3;
  c = mix(c, around(vWorld, d, 0.03 + curl), 0.16 + 0.5 * rimmed);`;

export function createVault({ materials, lite }) {
  const group = new THREE.Group();
  const shell = materials.make(`${SHELL}\n  gl_FragColor = hazy(c, vWorld, eye);`, { declare: `varying float seed; // no two ribs alike\nvarying vec3 vSide;\n${HAZE}` });
  shell.vertexShader = shell.vertexShader
    .replace('void main() {', 'attribute vec3 side;\nvarying vec3 vSide;\nvarying float seed;\nvoid main() {\n  seed = instanceMatrix[3].z * 0.37;\n  vSide = mat3(modelMatrix) * mat3(instanceMatrix) * side;')
    .replace('modelMatrix * vec4(position, 1.0)', 'modelMatrix * instanceMatrix * vec4(position, 1.0)')
    .replace('mat3(modelMatrix) * normal', 'mat3(modelMatrix) * mat3(instanceMatrix) * normal');
  const rib = band((t) => {
    // The feet run on below the floor, so a rib meets it without an end.
    const a = Math.PI * (-0.03 + 1.06 * t);
    const high = Math.max(0, Math.sin(a));
    const across = -Math.cos(a);
    return {
      // A flatter roof than a circle has.
      point: new THREE.Vector3(across * SPAN, Math.sign(Math.sin(a)) * Math.abs(Math.sin(a)) ** 0.82 * RISE, LEAN * high * high - SHEAR * across),
      side: new THREE.Vector3(across * 0.5, 0.34 * high, 1),
      // Broad at the foot, slim at the shoulder, and broad again where it is roof.
      wide: 1.5 + 2.6 * (1 - high) ** 2 + 1.9 * high ** 4,
      thick: 0.55 + 0.8 * (1 - high) ** 2,
    };
  }, lite ? 120 : 220, lite ? 24 : 40);
  const ribs = new THREE.InstancedMesh(rib, shell, RIBS);
  const at = new THREE.Object3D();
  for (let i = 0; i < RIBS; i++) {
    const z = FIRST - i * APART;
    at.position.set(middleAt(z), 0, z);
    at.rotation.y = -Math.atan(-2 * BEND * Math.min(0, z));
    at.scale.set(1, 1 + 0.05 * Math.sin(i * 2.1), 1);
    at.updateMatrix();
    ribs.setMatrixAt(i, at.matrix);
  }
  ribs.frustumCulled = false;
  group.add(ribs);

  // Long ledges sweep along both sides, with a line of light under the edge.
  const long = materials.make(`${SHELL}
    float seam = 1.0 - smoothstep(0.02, 0.02 + fine * 1.5, abs(vUv.y - LINE));
    c = mix(c, vec3(1.45, 1.12, 0.74), seam * step(bent.y, 0.2) * min(1.0, 0.06 / max(fine, 0.001)));
    gl_FragColor = hazy(c, vWorld, eye);`.replace('LINE', '0.80'), { declare: `const float seed = 1.3;\nvarying vec3 vSide;\n${HAZE}` });
  long.vertexShader = long.vertexShader
    .replace('void main() {', 'attribute vec3 side;\nvarying vec3 vSide;\nvoid main() {\n  vSide = mat3(modelMatrix) * side;');
  const far = FIRST - APART * (RIBS - 1);
  for (const { aside, high, wide } of [{ aside: -17.2, high: 3.3, wide: 1.5 }, { aside: 17.0, high: 5.2, wide: 1.9 }]) {
    const inward = -Math.sign(aside);
    const ledge = new THREE.Mesh(band((t) => {
      const z = FIRST + (far - FIRST) * t;
      return {
        point: new THREE.Vector3(middleAt(z) + aside, high + 0.5 * Math.sin(t * 16), z),
        side: new THREE.Vector3(inward, -0.22, 0),
        wide: wide + 0.35 * Math.sin(t * 23 + 1),
        thick: 0.34,
      };
    }, lite ? 90 : 160, lite ? 16 : 24), long);
    ledge.frustumCulled = false;
    group.add(ledge);
  }
  return group;
}
