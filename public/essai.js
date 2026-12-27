// ============================================================
// LES VERSIONS TEST : le vrai Noteo, avec le changement d'un agent, tourne ici, dans un cadre fermé. Rien ne passe par Vercel.
// Avant, Vercel les construisait. Le 27 décembre 2026, arrivé à sa limite gratuite du jour, il refusait tout : l'application disait
// « la version test ne marche pas », et l'agent a « corrigé » pendant une demi-heure un code qui marchait.
//   tryNoteo(source, steps)  l'agent essaie avant de répondre : l'application ouvre sa version, touche les boutons qui mènent
//                            à son changement, relève les erreurs et prend une photo
//   openTest(id, m)          le patron essaie en grand, déjà au bon endroit
// essai-ts.js : sucrase, qui retire les types du code (MIT). essai-photo.js : modern-screenshot (MIT).
// ============================================================
const NPM = 'https://cdn.jsdelivr.net/npm/';
const LIBRARIES = { // les outils extérieurs de Noteo, à la même version que dans son package.json
  three: `${NPM}three@0.187.0/build/three.module.js`, 'three/examples/jsm/loaders/FBXLoader.js': `${NPM}three@0.187.0/examples/jsm/loaders/FBXLoader.js`,
  fflate: `${NPM}fflate@0.8.3/esm/browser.js`, '@tonejs/midi': `${NPM}@tonejs/midi@2.0.28/+esm`, 'pdfjs-dist': `${NPM}pdfjs-dist@6.5.438/build/pdf.min.mjs`,
  'verovio/wasm': `${NPM}verovio@6.4.1/dist/verovio-module.mjs`, 'verovio/esm': `${NPM}verovio@6.4.1/dist/verovio.mjs`
};

// === LE CODE : celui d'une version, avec un changement pas encore envoyé ===
async function noteoSource({ number, version, files }) {
  const res = await post('/api/code', { action: 'source', number, version, files: files?.filter(f => !f.base64) }), data = await res.json();
  if (!res.ok) throw Object.assign(new Error(data.error), { fixable: data.code === 'edition' });
  const raw = path => fetch(`${REPO_RAW}${data.sha}/${path}`).then(r => { if (!r.ok) throw new Error(ERROR_TEXT.reseau); return r; });
  await Promise.all(data.big.map(async path => { data.files[path] = await (await raw(path)).text(); })); // les gros fichiers de données, gardés par le navigateur
  const own = {}; // les images et les sons ajoutés par ce changement : ils ne sont pas encore sur le site
  for (const f of files || []) if (f.path.startsWith('public/')) own[f.path.slice(7)] = f.base64 ? `data:${kindOfPath(f.path)};base64,${f.base64}` : `data:${kindOfPath(f.path)},${encodeURIComponent(data.files[f.path] || '')}`;
  await Promise.all((data.added || []).filter(path => !own[path.slice(7)]).map(async path => { own[path.slice(7)] = await dataUrlOf(await (await raw(path)).blob(), kindOfPath(path)); }));
  return { sha: data.sha, files: data.files, own };
}
const kindOfPath = path => ({ svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', mp3: 'audio/mpeg', ogg: 'audio/ogg', opus: 'audio/ogg', wav: 'audio/wav', json: 'application/json' }[/\w+$/.exec(path)?.[0].toLowerCase()] || 'application/octet-stream');
const dataUrlOf = (blob, type) => new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = reject; r.readAsDataURL(new Blob([blob], { type })); });

// === LA PAGE : chaque fichier devient un module, comme le fait Vite ===
let stripper = null; // retire les types, chargé au premier essai
const stripped = new Map(); // un fichier qui n'a pas changé n'est traduit qu'une fois
async function noteoPage({ files, own, sha }, { steps = [], check = false, saved = {} } = {}) {
  const { transform } = await (stripper ||= import('/essai-ts.js').catch(e => { stripper = null; throw e; }));
  const modules = { vide: '' }, styles = [];
  const at = (from, to) => { const out = from.split('/').slice(0, -1); for (const p of to.split('/')) { if (p === '..') out.pop(); else if (p !== '.') out.push(p); } return out.join('/'); };
  const add = path => {
    if (path in modules) return;
    modules[path] = '';
    const text = files[path], key = `${path}\n${text}`;
    if (!stripped.has(key)) {
      try { stripped.set(key, path.endsWith('.json') ? `export default ${text}` : transform(text, { transforms: ['typescript'], disableESTransforms: true, filePath: path }).code); }
      catch (e) { throw Object.assign(new Error(`${path} : ${e.message}`), { broken: true }); }
    }
    modules[path] = stripped.get(key).replace(/(\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(['"])(\.[^'"\n]+)\2/g, (all, lead, q, spec) => {
      const [file, how] = spec.split('?'), target = at(path, file), hit = [target, `${target}.ts`, `${target}.tsx`, `${target}/index.ts`].find(p => p in files);
      if (!hit) throw Object.assign(new Error(`${path} importe « ${spec} », qui n'existe pas`), { broken: true });
      if (how === 'raw') { modules[`raw:${hit}`] = `export default ${JSON.stringify(files[hit])}`; return `${lead}${q}noteo/raw:${hit}${q}`; }
      if (hit.endsWith('.css')) { if (!styles.includes(hit)) styles.push(hit); return `${lead}${q}noteo/vide${q}`; }
      add(hit);
      return `${lead}${q}noteo/${hit}${q}`;
    });
  };
  add('src/main.ts');
  const css = styles.map(path => files[path].replace(/url\((["']?)(\.[^"')]+)\1\)/g, (_, q, to) => `url("${REPO_RAW}${sha}/${at(path, to)}")`)).join('\n').replace(/<\/style/gi, '<\\/style');
  const data = value => JSON.stringify(value).replace(/</g, '\\u003c');
  const raw = REPO_RAW.split('/').slice(0, 3).join('/');
  const rules = `default-src 'none'; script-src 'unsafe-inline' 'wasm-unsafe-eval' blob: ${NPM}; style-src 'unsafe-inline'; img-src data: blob: ${NOTEO_SITE}; media-src data: blob: ${NOTEO_SITE}; font-src data: ${raw}; connect-src data: blob: ${NOTEO_SITE} ${NPM} ${raw}; worker-src blob:; frame-src blob:`;
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${rules}"><base href="${NOTEO_SITE}"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Noteo</title><style>${css}</style></head><body><div id="app"></div>
<script type="application/json" id="modules">${data(modules)}</script>${check ? `<script>${await photoTool()}</script>` : ''}<script>(${testKit})(${data({ libraries: LIBRARIES, own, saved: { ...START, ...saved }, steps, check, site: NOTEO_SITE })})</script></body></html>`;
}
// Un essai commence en français, au clavier de l'ordinateur, l'accueil déjà passé.
const START = { 'noteo.settings.v1': '{"onboarded":true,"input":"keyboard"}', 'noteo.profile.v1': '{"lang":"fr"}' };
let photoText = null;
const photoTool = () => photoText ||= fetch('/essai-photo.js').then(r => r.text()).then(t => t.replace(/<\/script/gi, '<\\/script')).catch(() => { photoText = null; return ''; });

// Cette fonction n'est pas appelée ici : son texte est recopié dans la page de l'essai, avant Noteo.
function testKit({ libraries, own, saved, steps, check, site }) {
  const tell = data => parent.postMessage({ essai: true, ...data }, '*'), errors = [], wait = ms => new Promise(r => setTimeout(r, ms));
  const HARMLESS = /AudioContext|NotAllowedError|requestMIDIAccess|permission|play\(\)|ResizeObserver loop|user gesture|aborted/i; // un navigateur sans clic ni clavier MIDI
  const note = (message, where) => { const line = `${String(message).slice(0, 260)}${where ? ` (${where})` : ''}`; if (!HARMLESS.test(line) && !errors.includes(line) && errors.length < 6) errors.push(line); };
  const placeOf = e => /noteo\/(src\/[\w./-]+?):(\d+)/.exec(e?.stack || '')?.slice(1).join(', ligne ') || '';
  addEventListener('error', e => { if (e.message) note(e.message, placeOf(e.error) || (/noteo\/(src\/.+)/.exec(e.filename || '')?.[1] && `${/noteo\/(src\/.+)/.exec(e.filename)[1]}, ligne ${e.lineno}`)); }, true);
  addEventListener('unhandledrejection', e => note(e.reason?.message || e.reason, placeOf(e.reason)));
  // Dans un cadre fermé, le navigateur ne garde rien : la mémoire de Noteo est ici, et l'application la range pour la prochaine fois.
  const memory = new Map(Object.entries(saved));
  let due = 0;
  const kept = () => { if (!check && !due) due = setTimeout(() => { due = 0; tell({ garde: Object.fromEntries(memory) }); }, 800); };
  const store = { getItem: k => memory.get(String(k)) ?? null, setItem: (k, v) => { memory.set(String(k), String(v)); kept(); }, removeItem: k => { memory.delete(String(k)); kept(); }, clear: () => { memory.clear(); kept(); }, key: i => [...memory.keys()][i] ?? null, get length() { return memory.size; } };
  for (const name of ['localStorage', 'sessionStorage']) Object.defineProperty(window, name, { value: store, configurable: true });
  if (Object.keys(own).length) { // les images de ce changement, avant qu'elles soient sur le site
    const real = url => own[String(url).replace(site, '').replace(/^\.?\//, '')] || url, src = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src'), set = Element.prototype.setAttribute, get = window.fetch;
    Object.defineProperty(HTMLImageElement.prototype, 'src', { ...src, set(v) { src.set.call(this, real(v)); } });
    Element.prototype.setAttribute = function (name, v) { set.call(this, name, name === 'src' || name === 'href' ? real(v) : v); };
    window.fetch = (url, options) => get(typeof url === 'string' ? real(url) : url, options);
    new MutationObserver(() => { for (const i of document.querySelectorAll('img[src]')) { const url = real(i.getAttribute('src')); if (url !== i.getAttribute('src')) i.src = url; } }).observe(document, { childList: true, subtree: true });
  }
  if (check && document.hidden) window.requestAnimationFrame = f => setTimeout(() => f(performance.now()), 16); // un onglet caché ne dessine plus
  if (check) { // un essai de l'agent ne fait aucun bruit
    const link = AudioNode.prototype.connect;
    AudioNode.prototype.connect = function (to, ...rest) { return to instanceof AudioDestinationNode ? to : link.call(this, to, ...rest); };
    speechSynthesis.speak = () => {};
    HTMLMediaElement.prototype.play = async () => {};
  }

  // Aller au bon endroit : on touche les boutons un par un, comme le patron.
  const plain = s => String(s || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const isShown = el => { const r = el.getBoundingClientRect(); return r.width > 3 && r.height > 3 && (!el.checkVisibility || el.checkVisibility({ visibilityProperty: true })); };
  const buttons = () => [...document.querySelectorAll('button,a,[role=button],summary,label,input[type=button]')].filter(el => !el.disabled && isShown(el));
  const namesOf = el => [el.getAttribute('aria-label'), el.innerText, el.title, el.value, el.parentElement?.children.length < 4 && el.parentElement.innerText].map(plain).filter(Boolean);
  function buttonFor(label) {
    const want = plain(label), all = buttons();
    return all.find(el => namesOf(el).includes(want)) || all.filter(el => namesOf(el).some(n => n.includes(want))).sort((a, b) => (a.innerText || '').length - (b.innerText || '').length)[0];
  }
  // Les écrans qui n'ont pas de bouton dans Noteo s'ouvrent quand même : « Jeux > Piano Tiles > Jouer ».
  const SCREEN = { accueil: 'home', parcours: 'home', jeux: 'games', jeu: 'games', niveaux: 'levels', lecons: 'levels', morceaux: 'library', videos: 'videos', profil: 'rankScreen', reglages: 'settingsScreen' };
  async function go() {
    for (let i = 0, free = false; i < steps.length; i++) {
      const label = steps[i], screen = !i && SCREEN[plain(label)];
      if (screen && window.noteo?.[screen]) { window.noteo[screen](); await wait(300); continue; }
      let el = null;
      for (let n = 0; n < 24 && !(el = buttonFor(label)); n++) await wait(125);
      if (!el && !free && [...document.querySelectorAll('button:disabled')].some(b => namesOf(b).some(n => n.includes(plain(label))))) { // verrouillé : dans un essai, tout est débloqué
        free = true;
        memory.set('noteo.levelStars.v2', JSON.stringify(Array(30).fill(3)));
        window.noteo?.home?.();
        i = -1;
        await wait(200);
        continue;
      }
      if (!el) return { missing: label, choices: [...new Set(buttons().map(b => (b.getAttribute('aria-label') || b.innerText || '').replace(/\s+/g, ' ').trim()).filter(t => t && t.length < 60))].slice(0, 30) };
      el.scrollIntoView({ block: 'center' });
      el.click();
      await wait(450);
    }
    return {};
  }
  const isBlank = c => { // un dessin où rien n'est peint
    try { const t = document.createElement('canvas'); t.width = t.height = 40; const x = t.getContext('2d'); x.drawImage(c, 0, 0, 40, 40); const d = x.getImageData(0, 0, 40, 40).data; for (let i = 3; i < d.length; i += 4) if (d[i]) return false; return true; } catch { return false; }
  };
  // L'outil de photo compare chaque élément à un élément nu, dans un cadre à lui. Ce cadre lui est interdit ici : on lui en prête un, à l'abri du style de la page.
  async function snap() {
    const host = document.createElement('div'), nude = host.attachShadow({ mode: 'open' });
    host.style.cssText = 'all:initial;position:fixed;visibility:hidden';
    nude.innerHTML = '<style>:host{all:initial}</style>';
    document.documentElement.append(host);
    const style = { transform: `translate(${-scrollX}px,${-scrollY}px)`, transformOrigin: '0 0', width: `${innerWidth}px`, height: `${document.body.scrollHeight}px`, margin: '0' };
    const context = await NoteoPhoto.createContext(document.body, { scale: 1, quality: 0.8, width: innerWidth, height: innerHeight, backgroundColor: getComputedStyle(document.body).backgroundColor, style });
    context.sandbox = { remove: () => host.remove(), contentWindow: { getComputedStyle: (el, part) => getComputedStyle(el, part), document: { body: nude, createElement: tag => document.createElement(tag), createElementNS: (space, tag) => document.createElementNS(space, tag) } } };
    return NoteoPhoto.domToJpeg(context);
  }
  async function report(way) {
    await wait(steps.length ? 900 : 500);
    const big = el => { const r = el.getBoundingClientRect(); return r.width > 60 && r.height > 40 && r.bottom > 0 && r.top < innerHeight; };
    const empty = [...document.querySelectorAll('canvas')].filter(c => isShown(c) && big(c) && isBlank(c)).map(() => 'un dessin est vide')
      .concat([...document.querySelectorAll('div,section')].filter(el => !el.children.length && !el.textContent.trim() && big(el) && /\b(piano|clavier|keyboard|staff|portee)\b/i.test(`${el.className} ${el.id} ${[...el.attributes].map(a => a.name).join(' ')}`)).map(el => `la zone « ${el.className || el.id || el.attributes[0]?.name} » est vide`));
    let photo = '';
    try { photo = await Promise.race([snap(), wait(9000).then(() => '')]); } catch { /* sans photo */ }
    tell({ fini: { errors, ...way, seen: document.body.innerText.replace(/\s+/g, ' ').trim().slice(0, 900), empty: [...new Set(empty)], photo } });
  }

  const modules = JSON.parse(document.getElementById('modules').textContent), imports = { ...libraries };
  for (const [path, text] of Object.entries(modules)) imports[`noteo/${path}`] = URL.createObjectURL(new Blob([`${text}\n//# sourceURL=noteo/${path}`], { type: 'text/javascript' }));
  document.head.append(Object.assign(document.createElement('script'), { type: 'importmap', textContent: JSON.stringify({ imports }) }));
  window.noteoTest = async start => {
    try { await start(); } catch (e) { note(e?.message || e, placeOf(e)); }
    await wait(check ? 500 : 150);
    let way = {};
    try { way = await go(); } catch (e) { note(e?.message || e, placeOf(e)); }
    tell({ pret: true, ...way });
    if (check) await report(way);
  };
  document.body.append(Object.assign(document.createElement('script'), { type: 'module', textContent: "noteoTest(()=>import('noteo/src/main.ts'))" }));
  addEventListener('keydown', e => { if (e.key === 'Escape') parent.postMessage({ fermer: true }, '*'); });
}

// === L'AGENT ESSAIE : dans un cadre invisible, avant de répondre au patron ===
const frameFor = html => { const f = document.createElement('iframe'); f.setAttribute('sandbox', 'allow-scripts'); f.setAttribute('allow', 'midi; microphone; autoplay'); f.title = 'Noteo'; f.srcdoc = html; return f; };
async function lookAt(source, steps, size = SCREENS.telephone) {
  const frame = frameFor(await noteoPage(source, { steps, check: true }));
  frame.tabIndex = -1;
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = `position:fixed;left:0;top:0;width:${size.w}px;height:${size.h}px;opacity:0;pointer-events:none;z-index:-1;border:0`;
  return new Promise(resolve => {
    const end = result => { removeEventListener('message', hear); clearTimeout(late); frame.remove(); resolve(result); };
    const hear = e => { if (e.source === frame.contentWindow && e.data?.fini) end(e.data.fini); };
    const late = setTimeout(() => end({ errors: ['Noteo ne démarre pas : la page reste blanche'], seen: '', empty: [], photo: '' }), 45000);
    addEventListener('message', hear);
    document.body.append(frame);
  });
}
// Une erreur qui existe déjà dans la version de départ n'est pas la sienne.
async function tryNoteo(source, steps, baseline, size) {
  const seen = await lookAt(source, steps, size);
  if (!seen.errors.length || !baseline) return seen;
  const before = await lookAt(await baseline(), []).catch(() => null), bare = s => s.replace(/, ligne \d+/, '');
  return { ...seen, errors: seen.errors.filter(e => !before?.errors.some(b => bare(b) === bare(e))) };
}

// === LE PATRON ESSAIE ===
const TEST_STORE = 'noteo-team-essai'; // sa progression dans les versions test : elle ne touche pas au vrai Noteo
const testMemory = () => { try { return JSON.parse(localStorage.getItem(TEST_STORE)) || {}; } catch { return {}; } };
async function openTest(id, m) {
  const c = m.change, stage = byId('mockStage'), say = text => stage.replaceChildren(Object.assign(document.createElement('p'), { className: 'mock-wait', textContent: text }));
  byId('mockTitle').textContent = c.title;
  mockSize = isNarrow() ? 'telephone' : c.size || 'telephone';
  say('Noteo se prépare…');
  edit = null; // ce n'est pas un visuel : rien à retoucher ici
  paintEdit();
  let open = true;
  openBox('mock', () => { open = false; stage.replaceChildren(); refreshChat(id); });
  byId('mock').focus();
  try {
    const source = await noteoSource({ number: c.number }), frame = frameFor(await noteoPage(source, { steps: c.steps || [], saved: testMemory() }));
    if (!open) return;
    stage.replaceChildren(frame);
    fitStage();
    frame.addEventListener('load', () => frame.focus(), { once: true });
  } catch (e) { if (open) say(e.broken ? `Cette version a une erreur. Écrivez à ${nameOf(id)} : « Répare ta version et montre-la-moi. »` : `Noteo n'a pas pu s'ouvrir : ${e.message}. Réessayez dans un instant.`); }
}
addEventListener('message', e => {
  if (e.source !== byId('mockStage').querySelector('iframe:not([data-frame-of])')?.contentWindow) return;
  if (e.data?.fermer === true) goBack();
  if (!e.data?.essai || !e.data.garde) return;
  try { const text = JSON.stringify(e.data.garde); if (text.length < 400000) localStorage.setItem(TEST_STORE, text); } catch { /* l'essai recommencera au début */ }
});
