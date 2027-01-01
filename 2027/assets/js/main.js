const LANG_KEY = 'iplayground-lang';
const CALM_KEY = 'iplayground-calm';
const root = document.documentElement;
const stage = document.getElementById('stage');
const main = document.getElementById('main');
const parts = [...document.querySelectorAll('[data-stop]')];
const NEXT = parts.findIndex(({ id }) => id === 'next');
const plan = [...document.getElementById('plan').children];
const years = [...document.querySelectorAll('#years a')];
const intro = document.getElementById('intro');
const layers = [...document.querySelectorAll('.things')]; // the objects' buttons
const resetButton = document.getElementById('reset');
const pauseButton = document.getElementById('pause');
const langButton = document.getElementById('lang');
const thing = (name) => document.querySelector(`[data-object="${name}"]`);

// In private mode choices just last for this visit.
const remember = (key, value) => { try { localStorage.setItem(key, value); } catch { /* not kept */ } };
const recall = (key) => { try { return localStorage.getItem(key); } catch { return null; } };

/* ---------- language ---------- */

function applyLanguage(strings, lang) {
  const text = (key) => strings[key]?.[lang] ?? strings[key]?.zh ?? '';
  root.lang = lang === 'en' ? 'en' : 'zh-Hant';
  document.querySelectorAll('[data-i18n]').forEach((node) => {
    node.textContent = text(node.dataset.i18n);
  });
  document.querySelectorAll('[data-i18n-label]').forEach((node) => {
    node.setAttribute('aria-label', text(node.dataset.i18nLabel));
  });
  document.querySelector('meta[name="description"]').content = text('meta_description');
  langButton.lang = lang === 'en' ? 'zh-Hant' : 'en';
}

async function setUpLanguage() {
  const response = await fetch(new URL('../data/i18n.json', import.meta.url));
  if (!response.ok) throw new Error(`i18n.json: ${response.status}`);
  const strings = await response.json();
  let lang = recall(LANG_KEY) === 'en' ? 'en' : 'zh';
  if (lang === 'en') applyLanguage(strings, lang);
  langButton.hidden = false;
  langButton.addEventListener('click', () => {
    lang = lang === 'en' ? 'zh' : 'en';
    applyLanguage(strings, lang);
    remember(LANG_KEY, lang);
  });
}

// The Chinese page is already in the markup, so without the strings only the toggle is missing.
setUpLanguage().catch((error) => console.warn('Language toggle unavailable.', error));

/* ---------- the studio ---------- */

const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const PATIENCE = 3000; // ms before the still stands in for a studio that is slow to load

let world = null;
let canvas = document.getElementById('space');
let loading = false;
let gaveUp = !supportsWebGL();
let stageVisible = true;
let calm = recall(CALM_KEY) === '1';

const wantsStudio = () => !gaveUp && !reduced.matches && !navigator.connection?.saveData;

function supportsWebGL() {
  try {
    const probe = document.createElement('canvas').getContext('webgl2');
    probe?.getExtension('WEBGL_lose_context')?.loseContext();
    return Boolean(probe);
  } catch {
    return false;
  }
}

function measure() {
  if (!world) return;
  const width = stage.clientWidth;
  const height = stage.clientHeight;
  const gap = Math.min(36, height * 0.035);
  // Where each text begins when its part is on the screen.
  const tops = parts.map((part) => {
    const text = part.querySelector('.text, .intro');
    if (!text) return height;
    return Math.max(120, text.getBoundingClientRect().top - part.getBoundingClientRect().top - gap);
  });
  const across = years.map((year) => {
    const box = year.getBoundingClientRect();
    return (box.left + box.right) / 2;
  });
  if (sealed) seal(true);
  // Only a new framing needs a cut; otherwise the camera just goes on.
  follow(world.resize(width, height, tops, across));
}

/* ---------- scrolling ---------- */

const ease = (t) => t * t * t * (t * (t * 6 - 15) + 10);
const glide = (t) => t * t * (3 - 2 * t);
const clamp = (v) => Math.min(1, Math.max(0, v));

// Where the page is, or would be `further` down, counted in parts. The camera rests while a part is being read and
// travels in between.
function whereabouts(further = 0) {
  const screen = window.innerHeight;
  const slack = screen * 0.12;
  const boxes = parts.map((part) => part.getBoundingClientRect());
  for (let i = 0; i < boxes.length - 1; i++) {
    const leaves = screen - slack - boxes[i].bottom + further; // positive once this part has been read
    const arrives = boxes[i + 1].top - slack - further; // negative once the next one is here
    if (arrives <= 0) continue;
    // The ways through the pod and the mirror are long, and go at a steadier pace.
    const pace = ['mirror', 'join'].includes(parts[i + 1].id) ? glide : ease;
    return leaves <= 0 ? i : i + pace(leaves / (leaves + arrives));
  }
  return boxes.length - 1;
}

let place = 0;
function follow(now = false) {
  if (!root.classList.contains('studio')) return;
  place = whereabouts();
  // Text gives way while the camera is on the move, and before it runs up over the objects.
  parts.forEach((part, i) => {
    const gone = i < parts.length - 1 ? 1 - part.getBoundingClientRect().bottom / window.innerHeight : 0;
    // The mirror's hint is there from where the studio begins, like the mirror itself.
    const away = i === MIRROR && place < i ? clamp((i - 0.45 - place) / 0.05) : clamp((Math.abs(place - i) - 0.1) / 0.25);
    const here = 1 - Math.max(away, clamp((gone - 0.08) / 0.2));
    part.style.setProperty('--here', here.toFixed(3));
  });
  const line = window.innerHeight * 0.78;
  const reached = Math.abs(place - NEXT) < 0.4 ? plan.filter((item) => item.getBoundingClientRect().top < line).length : 0;
  plan.forEach((item, i) => item.classList.toggle('reached', i < reached));
  if (!world) return;
  world.climb(reached);
  world.go(place, now === true);
  sealBehind();
}

window.addEventListener('scroll', () => follow(), { passive: true });
// Tabbing into a part that is still on its way brings it all the way in.
main.addEventListener('focusin', (event) => {
  const i = parts.indexOf(event.target.closest('[data-stop]'));
  if (i > 0 && Math.abs(place - i) > 0.1 && event.target.matches(':focus-visible')) parts[i].scrollIntoView();
});

/* ---------- the mirror, which is a door ---------- */

// Until it is touched the page ends at the mirror. Links to what lies behind it open it as well.
const mirror = document.getElementById('mirror');
const MIRROR = parts.indexOf(mirror);
const behind = (id) => parts.findIndex((part) => part.id === id) > MIRROR;
let sealed = false;
let keyed = false; // by its button, so the focus has to go along
let touched = false; // it opens once, and then it stays open
let through = true; // whether the visitor has been on the other side since a link opened it
const hint = document.getElementById('hint');

function seal(on) {
  if (on) main.style.height = `${mirror.offsetTop + mirror.offsetHeight}px`; // may have changed since
  if (sealed === on) return;
  sealed = on;
  if (!on) main.style.height = '';
  world?.setFree(!on);
  root.classList.toggle('sealed', on);
}

function unseal() {
  through = false;
  seal(false);
}

// Opened by a link alone, it shuts again once somebody is in front of it. Only what is below the screen goes.
function sealBehind() {
  if (!world || sealed || ride || touched) return;
  if (place > MIRROR + 0.5) through = true;
  else if ((through || place < MIRROR - 0.25) && mirror.getBoundingClientRect().bottom >= window.innerHeight - 1) seal(true);
}

// The page scrolls by itself to what lies behind the mirror, unless the visitor does anything else.
const INPUTS = ['wheel', 'pointerdown', 'touchstart', 'keydown'];
let ride = null;

function endRide() {
  if (!ride) return;
  clearTimeout(ride.wait);
  cancelAnimationFrame(ride.frame);
  INPUTS.forEach((type) => window.removeEventListener(type, ride.stop, true));
  ride = null;
  sealBehind();
}

// From wherever the camera is it gathers speed until it is through the mirror, without the rest in front of it that the
// page has for reading, and then comes to a stop. Gives the time it takes and how far to scroll after each part of it.
const SLOWING = 2000; // ms
function throughMirror(way) {
  const find = (reached) => {
    let [low, high] = [0, way];
    for (let i = 0; i < 20; i++) {
      const middle = (low + high) / 2;
      if (reached(whereabouts(middle))) high = middle;
      else low = middle;
    }
    return high;
  };
  const back = find((stop) => stop >= world.back);
  const speed = (2 * (way - back)) / SLOWING; // px per ms, where the two halves meet
  const begin = world.metres(whereabouts());
  const far = world.metres(whereabouts(back - 1)) - begin;
  const pace = (world.metres(whereabouts(back - 1)) - world.metres(whereabouts(back - 5))) / 4; // metres per px
  const gathering = Math.max(0, (2 * far) / (pace * speed));
  return {
    time: gathering + SLOWING,
    scroll(ms) {
      if (ms >= gathering) return way - (way - back) * (1 - clamp((ms - gathering) / SLOWING)) ** 2;
      const wanted = begin + far * (ms / gathering) ** 2;
      // Counted from where the page is by now.
      const done = window.scrollY - ride.from;
      return done + find((stop) => world.metres(stop) >= wanted);
    },
  };
}

// Without a `time` it is the way through the mirror, and the camera keeps exactly to it.
function rideTo(part, { wait, time, focus }) {
  endRide();
  const stop = (event) => {
    if (event.repeat) return;
    if (!wait) through = true; // a link that was cut short has not opened anything
    endRide();
  };
  const mine = { stop, focus, frame: 0 };
  ride = mine;
  INPUTS.forEach((type) => window.addEventListener(type, stop, { capture: true, passive: true }));
  mine.wait = setTimeout(() => {
    const from = window.scrollY;
    const way = part.getBoundingClientRect().top;
    mine.from = from;
    const path = time ? { time, scroll: (ms) => way * glide(clamp(ms / time)) } : throughMirror(way);
    const began = performance.now();
    const step = (now) => {
      if (ride !== mine) return;
      const ms = Math.max(0, now - began);
      window.scrollTo({ top: from + path.scroll(ms), behavior: 'instant' });
      if (!time) follow(true);
      if (ms < path.time) mine.frame = requestAnimationFrame(step);
      else {
        endRide();
        // What was pressed is out of sight now, so the keyboard goes on from here.
        if (mine.focus) part.querySelector('h2').focus({ preventScroll: true });
      }
    };
    mine.frame = requestAnimationFrame(step);
  }, wait);
}

function mirrorChanged(what) {
  root.classList.toggle('mirror-ready', what === 'there' && !touched);
  if (what !== 'open') return;
  touched = true;
  unseal();
  rideTo(parts[MIRROR + 1], { wait: 500, focus: keyed });
}

document.addEventListener('click', (event) => {
  const id = event.target.closest('a[href^="#"]')?.hash.slice(1);
  if (!world || !id || !behind(id) || event.metaKey || event.ctrlKey || event.shiftKey) return;
  event.preventDefault();
  history.pushState(null, '', `#${id}`);
  unseal();
  rideTo(document.getElementById(id), { wait: 0, time: 2400, focus: event.detail === 0 });
});
// Back, forward and typed addresses go there at once.
window.addEventListener('hashchange', () => {
  const id = window.location.hash.slice(1);
  if (!sealed || !behind(id)) return;
  unseal();
  document.getElementById(id).scrollIntoView({ behavior: 'instant' });
});

years.forEach((year, i) => {
  const raise = (on) => () => world?.raise(on ? i : -1);
  year.addEventListener('pointerenter', raise(true));
  year.addEventListener('pointerleave', raise(false));
  year.addEventListener('focus', raise(true));
  year.addEventListener('blur', raise(false));
});

function syncRunning() {
  if (!world) return;
  if (stageVisible && !document.hidden) world.start();
  else world.stop();
}

// Lays each object's button over it.
function placeButtons(places) {
  for (const [name, box] of Object.entries(places)) {
    // Out of sight, out of the tab order.
    // The mirror stays in it while it is shut: it is the way on.
    thing(name).style.visibility = box || (name === 'mirror' && sealed) ? '' : 'hidden';
    if (!box) continue;
    const left = Math.max(6, box.left);
    const top = Math.max(6, box.top);
    Object.assign(thing(name).style, {
      left: `${left}px`,
      top: `${top}px`,
      width: `${Math.max(44, Math.min(stage.clientWidth - 6, box.right) - left)}px`,
      height: `${Math.max(44, box.bottom - top)}px`,
    });
  }
  if (places.mirror) {
    const { left, right, bottom } = places.mirror;
    hint.style.left = `${(left + right) / 2}px`;
    hint.style.top = `${Math.min(stage.clientHeight - 60, bottom + 6)}px`;
  }
  resetButton.style.visibility = places.panel ? '' : 'hidden';
  if (!places.panel) return;
  const { anchor } = places.panel;
  resetButton.style.left = `${anchor.x}px`;
  resetButton.style.top = `${anchor.y}px`;
}

function showPod() {
  if (world) thing('pod').setAttribute('aria-pressed', String(world.objects.pod.isOpen()));
}

function lampsChanged(changed) {
  if (!changed && document.activeElement === resetButton) thing('panel').focus({ preventScroll: true });
  resetButton.hidden = !changed;
}

function leaveStudio() {
  root.classList.remove('studio', 'live');
  world?.stop();
  endRide();
  seal(false);
  touched = false;
  root.classList.remove('mirror-ready');
  pauseButton.hidden = true;
  layers.forEach((layer) => { layer.hidden = true; });
  parts.forEach((part) => part.style.removeProperty('--here'));
  if (!world) return;
  world.dispose();
  world = null;
  // A canvas keeps its lost context, so a later start needs a new one.
  const fresh = canvas.cloneNode(false);
  canvas.replaceWith(fresh);
  canvas = fresh;
}

function giveUp() {
  gaveUp = true;
  leaveStudio();
}

async function enterStudio() {
  if (world || loading || !wantsStudio()) return;
  loading = true;
  root.classList.add('studio');
  follow();
  const late = setTimeout(() => root.classList.add('late'), PATIENCE);
  try {
    const { createWorld } = await import('./world/index.js');
    const lite = Math.min(window.innerWidth, window.innerHeight) < 700;
    world = await createWorld(canvas, { lite, calm, onLost: giveUp, onPlay: showPod, onLamps: lampsChanged, onMirror: mirrorChanged, onPlaces: placeButtons });
    measure();
    await world.prepare();
    if (!world || !wantsStudio()) {
      leaveStudio();
      return;
    }
    measure();
    follow(true);
    const stillShown = root.classList.contains('late');
    // The still already shows the lamps lit; otherwise they come on as the studio appears.
    if (stillShown) world.enter(true);
    syncRunning();
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (!world) return;
      root.classList.add('live');
      pauseButton.hidden = false;
      layers.forEach((layer) => { layer.hidden = false; });
      if (!stillShown) setTimeout(() => world?.enter(), 450);
    }));
  } catch (error) {
    giveUp();
    console.info('Showing the still image instead of the 3D studio.', error?.message ?? '');
  } finally {
    clearTimeout(late);
    loading = false;
  }
}

function setCalm(value) {
  calm = value;
  pauseButton.setAttribute('aria-pressed', String(calm));
  world?.setCalm(calm);
}

setCalm(calm);
pauseButton.addEventListener('click', () => {
  setCalm(!calm);
  remember(CALM_KEY, calm ? '1' : '0');
});
layers.forEach((layer) => layer.addEventListener('click', (event) => {
  const name = event.target.closest('[data-object]')?.dataset.object;
  if (!world || !name) return;
  if (name === 'mirror') keyed = true;
  world.act(name);
  showPod();
}));
resetButton.addEventListener('click', () => world?.resetLamps());
// The words are as good as the mirror itself.
hint.addEventListener('click', () => world?.act('mirror'));

new IntersectionObserver(([entry]) => {
  stageVisible = entry.isIntersecting;
  syncRunning();
}).observe(main);
const sizes = new ResizeObserver(measure);
[stage, main, intro, ...parts.slice(1).map((part) => part.querySelector('.text')).filter(Boolean)].forEach((node) => sizes.observe(node));
document.addEventListener('visibilitychange', syncRunning);
reduced.addEventListener('change', () => (wantsStudio() ? enterStudio() : leaveStudio()));

if (!wantsStudio()) leaveStudio();
// Text first; the studio is an extra.
else if (document.readyState === 'complete') enterStudio();
else window.addEventListener('load', enterStudio, { once: true });
