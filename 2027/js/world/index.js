// The 3D world behind the page: one renderer, one loop, the studio and the objects in it.
import * as THREE from '../vendor/three.module.min.js';
import { createFilm } from './film.js';
import { createInput } from './input.js';
import { SPHERES, createMaterials } from './materials.js';
import { createStudio } from './studio.js';
import { createPanel } from './objects/panel.js';
import { createPod } from './objects/pod.js';
import { createSpheres } from './objects/spheres.js';

// An object is { group, bounds, act(), hover(), grab(), drag(), release(), tap(), cursor(), update() }.
// Its key matches a button's data-object and its place in the studio's layouts.
const OBJECTS = { panel: createPanel, pod: createPod, spheres: createSpheres };

const MAX_RATIO = 2;
const SLOW_FRAME = 1000 / 50;

export async function createWorld(canvas, { lite, calm, onLost, onPlay, onLamps, onPlaces }) {
  // The picture is smoothed in its own target, so the canvas does not need to be.
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace; // the film step encodes and dithers
  renderer.autoClear = false;
  // A shader this device cannot build means the still, not a half-drawn studio.
  let broken = false;
  renderer.debug.onShaderError = () => { broken = true; };

  const shared = {
    flip: { value: 1 },
    mirror: { value: 0 },
    focus: { value: new THREE.Vector2(12, 0.08) },
    region: { value: new THREE.Vector4() },
    contact: { value: null },
    shade: { value: null },
    glow: { value: new THREE.Vector4() },
    glowTo: { value: new THREE.Vector2(0, 1) },
    door: { value: new THREE.Vector3() },
    balls: { value: Array.from({ length: SPHERES }, () => new THREE.Vector4()) },
  };
  const studio = createStudio({ renderer, shared, lite });
  const film = createFilm({ renderer, lite });
  const materials = createMaterials(shared);

  // Building the forms takes a moment, so the page gets a turn between them.
  const objects = {};
  for (const [name, create] of Object.entries(OBJECTS)) {
    const proxies = [];
    const object = create({
      materials,
      shared,
      lite,
      onChange: name === 'panel' ? onLamps : undefined,
      add(parent, geometry, material, shadow = true) {
        const mesh = new THREE.Mesh(geometry, material);
        parent.add(mesh);
        if (shadow) studio.cast(mesh);
        return mesh;
      },
      // An invisible, simpler shape that takes the pointer.
      proxy(parent, geometry) {
        const mesh = new THREE.Mesh(geometry);
        mesh.visible = false;
        parent.add(mesh);
        proxies.push(mesh);
        return mesh;
      },
    });
    proxies.forEach((mesh) => { mesh.userData.owner = object; });
    objects[name] = Object.assign(object, { name, proxies });
    studio.root.add(object.group);
    await new Promise((resolve) => setTimeout(resolve));
  }
  const list = Object.values(objects);

  let width = 0;
  let height = 0;
  let floorTop = 0;
  let ratio = 0;
  let ceiling = lite ? 1.75 : MAX_RATIO;
  let framed = null; // which layout the objects stand in
  let request = 0;
  let last = 0;
  let running = false;
  let dirty = true;
  let watching = true;
  let slow = 0;
  let timed = 0;
  let spent = 0;
  let before = null; // the pace and sharpness before the last cut

  const input = createInput({ canvas, camera: studio.camera, objects: list, wake, onPlay });

  function fit() {
    ratio = Math.min(window.devicePixelRatio || 1, ceiling);
    renderer.setPixelRatio(ratio);
    renderer.setSize(width, height, false);
    film.resize(canvas.width, canvas.height, ratio);
    studio.resizeReflection(canvas.width, canvas.height);
    const layout = studio.frame(width, height, floorTop);
    if (framed !== layout.places) {
      framed = layout.places;
      for (const object of list) {
        const { x, z, turn, size } = layout.places[object.name];
        object.group.position.set(x, 0, z);
        object.group.rotation.y = turn;
        object.group.scale.setScalar(size);
      }
    }
    list.forEach((object) => object.place?.(layout));
    studio.scene.updateMatrixWorld(true);
    onPlaces?.(Object.fromEntries(list.map((object) => [object.name, screenBox(object)])));
    dirty = true;
  }

  // The part of the screen an object takes up, for its keyboard button.
  function screenBox({ group, bounds, anchor }) {
    const box = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
    const corner = new THREE.Vector3();
    for (let i = 0; i < 8; i++) {
      corner.set(i & 1 ? bounds.max.x : bounds.min.x, i & 2 ? bounds.max.y : bounds.min.y, i & 4 ? bounds.max.z : bounds.min.z);
      const { x, y } = studio.toScreen(corner.applyMatrix4(group.matrixWorld));
      box.left = Math.min(box.left, x);
      box.right = Math.max(box.right, x);
      box.top = Math.min(box.top, y);
      box.bottom = Math.max(box.bottom, y);
    }
    if (anchor) box.anchor = studio.toScreen(corner.copy(anchor).applyMatrix4(group.matrixWorld));
    return box;
  }

  // Gives up sharpness, never smoothness.
  function watchSpeed(ms) {
    if (!watching || ms > 250) return; // a pause, not a slow frame
    timed += 1;
    spent += ms;
    if (ms > SLOW_FRAME) slow += 1;
    if (timed < 40) return;
    const pace = spent / timed;
    if (before && pace > before.pace * 0.92) {
      // Fewer pixels did not help, so something else sets the pace, such as a battery saver. Take them back.
      ceiling = before.ceiling;
      watching = false;
      fit();
    } else if (slow > 14 && ratio > 1) {
      before = { pace, ceiling };
      ceiling = Math.max(1, ratio * 0.8);
      fit();
    } else before = null;
    timed = slow = spent = 0;
  }

  function draw(dt) {
    input.update();
    let moving = false;
    for (const object of list) moving = object.update(dt, { calm }) || moving;
    studio.scene.updateMatrixWorld(true);
    studio.renderShadows();
    studio.renderReflection();
    renderer.setRenderTarget(film.picture);
    renderer.clear();
    renderer.render(studio.scene, studio.camera);
    film.render();
    return moving;
  }

  function tick(now) {
    request = 0;
    const elapsed = last ? now - last : 0;
    if (elapsed) watchSpeed(elapsed);
    last = now;
    dirty = false;
    if (draw(Math.min(0.05, elapsed / 1000 || 1 / 60)) || dirty) wake();
    else last = 0; // everything is at rest: no more frames until something happens
  }

  function wake() {
    dirty = true;
    if (running && !request) request = requestAnimationFrame(tick);
  }

  function stop() {
    running = false;
    cancelAnimationFrame(request);
    request = 0;
    last = 0;
  }

  const handleLost = (event) => {
    event.preventDefault();
    stop();
    onLost?.();
  };
  canvas.addEventListener('webglcontextlost', handleLost);

  return {
    objects,
    // Compiles everything and draws once, out of sight.
    async prepare() {
      renderer.setRenderTarget(film.picture);
      await renderer.compileAsync(studio.scene, studio.camera);
      draw(0);
      await new Promise((resolve) => setTimeout(resolve, 30));
      draw(0);
      if (broken) throw new Error('A shader did not compile.');
    },
    // The lamps come on: once, or at once.
    enter(immediate = false) {
      if (immediate) objects.panel.settle();
      else objects.panel.enter();
      wake();
    },
    start() {
      if (running) return;
      running = true;
      wake();
    },
    stop() {
      input.letGo();
      stop();
    },
    act(name) {
      objects[name].act();
      wake();
    },
    resetLamps() {
      objects.panel.reset();
      wake();
    },
    setCalm(value) {
      calm = value;
      wake();
    },
    // `top` is where the text begins: everything stands above it.
    resize(w, h, top) {
      if (!w || !h || (w === width && h === height && top === floorTop && ratio === Math.min(window.devicePixelRatio || 1, ceiling))) return;
      width = w;
      height = h;
      floorTop = top;
      fit();
      if (running) draw(0);
    },
    dispose() {
      stop();
      canvas.removeEventListener('webglcontextlost', handleLost);
      input.dispose();
      list.forEach((object) => object.dispose?.());
      studio.scene.traverse((node) => node.geometry?.dispose());
      materials.dispose();
      film.dispose();
      studio.dispose();
      if (!renderer.getContext().isContextLost()) renderer.forceContextLoss();
      renderer.dispose();
    },
  };
}
