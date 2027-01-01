// How everything in the studio takes light. There are no lamps in the scene: the shaders below know
// where the softboxes, the dark flags and the floor are, so metal and glass have something to show.
import * as THREE from '../vendor/three.module.min.js';
import { glsl as vault } from './vault.js';

export const SPHERES = 6;

const vertex = `
  uniform float flip;
  varying vec3 vWorld;
  varying vec3 vNormal;
  varying vec3 vLocal;
  varying vec3 vLocalNormal;
  varying vec2 vUv;
  varying vec4 vSeen; // where the point is on the screen, also for its reflection
  void main() {
    vUv = uv;
    vLocal = position;
    vLocalNormal = normal;
    vec4 world = modelMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * viewMatrix * world;
    // The floor reflection is drawn upside down, but it is lit the right way up.
    vWorld = world.xyz * vec3(1.0, flip, 1.0);
    vSeen = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
    vNormal = mat3(modelMatrix) * normal * vec3(1.0, flip, 1.0);
  }`;

export const look = `
  uniform float flip;
  uniform float mirror;
  uniform vec2 focus;       // where things are sharp, and how fast they soften behind that
  uniform vec4 region;      // the part of the floor that has shadows: left, back, 1 / width, 1 / depth
  uniform sampler2D contact;
  uniform sampler2D shade;
  uniform vec4 glow;        // light spilling from the pod: x, z, strength
  uniform vec2 glowTo;
  uniform vec3 door;        // where that light comes from
  uniform float sky;        // 0 in the studio, 1 in the open behind the pod's door
  uniform sampler2D heaven; // what that looks like all round, see sky.js

  const vec3 SKY = vec3(0.672, 0.753, 0.831);     // #D6E1EB
  const vec3 FLOOR = vec3(0.604, 0.701, 0.768);   // #CCDAE3
  const vec3 FAR = vec3(0.795, 0.862, 0.912);     // where floor and air become one
  const vec3 LIGHT = vec3(1.0, 0.995, 0.985);

  ${vault}

  // The open sky in direction d. r blurs it.
  vec3 heavenAt(vec3 d, float r) {
    vec2 uv = vec2(atan(d.x, -d.z) / 6.2831853 + 0.5, sqrt(asin(min(abs(d.y), 1.0)) / 1.5707963));
    return textureLod(heaven, uv, log2(max(1.0, r * 650.0))).rgb;
  }

  // The haze. It depends on direction alone, so floor and backdrop can meet without a line.
  vec3 hazeAt(vec3 d) {
    float up = d.y;
    vec3 c = mix(FAR, SKY, 1.0 - exp(-max(up, 0.0) * 5.5));
    return c * (1.0 - 0.045 * d.x);
  }
  vec3 air(vec3 d) { return sky > 0.5 ? heavenAt(d, 0.0) : hazeAt(d); }

  float box(vec3 d, vec3 n, vec3 u, vec2 size, float soft) {
    float f = dot(d, n);
    vec2 p = abs(vec2(dot(d, u), dot(d, cross(n, u))) / max(f, 0.001)) - size;
    vec2 e = 1.0 - smoothstep(-soft, soft, p);
    return e.x * e.y * step(0.001, f);
  }

  float shadowAt(vec2 at) {
    vec2 uv = (at - region.xy) * region.zw;
    vec2 edge = smoothstep(0.0, 0.04, uv) * (1.0 - smoothstep(0.96, 1.0, uv));
    vec3 far = texture2D(shade, uv).gba;
    float near = texture2D(contact, uv).r;
    float thrown = 1.0 - (1.0 - near * 0.62) * (1.0 - far.x * 0.68) * (1.0 - far.y * 0.70);
    return (1.0 - (1.0 - thrown) * (1.0 - far.z * 0.85)) * edge.x * edge.y;
  }

  // Under the sky the floor is a mirror; this is its own pale colour, with broad bands of sunlight across it.
  vec3 iceAt(vec2 at, float dist) {
    float across = dot(at, vec2(0.36, 0.93));
    float sun = smoothstep(-13.0, -12.4, across) * (1.0 - smoothstep(-8.6, -7.8, across)) * smoothstep(-5.0, 6.0, at.x);
    sun += 0.8 * smoothstep(-22.0, -21.0, across) * (1.0 - smoothstep(-17.0, -16.0, across)) * smoothstep(-10.0, 3.0, at.x);
    vec3 c = mix(vec3(0.47, 0.55, 0.69), vec3(1.15, 1.08, 1.0), clamp(sun, 0.0, 1.0) * 0.8);
    return mix(c, vec3(0.74, 0.85, 0.93), 1.0 - exp(-dist / 60.0));
  }

  vec3 satinAt(vec2 at, float dist) {
    vec3 c = mix(FLOOR, FAR, 1.0 - exp(-max(dist - 4.0, 0.0) / 15.0));
    vec2 to = at - glow.xy;
    float ahead = dot(to, glowTo);
    float aside = dot(to, vec2(-glowTo.y, glowTo.x));
    float pool = exp(-pow(aside / (0.75 + 0.28 * max(ahead, 0.0)), 2.0)) * smoothstep(-0.5, 0.9, ahead) * exp(-max(ahead, 0.0) / 2.4);
    float s = shadowAt(at) * (1.0 - 0.5 * pool * glow.z);
    c *= mix(vec3(1.0), vec3(0.42, 0.485, 0.55), s);
    return c + pool * glow.z * vec3(0.80, 0.70, 0.56);
  }
  vec3 floorAt(vec2 at, float dist) { return sky > 0.5 ? iceAt(at, dist) : satinAt(at, dist); }

  // What is seen from p in direction d. r blurs it, from a mirror (0) to satin (0.5).
  // What is made of STEEL looks as it does in the studio wherever it stands, so that it stays silver under the sky.
  vec3 around(vec3 p, vec3 d, float r) {
    #ifndef STEEL
    if (sky > 0.5) {
      vec3 c = heavenAt(d, r);
      c += LIGHT * 2.2 / (1.0 + r * 9.0) * box(d, normalize(vec3(0.62, 0.62, 0.48)), normalize(vec3(-0.48, 0.0, 0.62)), vec2(0.10, 0.10), 0.09 + r);
      float down = smoothstep(0.004 + r * 0.5, -0.004 - r * 0.5, d.y);
      if (down > 0.0) {
        float t = max(p.y, 0.0) / max(-d.y, 0.02);
        vec3 ground = iceAt(p.xz + d.xz * t, t);
        // The mirror floor shows the sky again, a little darker.
        c = mix(c, mix(ground, heavenAt(d, r + 0.01) * 0.92, 0.34 + 0.4 * pow(1.0 - min(1.0, -d.y), 4.0)), down);
      }
      return c;
    }
    #endif
    float s = 0.025 + r;
    vec3 c = hazeAt(d);
    // The open side of the stage, behind the camera, is dark.
    float open = smoothstep(-0.30 - s, 0.42 + s, d.z) * (1.0 - smoothstep(0.62 - s, 0.8 + s, d.y));
    vec3 depth = mix(vec3(0.20, 0.24, 0.28), vec3(0.03, 0.04, 0.05), smoothstep(0.0, 0.42, d.y));
    c = mix(c, depth, open * 0.96);
    // A dark flag either side of the set.
    c *= 1.0 - 0.9 * box(d, normalize(vec3(0.95, 0.12, -0.28)), normalize(vec3(0.28, 0.0, 0.95)), vec2(0.13, 1.2), s);
    c *= 1.0 - 0.82 * box(d, normalize(vec3(-0.93, 0.1, -0.36)), normalize(vec3(-0.36, 0.0, 0.93)), vec2(0.07, 1.0), s);
    c *= 1.0 - 0.6 * box(d, normalize(vec3(0.1, 0.62, -0.78)), vec3(1.0, 0.0, 0.0), vec2(1.6, 0.05), s);
    // Silk overhead, the tall key light on the left, and a narrow strip on the right.
    float power = 1.0 / (1.0 + r * 1.6);
    c += LIGHT * power * 0.95 * box(d, vec3(0.0, 1.0, 0.0), vec3(1.0, 0.0, 0.0), vec2(1.1, 0.75), s);
    c += LIGHT * power * 3.4 * box(d, normalize(vec3(-0.80, 0.34, 0.50)), normalize(vec3(0.50, 0.0, 0.80)), vec2(0.30, 0.52), s);
    c += LIGHT * power * 1.5 * box(d, normalize(vec3(0.74, 0.30, 0.60)), normalize(vec3(-0.60, 0.0, 0.74)), vec2(0.07, 0.62), s);
    float down = smoothstep(0.02 + r * 0.5, -0.02 - r * 0.5, d.y);
    if (down > 0.0) {
      float t = max(p.y, 0.0) / max(-d.y, 0.03);
      vec3 ground = satinAt(p.xz + d.xz * t, length(p.xz + d.xz * t));
      // The lit floor ends a little way behind the camera.
      ground *= mix(1.0, 0.22, smoothstep(-6.0, 9.0, p.z + d.z * t));
      c = mix(c, mix(ground, hazeAt(d), (1.0 - exp(-t / 30.0)) * (1.0 - open)), down);
    }
    return c;
  }

  // Soft light from the left on a matt surface, with the pale floor bouncing back up.
  vec3 matt(vec3 n, vec3 p) {
    float key = max(0.0, dot(n, normalize(vec3(-0.78, 0.55, 0.42))) * 0.72 + 0.28);
    float sky = n.y * 0.5 + 0.5;
    float near = mix(0.62, 1.0, smoothstep(0.0, 0.35, p.y));
    vec3 to = door - p;
    vec3 warm = vec3(1.0, 0.93, 0.82) * glow.z * max(0.0, dot(n, normalize(to)) * 0.8 + 0.2) * 0.42 / (0.35 + dot(to, to));
    return (vec3(1.0) * key * 0.72 + mix(vec3(0.27, 0.32, 0.36), vec3(0.42, 0.47, 0.51), sky)) * near + warm;
  }

  // Distance: paler, and in alpha how far out of focus. In the floor reflection, alpha is how much is left of it.
  vec4 seen(vec3 c, vec3 p, vec3 eye) {
    vec3 to = p - eye;
    float dist = length(to);
    // Held back a little, or bright edges would come out jagged.
    c = min(c, 2.4);
    if (sky > 0.5) {
      c = mix(c, vec3(0.74, 0.85, 0.93), 1.0 - exp(-pow(dist / 85.0, 1.5)));
      if (mirror > 0.5) return vec4(min(c, 1.05), 1.0);
      return vec4(c, clamp((dist - 24.0) * 0.006, 0.0, 0.16));
    }
    c = mix(c, air(to / dist), 1.0 - exp(-pow(dist / 38.0, 2.0)));
    if (mirror > 0.5) {
      float left = exp(-p.y * 1.15);
      return vec4(c * left, left);
    }
    return vec4(c, clamp((dist - focus.x) * focus.y, 0.0, 1.0));
  }`;

const head = `
  ${look}
  varying vec3 vWorld;
  varying vec3 vNormal;
  varying vec3 vLocal;
  varying vec3 vLocalNormal;
  varying vec2 vUv;
  varying vec4 vSeen;`;

const start = `
  vec3 eye = cameraPosition * vec3(1.0, flip, 1.0);
  vec3 v = normalize(vWorld - eye);
  vec3 n = normalize(vNormal);
  float facing = clamp(-dot(v, n), 0.0, 1.0);
  float rim = pow(1.0 - facing, 5.0);
  // Tight curves blur what they mirror, which keeps thin bright lines from crawling.
  float curl = min(0.5, length(fwidth(n)) * 0.7);`;

export function createMaterials(shared) {
  const made = [];
  const maker = (light) => (fragment, { uniforms = {}, declare = '', ...options } = {}) => {
    const material = new THREE.ShaderMaterial({
      uniforms: { ...shared, ...uniforms },
      vertexShader: vertex,
      fragmentShader: `${light}${head}\n${declare}\nvoid main() {\n${start}\n${fragment}\n}`,
      ...options,
    });
    made.push(material);
    return material;
  };
  // Premultiplied, and leaves the focus in alpha alone.
  const clear = {
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneFactor,
  };

  const kit = (make) => ({
    make,
    clear,

    metal: ({ tint = 0xf2f6f9, rough = 0.03 } = {}) => make(`
      vec3 c = around(vWorld, reflect(v, n), rough + curl) * mix(tint, vec3(1.0), rim);
      gl_FragColor = seen(c, vWorld, eye);`,
    { declare: 'uniform vec3 tint; uniform float rough;', uniforms: { tint: { value: new THREE.Color(tint) }, rough: { value: rough } } }),

    // Lacquer, rubber and moulded plastic: a colour with a coat over it.
    coat: ({ color, gloss = 0.5, rough = 0.12, side = THREE.FrontSide }) => make(`
      n = gl_FrontFacing ? n : -n;
      vec3 c = color * matt(n, vWorld);
      c += around(vWorld, reflect(v, n), rough) * (0.04 + 0.5 * pow(1.0 - clamp(-dot(v, n), 0.0, 1.0), 4.0)) * gloss;
      gl_FragColor = seen(c, vWorld, eye);`,
    { side, declare: 'uniform vec3 color; uniform float gloss; uniform float rough;', uniforms: { color: { value: new THREE.Color(color) }, gloss: { value: gloss }, rough: { value: rough } } }),

    // Pearl: a pale body under a film whose colour turns with the angle, kept to blue, silver and faint warmth.
    // `cut` removes a round window: axis and radius, measured from `middle`.
    pearl: ({ cut = null } = {}) => make(`
      ${cut ? `
      vec3 from = vLocal - middle;
      float along = dot(from, axis);
      if (along > 0.0 && length(from - axis * along) < opening) discard;` : ''}
      float phase = facing * 1.25 + n.y * 0.42 + 0.10 * sin(vLocal.x * 1.7 + vLocal.y * 2.3) + 0.07 * sin(vLocal.z * 2.9 - vLocal.y * 1.1);
      float wave = 0.5 + 0.5 * cos(6.2832 * phase);
      float slow = 0.5 + 0.5 * cos(6.2832 * (phase * 0.53 + 0.2));
      vec3 film = mix(vec3(0.55, 0.685, 0.865), vec3(0.86, 0.89, 0.92), wave);
      film = mix(film, vec3(1.0, 0.885, 0.80), slow * slow * 0.72);
      vec3 c = film * matt(n, vWorld) * 0.80;
      vec3 d = reflect(v, n);
      c = mix(c, around(vWorld, d, 0.55) * film, 0.30);
      c = mix(c, around(vWorld, d, 0.05), 0.07 + 0.75 * rim);
      gl_FragColor = seen(c, vWorld, eye);`,
    cut ? { declare: 'uniform vec3 middle; uniform vec3 axis; uniform float opening;', uniforms: { middle: { value: cut.middle }, axis: { value: cut.axis }, opening: { value: cut.radius } } } : {}),
  });

  return {
    ...kit(maker('')),
    steel: kit(maker('#define STEEL\n')), // the same ones, always in the light of the studio
    dispose: () => made.forEach((material) => material.dispose()),
  };
}
