const LANG_KEY = 'iplayground-lang';
const CALM_KEY = 'iplayground-calm';
const root = document.documentElement;
const hero = document.getElementById('top');
const intro = document.getElementById('intro');
const things = document.getElementById('things');
const resetButton = document.getElementById('reset');
const pauseButton = document.getElementById('pause');
const langButton = document.getElementById('lang');
const thing = (name) => things.querySelector(`[data-object="${name}"]`);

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
let heroVisible = true;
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
  const gap = Math.min(36, hero.clientHeight * 0.035);
  world.resize(hero.clientWidth, hero.clientHeight, Math.max(120, intro.offsetTop - gap));
}

function syncRunning() {
  if (!world) return;
  if (heroVisible && !document.hidden) world.start();
  else world.stop();
}

// Lays each object's button over it.
function placeButtons(places) {
  for (const [name, box] of Object.entries(places)) {
    const left = Math.max(6, box.left);
    const top = Math.max(6, box.top);
    Object.assign(thing(name).style, {
      left: `${left}px`,
      top: `${top}px`,
      width: `${Math.max(44, Math.min(hero.clientWidth - 6, box.right) - left)}px`,
      height: `${Math.max(44, box.bottom - top)}px`,
    });
  }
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
  things.hidden = pauseButton.hidden = true;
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
  const late = setTimeout(() => root.classList.add('late'), PATIENCE);
  try {
    const { createWorld } = await import('./world/index.js');
    const lite = Math.min(window.innerWidth, window.innerHeight) < 700;
    world = await createWorld(canvas, { lite, calm, onLost: giveUp, onPlay: showPod, onLamps: lampsChanged, onPlaces: placeButtons });
    measure();
    await world.prepare();
    if (!world || !wantsStudio()) {
      leaveStudio();
      return;
    }
    measure();
    const stillShown = root.classList.contains('late');
    // The still already shows the lamps lit; otherwise they come on as the studio appears.
    if (stillShown) world.enter(true);
    syncRunning();
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (!world) return;
      root.classList.add('live');
      things.hidden = pauseButton.hidden = false;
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
things.addEventListener('click', (event) => {
  const name = event.target.closest('[data-object]')?.dataset.object;
  if (!world || !name) return;
  world.act(name);
  showPod();
});
resetButton.addEventListener('click', () => world?.resetLamps());

new IntersectionObserver(([entry]) => {
  heroVisible = entry.isIntersecting;
  syncRunning();
}).observe(hero);
const sizes = new ResizeObserver(measure);
sizes.observe(hero);
sizes.observe(intro);
document.addEventListener('visibilitychange', syncRunning);
reduced.addEventListener('change', () => (wantsStudio() ? enterStudio() : leaveStudio()));

if (!wantsStudio()) leaveStudio();
// Text first; the studio is an extra.
else if (document.readyState === 'complete') enterStudio();
else window.addEventListener('load', enterStudio, { once: true });
