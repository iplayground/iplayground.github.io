// The last step before the screen: distant things go slightly soft, bright things glow, and the light is
// brought into range and dithered so that the long pale gradients never band.
import * as THREE from '../vendor/three.module.min.js';
import { createPass } from './studio.js';

export function createFilm({ renderer, lite }) {
  const half = { type: THREE.HalfFloatType, depthBuffer: false };
  const picture = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 });
  const glow = [0, 1, 2, 3].map(() => new THREE.WebGLRenderTarget(4, 4, half));

  const bright = createPass(`
    uniform sampler2D map;
    uniform vec2 texel;
    varying vec2 vUv;
    void main() {
      vec3 sum = vec3(0.0);
      for (int x = 0; x < 2; x++) for (int y = 0; y < 2; y++) {
        vec3 c = texture2D(map, vUv + (vec2(float(x), float(y)) * 2.0 - 1.0) * texel).rgb;
        sum += min(max(c - 1.05, 0.0), 3.0);
      }
      gl_FragColor = vec4(sum * 0.25, 1.0);
    }`, { map: { value: null }, texel: { value: new THREE.Vector2() } });
  const spread = createPass(`
    uniform sampler2D map;
    uniform vec2 texel;
    varying vec2 vUv;
    void main() {
      vec3 sum = vec3(0.0);
      float total = 0.0;
      for (int i = -6; i <= 6; i++) {
        float w = exp(-float(i * i) / 13.0);
        sum += texture2D(map, vUv + texel * float(i)).rgb * w;
        total += w;
      }
      gl_FragColor = vec4(sum / total, 1.0);
    }`, { map: { value: null }, texel: { value: new THREE.Vector2() } });
  const print = createPass(`
    uniform sampler2D map;
    uniform sampler2D small;
    uniform sampler2D large;
    uniform vec2 texel;
    uniform float blur;
    varying vec2 vUv;
    void main() {
      vec4 here = texture2D(map, vUv);
      vec3 sum = here.rgb;
      float total = 1.0;
      // Only what lies behind the focus spreads, so sharp edges in front stay clean.
      if (blur * here.a > 0.35) {
        for (int i = 1; i <= TAPS; i++) {
          float r = sqrt(float(i) / float(TAPS));
          float t = float(i) * 2.39996;
          vec4 c = texture2D(map, vUv + vec2(cos(t), sin(t)) * r * blur * here.a * texel);
          float w = smoothstep(0.0, 0.25, c.a);
          sum += c.rgb * w;
          total += w;
        }
      }
      vec3 c = sum / total;
      c += texture2D(small, vUv).rgb * 0.22 + texture2D(large, vUv).rgb * 0.30;
      // A soft shoulder instead of a hard clip.
      c = mix(c, 1.0 - 0.24 * exp(-(c - 0.76) / 0.24), step(0.76, c));
      vec3 s = mix(c * 12.92, 1.055 * pow(max(c, 0.0), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
      vec2 q = gl_FragCoord.xy;
      float a = fract(52.9829189 * fract(dot(q, vec2(0.06711056, 0.00583715))));
      float b = fract(52.9829189 * fract(dot(q + 47.3, vec2(0.00583715, 0.06711056))));
      gl_FragColor = vec4(s + (a + b - 1.0) / 255.0, 1.0);
    }`.replaceAll('TAPS', lite ? '9' : '13'), {
    map: { value: picture.texture }, small: { value: glow[1].texture }, large: { value: glow[3].texture },
    texel: { value: new THREE.Vector2() }, blur: { value: 1 },
  });

  function soften(from, by, to) {
    spread.uniforms.map.value = from.texture;
    spread.uniforms.texel.value.set(1 / from.width, 0);
    spread.render(renderer, by);
    spread.uniforms.map.value = by.texture;
    spread.uniforms.texel.value.set(0, 1 / by.height);
    spread.render(renderer, to);
  }

  return {
    picture,
    resize(w, h, ratio) {
      picture.setSize(w, h);
      // The glow is sized to the picture, not to the pixels.
      const cw = Math.ceil(w / ratio);
      const ch = Math.ceil(h / ratio);
      glow[0].setSize(cw >> 1, ch >> 1);
      glow[1].setSize(cw >> 1, ch >> 1);
      glow[2].setSize(cw >> 3, ch >> 3);
      glow[3].setSize(cw >> 3, ch >> 3);
      print.uniforms.texel.value.set(1 / w, 1 / h);
      print.uniforms.blur.value = Math.min(4.2, ch / 230) * ratio;
    },
    render() {
      bright.uniforms.map.value = picture.texture;
      bright.uniforms.texel.value.set(0.5 / glow[1].width, 0.5 / glow[1].height);
      bright.render(renderer, glow[1]);
      soften(glow[1], glow[0], glow[1]);
      soften(glow[1], glow[2], glow[3]);
      print.render(renderer, null);
    },
    dispose() {
      picture.dispose();
      glow.forEach((target) => target.dispose());
      [bright, spread, print].forEach((pass) => pass.dispose());
    },
  };
}
