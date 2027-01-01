// The 3D world behind the page: one renderer, one loop, and two places: the open sky with the objects, and the studio
// behind the pod's door.
import * as THREE from '../vendor/three.module.min.js';
import { createFilm } from './film.js';
import { createInput } from './input.js';
import { SPHERES, createMaterials } from './materials.js';
import { createArches, paintSky } from './sky.js';
import { BACK, INSIDE, MIRROR, POD, createStudio, inStudio } from './studio.js';
import { createMirror } from './objects/mirror.js';
import { createPanel } from './objects/panel.js';
import { createPod } from './objects/pod.js';
import { createSpheres } from './objects/spheres.js';

// An object is { group, bounds, act(), hover(), grab(), drag(), release(), tap(), cursor(), update() }.
// Its key matches a button's data-object and its place in the studio's layouts.
const OBJECTS = { panel: createPanel, pod: createPod, spheres: createSpheres, mirror: createMirror };

const SILVER = ['pod', 'spheres']; // these keep the light of the studio under the sky as well

const MAX_RATIO = 2;
const SLOW_FRAME = 1000 / 50;

// Places along the camera's way where something happens by itself.
const LANDING = BACK + 0.14; // the spheres come down once the camera is back under the sky
const PAST = MIRROR + 2;

export async function createWorld(canvas, { lite, calm, onLost, onPlay, onLamps, onMirror, onPlaces }) {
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
    sky: { value: 0 },
    heaven: { value: null },
    beyond: { value: null },
    opening: { value: new THREE.Vector3() }, // 1 / width, 1 / height, and how far the pod's room has opened onto the studio
    balls: { value: Array.from({ length: SPHERES }, () => new THREE.Vector4()) },
  };
  const studio = createStudio({ renderer, shared, lite });
  const film = createFilm({ renderer, lite });
  const materials = createMaterials(shared);
  const heaven = paintSky({ renderer, shared, lite });

  function mirrorChanged(what) {
    report();
    onMirror?.(what);
  }

  // Building the forms takes a moment, so the page gets a turn between them.
  const objects = {};
  for (const [name, create] of Object.entries(OBJECTS)) {
    const proxies = [];
    const object = create({
      materials: SILVER.includes(name) ? materials.steel : materials,
      shared,
      lite,
      onChange: { panel: onLamps, mirror: mirrorChanged }[name],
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
  const arches = createArches({
    materials,
    lite,
    add(parent, geometry, material) {
      const mesh = new THREE.Mesh(geometry, material);
      parent.add(mesh);
      return mesh;
    },
  });
  studio.root.add(arches);
  studio.setOpenings(objects.pod.entry, objects.mirror);

  function show(sky) {
    shared.sky.value = sky ? 1 : 0;
    arches.visible = sky;
    for (const object of list) object.group.visible = object === objects.mirror ? !sky && object.isUp() : sky || object === objects.panel;
  }

  let width = 0;
  let height = 0;
  let lines = []; // where the text of each part of the page begins
  let columns = []; // where the years stand, across the screen
  let at = 0; // the camera's place along its stops
  let heading = 0; // where the page wants it
  let seenAt = -1;
  let ratio = 0;
  let ceiling = lite ? 1.75 : MAX_RATIO;
  let layRow = 0;
  let inRow = false;
  let aloft = false;
  let visited = false;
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
    const layout = studio.frame(width, height, lines);
    studio.look(at);
    if (framed !== layout.places) {
      framed = layout.places;
      for (const object of list) {
        const { x, z, turn, size } = layout.places[object.name];
        object.group.position.set(x, 0, z);
        object.group.rotation.y = turn;
        object.group.scale.setScalar(size);
      }
    }
    arches.position.set(layout.arches.x, 0, layout.arches.z);
    arches.scale.setScalar(layout.arches.size);
    list.forEach((object) => object.place?.(layout));
    studio.scene.updateMatrixWorld(true);
    layRow = layout.row;
    if (inRow) line();
    seenAt = -1;
    dirty = true;
  }

  // The spheres line up over the years, and later roll home again.
  function line() {
    objects.spheres.gather(columns.map((x) => studio.floorUnder(PAST, x, layRow)));
  }

  const report = () => onPlaces?.(Object.fromEntries(list.map((object) => [object.name, screenBox(object)])));

  // Follows the page, softly enough to hide the steps of a mouse wheel.
  function travel(dt) {
    const gap = heading - at;
    at = Math.abs(gap) < 0.0004 ? heading : at + gap * (1 - Math.exp(-dt * 7));
    if (at === seenAt) return false;
    const jump = Math.abs(at - seenAt) > 0.5;
    seenAt = at;
    objects.mirror.approach((at - MIRROR) / (BACK - MIRROR));
    show(!inStudio(at));
    studio.look(at);
    // They wait above until the camera is through the mirror. Before the pod they are simply there.
    const high = at > POD + 0.12 && at < LANDING;
    if (high !== aloft || jump) {
      objects.spheres.hang(high, jump || at < MIRROR);
      aloft = high;
    }
    const row = at > PAST - 0.45 && at < PAST + 0.4;
    if (row !== inRow) {
      inRow = row;
      if (row) line();
      else objects.spheres.scatter();
    }
    const visiting = at > POD - 0.3 && at < INSIDE + 0.1;
    if (visiting !== visited) {
      visited = visiting;
      if (objects.pod.isOpen() !== visiting) objects.pod.act();
      onPlay?.();
    }
    // Nobody walks into a closed door, or backs out through one.
    if (visiting && at > POD + 0.1) {
      const shut = !objects.pod.isOpen();
      if (at > POD + 0.3) objects.pod.clearWay();
      else if (shut) objects.pod.act();
      if (shut) onPlay?.();
    }
    report();
    return at !== heading;
  }

  // The part of the screen an object takes up, for its keyboard button. Null if it is out of sight.
  function screenBox({ group, bounds, anchor }) {
    if (!group.visible) return null;
    const box = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
    const corner = new THREE.Vector3();
    for (let i = 0; i < 8; i++) {
      corner.set(i & 1 ? bounds.max.x : bounds.min.x, i & 2 ? bounds.max.y : bounds.min.y, i & 4 ? bounds.max.z : bounds.min.z);
      const point = studio.toScreen(corner.applyMatrix4(group.matrixWorld));
      if (!point) continue;
      const { x, y } = point;
      box.left = Math.min(box.left, x);
      box.right = Math.max(box.right, x);
      box.top = Math.min(box.top, y);
      box.bottom = Math.max(box.bottom, y);
    }
    if (!(Math.min(box.right, width) - Math.max(box.left, 0) > 44 && Math.min(box.bottom, height) - Math.max(box.top, 0) > 44)) return null;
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
    let moving = travel(dt);
    input.update();
    for (const object of list) moving = object.update(dt, { calm }) || moving;
    studio.scene.updateMatrixWorld(true);
    const sky = !inStudio(at);
    show(sky);
    const gate = studio.gate(at);
    shared.opening.value.set(1 / canvas.width, 1 / canvas.height, gate?.open ?? 0);
    if (gate) {
      show(!sky);
      studio.look(at, sky);
      studio.renderShadows();
      studio.renderBeyond(gate);
      show(sky);
      studio.look(at, !sky);
    }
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
      // Once through the door as well, so that nothing has to be made ready on the way.
      const [here, wanted] = [at, heading];
      for (const stop of [POD + 0.4, MIRROR, MIRROR + 0.3, MIRROR + 1, here]) {
        at = heading = stop;
        draw(0);
      }
      heading = wanted;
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
    // Whether the way through the mirror is open to somebody who has not touched it.
    setFree(value) {
      objects.mirror.setFree(value);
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
    // Where the page is, counted in camera stops. `now` cuts there.
    go(stop, now = false) {
      heading = stop;
      if (now) at = stop;
      wake();
    },
    // The camera's way through the mirror in metres, and the stop at which the open sky takes over.
    metres: studio.metres,
    back: BACK,
    // How many of the pod's steps have been reached.
    climb(count) {
      objects.pod.climb(count);
      wake();
    },
    // Raises the sphere over a year, or none.
    raise(year) {
      objects.spheres.raise(year);
      wake();
    },
    // `tops` is where each part's text begins: things stand above it. `years` is where the years are, across the screen.
    resize(w, h, tops, years) {
      const same = (a, b) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) < 0.5);
      if (!w || !h || (w === width && h === height && same(tops, lines) && same(years, columns) && ratio === Math.min(window.devicePixelRatio || 1, ceiling))) return false;
      width = w;
      height = h;
      lines = tops;
      columns = years;
      fit();
      if (running) draw(0);
      return true;
    },
    dispose() {
      stop();
      canvas.removeEventListener('webglcontextlost', handleLost);
      input.dispose();
      list.forEach((object) => object.dispose?.());
      studio.scene.traverse((node) => node.geometry?.dispose());
      materials.dispose();
      heaven.dispose();
      film.dispose();
      studio.dispose();
      if (!renderer.getContext().isContextLost()) renderer.forceContextLoss();
      renderer.dispose();
    },
  };
}
