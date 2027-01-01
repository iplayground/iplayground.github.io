// Turns mouse and touch into hovering, tapping and dragging the objects.
import * as THREE from '../vendor/three.module.min.js';

const MOUSE_SLOP = 4;
const TOUCH_SLOP = 8;
const HOLD = 220; // ms after which a resting finger has picked something up

export function createInput({ canvas, camera, objects, wake, onPlay, onHover }) {
  const caster = new THREE.Raycaster();
  const targets = objects.flatMap((object) => object.proxies);
  const plane = new THREE.Plane();
  const facing = new THREE.Vector3(0, 0, 1);
  const spot = new THREE.Vector2();
  let hovered = null; // the object under the mouse
  let press = null; // a finger or button that went down on an object
  let mouse = null; // where to look for something to hover, on the next frame

  function aim(event) {
    const box = canvas.getBoundingClientRect();
    spot.set(((event.clientX - box.left) / box.width) * 2 - 1, 1 - ((event.clientY - box.top) / box.height) * 2);
    caster.setFromCamera(spot, camera);
    return caster.ray;
  }

  function pick(event) {
    const ray = aim(event).clone();
    const [first] = caster.intersectObjects(targets.filter((target) => target.userData.owner.group.visible), false);
    return first ? { object: first.object.userData.owner, proxy: first.object, point: first.point, ray } : null;
  }

  function hover(hit) {
    if (hovered && hovered !== hit?.object) hovered.hover(null);
    hovered = hit?.object ?? null;
    hovered?.hover(hit);
    canvas.style.cursor = hovered ? hovered.cursor(false) : '';
    onHover?.(hovered);
  }

  function grab() {
    press.dragging = true;
    clearTimeout(press.hold);
    canvas.style.cursor = press.hit.object.cursor(true);
    press.hit.object.grab(press.hit);
    onPlay?.();
    wake();
  }

  function letGo() {
    clearTimeout(press?.hold);
    if (press?.dragging) press.hit.object.release();
    press = null;
    wake();
  }

  const listeners = {
    pointerdown(event) {
      if (!event.isPrimary || event.button !== 0) return;
      const hit = pick(event);
      if (!hit) return;
      press = { hit, id: event.pointerId, x: event.clientX, y: event.clientY, touch: event.pointerType === 'touch', dragging: false };
      // A mouse may leave the canvas while it drags. A finger is left alone: the page may still want to scroll.
      if (!press.touch) canvas.setPointerCapture(event.pointerId);
      else if (hit.object.holds) press.hold = setTimeout(grab, HOLD);
    },
    pointermove(event) {
      if (!press) {
        if (event.pointerType !== 'touch') {
          mouse = event;
          wake();
        }
        return;
      }
      if (event.pointerId !== press.id) return;
      const dx = event.clientX - press.x;
      const dy = event.clientY - press.y;
      if (!press.dragging) {
        // Only a sideways finger plays; `touch-action: pan-y` gives the vertical ones to the page.
        if (press.touch ? Math.abs(dx) < TOUCH_SLOP || Math.abs(dx) < Math.abs(dy) : Math.hypot(dx, dy) < MOUSE_SLOP) return;
        grab();
      }
      const ray = aim(event);
      plane.setFromNormalAndCoplanarPoint(facing, press.hit.point);
      const to = ray.intersectPlane(plane, new THREE.Vector3());
      if (to) press.hit.object.drag({ ray, delta: to.sub(press.hit.point) });
      wake();
    },
    pointerup(event) {
      if (!press || event.pointerId !== press.id) return;
      const { hit, dragging, touch } = press;
      const still = Math.hypot(event.clientX - press.x, event.clientY - press.y) < TOUCH_SLOP;
      letGo();
      if (!dragging && still) {
        hit.object.tap(hit);
        onPlay?.();
      }
      if (!touch) mouse = event;
    },
    // The browser took the finger over to scroll the page.
    pointercancel(event) {
      if (press && event.pointerId === press.id) letGo();
    },
    pointerleave(event) {
      if (event.pointerType === 'touch' || press) return;
      mouse = null;
      hover(null);
      wake();
    },
  };
  listeners.touchmove = (event) => {
    // What a finger holds can go up and down as well, so the page has to stay.
    if (press?.dragging && event.cancelable) event.preventDefault();
  };
  listeners.contextmenu = (event) => {
    if (press?.touch) event.preventDefault(); // a long press is for picking up
  };
  for (const [name, listener] of Object.entries(listeners)) canvas.addEventListener(name, listener, { passive: false });

  return {
    // Once a frame is enough to look for what the mouse is over.
    update() {
      if (mouse && !press) hover(pick(mouse));
      mouse = null;
    },
    letGo,
    dispose() {
      for (const [name, listener] of Object.entries(listeners)) canvas.removeEventListener(name, listener);
      canvas.style.cursor = '';
    },
  };
}
