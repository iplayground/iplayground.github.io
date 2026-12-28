// Geometry builders shared by the objects.
import * as THREE from '../vendor/three.module.min.js';

// Turns a profile of [radius, height, bevel] points around the y axis, with each corner rounded by its bevel.
export function turned(points, segments = 64) {
  const outline = [];
  points.forEach(([r, y, bevel = 0], i) => {
    const here = new THREE.Vector2(r, y);
    const before = points[i - 1];
    const after = points[i + 1];
    if (!bevel || !before || !after) {
      outline.push(here);
      return;
    }
    const toBefore = new THREE.Vector2(before[0], before[1]).sub(here);
    const toAfter = new THREE.Vector2(after[0], after[1]).sub(here);
    const a = here.clone().add(toBefore.setLength(Math.min(bevel, toBefore.length() * 0.49)));
    const b = here.clone().add(toAfter.setLength(Math.min(bevel, toAfter.length() * 0.49)));
    outline.push(...new THREE.QuadraticBezierCurve(a, here, b).getPoints(6));
  });
  return new THREE.LatheGeometry(outline, segments);
}

// A round bar along a curve; radius(t) gives its thickness from 0 to 1.
export function bar(curve, radius, segments = 48, sides = 14) {
  const geometry = new THREE.TubeGeometry(curve, segments, 1, sides, false);
  const position = geometry.attributes.position;
  const normal = geometry.attributes.normal;
  for (let i = 0; i <= segments; i++) {
    const r = radius(i / segments);
    for (let j = 0; j <= sides; j++) {
      const k = i * (sides + 1) + j;
      position.setXYZ(k,
        position.getX(k) + normal.getX(k) * (r - 1),
        position.getY(k) + normal.getY(k) * (r - 1),
        position.getZ(k) + normal.getZ(k) * (r - 1));
    }
  }
  return geometry;
}

export const line = (...points) => new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));

// Roughly how far a point is from an ellipsoid; negative inside.
export function ellipsoidDistance(p, r) {
  const a = Math.hypot(p.x / r.x, p.y / r.y, p.z / r.z);
  const b = Math.hypot(p.x / (r.x * r.x), p.y / (r.y * r.y), p.z / (r.z * r.z));
  return b < 1e-6 ? -Math.min(r.x, r.y, r.z) : (a * (a - 1)) / b;
}

// Wraps a mesh around a distance field by walking outwards from its centre in every direction.
export function blob(distance, across = 96, down = 64) {
  const geometry = new THREE.SphereGeometry(1, across, down);
  const position = geometry.attributes.position;
  const normal = geometry.attributes.normal;
  const u = new THREE.Vector3();
  const p = new THREE.Vector3();
  const q = new THREE.Vector3();
  const e = 0.002;
  for (let i = 0; i < position.count; i++) {
    u.fromBufferAttribute(position, i).normalize();
    let r = 0;
    for (let n = 0; n < 60; n++) {
      const d = distance(p.copy(u).multiplyScalar(r));
      if (d > -0.0004) break;
      r -= d * 0.92;
    }
    p.copy(u).multiplyScalar(r);
    position.setXYZ(i, p.x, p.y, p.z);
    const d = distance(p);
    u.set(distance(q.copy(p).setX(p.x + e)) - d, distance(q.copy(p).setY(p.y + e)) - d, distance(q.copy(p).setZ(p.z + e)) - d).normalize();
    normal.setXYZ(i, u.x, u.y, u.z);
  }
  geometry.computeBoundingSphere();
  return geometry;
}
