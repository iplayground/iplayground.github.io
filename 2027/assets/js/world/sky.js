// The place behind the pod's door: a wide blue sky with wisps of cloud and snowy mountains, painted once into a picture
// that the shaders look up by direction, and the silver arches that stand on its mirror floor.
import * as THREE from '../vendor/three.module.min.js';
import { createPass } from './studio.js';

// The picture runs once around the horizon, with straight ahead (-z) in the middle, and from the horizon up to the top.
// The lower the direction, the more room it gets.
export function paintSky({ renderer, shared, lite }) {
  const width = lite ? 2048 : 4096;
  const target = new THREE.WebGLRenderTarget(width, width / 4, {
    type: THREE.HalfFloatType,
    depthBuffer: false,
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
    wrapS: THREE.RepeatWrapping,
  });
  const paint = createPass(`
    varying vec2 vUv;
    float hash(vec3 p) {
      p = fract(p * vec3(0.1031, 0.1030, 0.0973));
      p += dot(p, p.yxz + 33.33);
      return fract((p.x + p.y) * p.z);
    }
    float noise(vec3 p) {
      vec3 i = floor(p);
      vec3 f = fract(p);
      f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
      return mix(
        mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
        mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
    }
    float cloudy(vec3 p) {
      float sum = 0.0;
      float a = 0.5;
      for (int i = 0; i < 7; i++) {
        sum += a * noise(p);
        p = p * 2.07 + vec3(3.1, 1.7, 5.3);
        a *= 0.52;
      }
      return sum;
    }
    // Sharp crests, for the mountains. The angle goes round a circle, so the ends meet.
    float crest(vec2 round, float scale, float seed) {
      float sum = 0.0;
      float a = 0.5;
      for (int i = 0; i < 6; i++) {
        float n = 1.0 - abs(noise(vec3(round * scale, seed)) * 2.0 - 1.0);
        sum += a * n * n;
        scale *= 2.1;
        a *= 0.47;
      }
      return sum;
    }
    void main() {
      float turn = (vUv.x - 0.5) * 6.2831853;
      float high = vUv.y * vUv.y * 1.5707963;
      vec2 round = vec2(sin(turn), -cos(turn));
      vec3 d = vec3(round.x * cos(high), sin(high), round.y * cos(high));
      vec3 c = mix(vec3(0.72, 0.84, 0.93), vec3(0.22, 0.44, 0.72), 1.0 - exp(-d.y * 4.4));
      c = mix(c, vec3(0.085, 0.24, 0.52), smoothstep(0.12, 0.75, d.y));

      // Wisps: a flat layer overhead, combed out along the wind and curled by a second noise.
      vec2 flat2 = d.xz / (d.y + 0.16);
      vec3 q = vec3(flat2 * vec2(0.62, 0.95) + vec2(2.3, 0.6), 1.7);
      vec3 bend = vec3(noise(q * 0.9 + 4.0), noise(q * 0.9 + 11.0), 0.0) - 0.5;
      q += bend * 2.1;
      vec3 curl = vec3(noise(q * 2.6 + 7.0), noise(q * 2.6 + 19.0), 0.0) - 0.5;
      float body = cloudy(q * vec3(0.95, 1.75, 1.0) + curl * 0.55);
      float where = smoothstep(0.36, 0.62, noise(vec3(flat2 * 0.55 + vec2(5.2, 1.3), 9.0)));
      float cloud = smoothstep(0.52, 0.66, body * (0.66 + 0.46 * where)) * smoothstep(0.03, 0.16, d.y);
      float thick = smoothstep(0.55, 0.86, body);
      c = mix(c, mix(vec3(0.98, 0.99, 1.0), vec3(0.80, 0.86, 0.93), thick * 0.6), cloud * 0.93);

      // Two ranges, the nearer one a little darker, both sunk in haze at the foot.
      for (int i = 0; i < 2; i++) {
        float n = float(i);
        float rise = 0.42 + 0.58 * noise(vec3(round * 2.2, 3.0 + n * 8.0));
        float top = (0.030 + 0.105 * crest(round, 5.0 + n * 2.0, 2.0 + n * 9.0)) * rise * (1.12 - 0.34 * n);
        float inside = smoothstep(top + 0.0012, top - 0.0012, high);
        // Spurs run down from the crest, one side of each in the light.
        float down = max(0.0, top - high);
        vec2 aside = vec2(-round.y, round.x);
        float wander = (cloudy(vec3(round * 30.0, high * 60.0)) - 0.5) * 0.05;
        float s1 = crest(round + aside * (down * 0.9 + wander), 9.0 + n * 3.0, 2.0 + n * 9.0);
        float s2 = crest(round - aside * (down * 0.9 - wander), 9.0 + n * 3.0, 2.0 + n * 9.0);
        float lit = smoothstep(-0.05, 0.09, s1 - s2 + 0.02);
        vec3 rock = mix(vec3(0.42, 0.56, 0.74), vec3(0.94, 0.96, 0.99), lit);
        float haze = mix(0.85, 0.12, smoothstep(0.0, 0.07, high)) + 0.16 * (1.0 - n);
        c = mix(c, mix(rock, vec3(0.74, 0.85, 0.93), clamp(haze, 0.0, 1.0)), inside);
      }
      gl_FragColor = vec4(c, 1.0);
    }`, {});
  paint.render(renderer, target);
  paint.dispose();
  shared.heaven.value = target.texture;
  return { dispose: () => target.dispose() };
}

// A smooth band swept along a curve. `at(t)` gives { point, side, wide, thick }: its middle, the way it is wide, and its
// half width and half thickness there.
function band(at, segments, sides) {
  const position = [];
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
      if (i === segments) continue;
      const k = i * sides + j;
      const l = i * sides + ((j + 1) % sides);
      index.push(k, l, k + sides, l, l + sides, k + sides);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

// Metres, before the layout sizes them: the middle and turn of each arch, half its span, its height, how far the crown
// leans away, and half its width at the feet and at the crown.
const ARCHES = [
  { x: -4, z: -3, turn: 0.42, span: 22, rise: 10.2, lean: -5.0, foot: 3.6, crown: 0.95 },
  { x: -5.5, z: -7.5, turn: 0.22, span: 17.5, rise: 7.4, lean: -3.0, foot: 2.8, crown: 0.6 },
  { x: 5.5, z: -17, turn: 0.95, span: 13, rise: 7.4, lean: -2, foot: 1.5, crown: 0.36 },
  { x: 9.0, z: -21, turn: 0.95, span: 11.5, rise: 6.2, lean: -2, foot: 1.4, crown: 0.32 },
  { x: 12.5, z: -25, turn: 0.95, span: 10, rise: 5.0, lean: -1.6, foot: 1.2, crown: 0.28 },
];

export function createArches({ materials, add, lite }) {
  const group = new THREE.Group();
  const silver = materials.make(`
    if (vWorld.y < 0.0) discard;
    vec3 d = reflect(v, n);
    vec3 satin = around(vWorld, d, 0.05 + curl);
    vec3 sunny = normalize(vec3(0.62, 0.62, 0.48));
    // Brushed silver: pale where it faces up, a dark seam where it turns under, light again from the floor.
    float turnUnder = n.y;
    vec3 body = mix(vec3(0.20, 0.245, 0.33), vec3(0.93, 0.95, 0.98), smoothstep(-0.18, 0.55, turnUnder));
    body = mix(body, vec3(0.66, 0.72, 0.82), smoothstep(-0.25, -0.9, turnUnder));
    // A second, softer fold in the light, as polished metal has.
    float fold = dot(d, normalize(vec3(-0.35, 0.80, -0.48)));
    body *= 1.0 - 0.34 * smoothstep(0.10, 0.42, fold) * (1.0 - smoothstep(0.42, 0.78, fold));
    // The side towards the sun is warm.
    body = mix(body, vec3(1.15, 1.05, 0.94), 0.8 * smoothstep(0.30, 0.92, dot(n, sunny)));
    vec3 c = mix(body, satin, 0.26 + 0.5 * rim);
    c += vec3(1.0, 0.95, 0.88) * pow(max(0.0, dot(d, sunny)), 30.0) * 1.1;
    gl_FragColor = seen(c, vWorld, eye);`);
  for (const { x, z, turn, span, rise, lean, foot, crown } of ARCHES) {
    const geometry = band((t) => {
      // The feet run on below the floor, so the band meets it without an end.
      const a = Math.PI * (-0.03 + 1.06 * t);
      const up = Math.sin(a);
      const high = Math.max(0, up);
      return {
        point: new THREE.Vector3(-Math.cos(a) * span, up * rise, lean * high * high),
        // Flat along the floor at the feet, and rolling over towards the crown.
        side: new THREE.Vector3(-Math.cos(a) * 0.55, 0.42 * high, 1),
        wide: crown + (foot - crown) * (1 - high) ** 1.35,
        thick: 0.08 + 0.5 * crown + foot * 0.26 * (1 - high),
      };
    }, lite ? 110 : 180, lite ? 24 : 36);
    const arch = add(group, geometry, silver, false);
    arch.position.set(x, 0, z);
    arch.rotation.y = turn;
  }
  return group;
}
