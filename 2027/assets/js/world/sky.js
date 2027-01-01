// The place where it all begins: a wide blue sky with wisps of cloud and snowy mountains, painted once into a picture
// that the shaders look up by direction. The building that stands under it is in vault.js.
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
      float cloud = smoothstep(0.52, 0.66, body * (0.66 + 0.46 * where)) * smoothstep(0.10, 0.27, d.y);
      float thick = smoothstep(0.55, 0.86, body);
      c = mix(c, mix(vec3(0.98, 0.99, 1.0), vec3(0.80, 0.86, 0.93), thick * 0.6), cloud * 0.93);

      // Two ranges, the nearer one a little darker, both sunk in haze at the foot.
      for (int i = 0; i < 2; i++) {
        float n = float(i);
        float rise = 0.42 + 0.58 * noise(vec3(round * 2.2, 3.0 + n * 8.0));
        float top = (0.018 + 0.070 * crest(round, 5.0 + n * 2.0, 2.0 + n * 9.0)) * rise * (1.12 - 0.34 * n);
        float inside = smoothstep(top + 0.0012, top - 0.0012, high);
        // Spurs run down from the crest, one side of each in the light.
        float down = max(0.0, top - high);
        vec2 aside = vec2(-round.y, round.x);
        float wander = (cloudy(vec3(round * 30.0, high * 60.0)) - 0.5) * 0.05;
        float s1 = crest(round + aside * (down * 0.9 + wander), 9.0 + n * 3.0, 2.0 + n * 9.0);
        float s2 = crest(round - aside * (down * 0.9 - wander), 9.0 + n * 3.0, 2.0 + n * 9.0);
        float lit = smoothstep(-0.05, 0.09, s1 - s2 + 0.02);
        vec3 rock = mix(vec3(0.42, 0.56, 0.74), vec3(0.94, 0.96, 0.99), lit);
        float haze = mix(0.85, 0.12, smoothstep(0.0, 0.05, high)) + 0.22 * (1.0 - n);
        c = mix(c, mix(rock, vec3(0.74, 0.85, 0.93), clamp(haze, 0.0, 1.0)), inside);
      }
      gl_FragColor = vec4(c, 1.0);
    }`, {});
  paint.render(renderer, target);
  paint.dispose();
  shared.heaven.value = target.texture;
  return { dispose: () => target.dispose() };
}
