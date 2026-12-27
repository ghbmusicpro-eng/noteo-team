// ============================================================
// SYNCHRO : les mêmes conversations sur tous les appareils du patron.
// Le premier appareil invente un code. Les autres le reçoivent en scannant un QR code, ou en le tapant.
// Ce code chiffre tout avant l'envoi : sans lui, personne ne peut lire, ni Vercel, ni quelqu'un qui connaît l'adresse du site.
// Un message qui change part dans la seconde au relais, puis il est rangé au coffre avec d'autres, par paquets (voir api/sync.js).
// Si deux appareils changent le même message, la version la plus récente gagne. Hors connexion, tout attend ici.
// ============================================================

const sync = {
  // Retenu par ce navigateur
  code: '',       // le code du patron
  n: 0,           // dernier paquet du coffre lu ici
  copy: 0,        // dernier paquet compris dans la copie complète
  days: {},       // { jour: dernier paquet de ce jour }, pour rester dans la limite gratuite
  stored: 0,      // heure du dernier rangement au coffre
  unreadAt: {},   // { agent: heure du dernier changement de « non lu » }
  // Le temps de la visite
  id: '', key: null, // tirés du code : l'adresse dans le coffre et la clé de chiffrement
  on: false, busy: false, again: false, timer: 0, quick: false,
  dirty: true,    // quelque chose à donner au relais
  full: false,    // trop gros pour le relais : directement au coffre
  v: 0, sealed: '', // ce que cette fenêtre a donné au relais
  seen: {},       // ce qu'elle y a déjà lu : { fenêtre: version }
  misses: 0, failures: 0, refusals: 0, trouble: '', // pannes ; trouble : '', 'hors', 'limite' ou 'refus'
  closed: 0,      // limite gratuite atteinte : on ne touche plus au coffre avant cette heure
  probed: 0,      // dernière recherche de nouveaux paquets jusqu'au bout du coffre
  since: 0, changedAt: 0, // premier et dernier changement qui attendent d'être rangés
  touched: Date.now(), heard: 0 // dernier geste du patron ici, dernière nouvelle d'un autre appareil
};
const outbox = new Map(); // pas encore au coffre : clé -> { key, agent, maj, gone, unread }
const gone = new Map();   // messages effacés : clé -> heure
const known = new Map();  // tous les messages : clé -> message
let syncDb = null;

const SYNC_MINUTE = 60000;
const RELAY_MAX = 250000, VAULT_MAX = 900000;                  // taille d'un envoi, avant compression
const LOCAL_ONLY = ['shown', 'unfolded', 'pending', 'busy', 'draft'];   // ne concerne que cet appareil. draft : retouches pas encore envoyées
const CODE_LETTERS = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';       // sans I, L, O ni U, faciles à confondre
const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), x => CODE_LETTERS[x & 31]).join('');
const cleanCode = text => (/relier=([\w-]+)/.exec(text)?.[1] || text).toUpperCase().replace(/O/g, '0').replace(/[IL]/g, '1').replace(/[^0-9A-Z]/g, '');
const TAB = newCode().slice(0, 8).toLowerCase();               // cette fenêtre, pour le relais

const stampOf = m => m.maj || parseInt(m.key.slice(0, 8), 36);
const packed = m => JSON.stringify(m, (k, v) => (LOCAL_ONLY.includes(k) ? undefined : v));
const dbResult = ask => new Promise((ok, ko) => { ask.onsuccess = () => ok(ask.result); ask.onerror = () => ko(ask.error); });
const dbChange = (base, name, work) => new Promise((ok, ko) => {
  const t = base.transaction(name, 'readwrite');
  t.oncomplete = () => ok();
  t.onabort = () => ko(t.error);
  work(t.objectStore(name));
});

// === CE QUE LES AUTRES FICHIERS SIGNALENT ===
function markSync(entry) {
  if (!sync.code) return;
  sync.changedAt = Date.now();
  if (!outbox.size) sync.since = sync.changedAt;
  outbox.set(entry.key, entry);
  dbChange(syncDb, 'attente', s => s.put(entry)).catch(() => {});
  sync.dirty = true;
  hurrySync();
}

function syncSaved(agent, m) {
  known.set(m.key, m);
  markSync({ key: m.key, agent, maj: stampOf(m) });
}

function syncForgot(agent, m) {
  known.delete(m.key);
  if (!sync.code) return;
  const maj = Math.max(Date.now(), stampOf(m) + 1);
  gone.set(m.key, maj);
  dbChange(syncDb, 'effaces', s => s.put({ key: m.key, maj })).catch(() => {});
  markSync({ key: m.key, agent, maj, gone: true });
}

function syncUnread(agent) {
  if (!sync.code) return;
  sync.unreadAt[agent] = Math.max(Date.now(), (sync.unreadAt[agent] || 0) + 1);
  keepSync().catch(() => {});
  markSync({ key: `~${agent}`, maj: sync.unreadAt[agent], unread: unread[agent] || 0 });
}

const keepSync = () => {
  const { code, n, copy, days, stored, unreadAt } = sync;
  return dbChange(syncDb, 'reglages', s => s.put({ code, n, copy, days, stored, unreadAt }, 'synchro'));
};

// === LE CODE ET LE CHIFFREMENT ===
async function unlockCode(code) {
  const bytes = text => new TextEncoder().encode(text);
  const base = await crypto.subtle.importKey('raw', bytes(code), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: bytes('noteo-team-synchro'), iterations: 200000 }, base, 384);
  return {
    id: Array.from(new Uint8Array(bits, 0, 16), x => x.toString(16).padStart(2, '0')).join(''),
    key: await crypto.subtle.importKey('raw', new Uint8Array(bits, 16, 32), 'AES-GCM', false, ['encrypt', 'decrypt'])
  };
}

const through = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());

async function lockBytes(bytes) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, sync.key, bytes));
  let out = String.fromCharCode(...iv);
  for (let i = 0; i < body.length; i += 32768) out += String.fromCharCode(...body.subarray(i, i + 32768));
  return btoa(out);
}

async function unlockBytes(sealed) {
  const all = Uint8Array.from(atob(sealed), c => c.charCodeAt(0));
  return crypto.subtle.decrypt({ name: 'AES-GCM', iv: all.subarray(0, 12) }, sync.key, all.subarray(12));
}
const seal = async text => lockBytes(await through(text, new CompressionStream('gzip')));
const unseal = async sealed => JSON.parse(new TextDecoder().decode(await through(await unlockBytes(sealed), new DecompressionStream('gzip'))));

// === PARLER AU SERVEUR ===
const syncFailure = (code, status) => Object.assign(new Error(code), { code, status });
async function askSync(action, more = {}, patience = 45000) {
  const res = await fetch('/api/sync', {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...keyHeader() },
    body: JSON.stringify({ action, id: sync.id, ...more }), signal: AbortSignal.timeout(patience)
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ready === false) throw syncFailure(data.code || 'panne', res.status);
  return data;
}

// === ENVOYER ===
// Les messages tels qu'ils sont enregistrés, y compris ceux écrits dans un autre onglet, jusqu'à une certaine taille.
async function gatherSync(limit) {
  const entries = await dbResult(syncDb.transaction('attente').objectStore('attente').getAll());
  const store = db.transaction('messages').objectStore('messages');
  const list = await Promise.all(entries.map(e => (e.gone || e.key[0] === '~' ? e : dbResult(store.get(e.key)))));
  const texts = [], taken = [];
  let size = 0;
  for (const [i, m] of list.entries()) {
    const text = m ? packed(m) : '';
    if (texts.length && size + text.length > limit) break;
    if (text) texts.push(text);
    taken.push(entries[i]);
    size += text.length;
  }
  return { text: `{"r":[${texts.join(',')}]}`, taken, count: texts.length, small: size <= limit, all: taken.length === entries.length };
}

async function settleSync(entries) {
  for (const e of entries) if (outbox.get(e.key)?.maj <= e.maj) outbox.delete(e.key);
  if (entries.length) {
    await dbChange(syncDb, 'attente', s => entries.forEach(e => {
      const ask = s.get(e.key); // changé depuis ? alors il reste à envoyer
      ask.onsuccess = () => { if (ask.result?.maj <= e.maj) s.delete(e.key); };
    }));
  }
}

// Range au coffre tout ce qui attend. Un seul onglet à la fois.
async function fillVault(progress) {
  sync.full = false;
  const alone = navigator.locks ? work => navigator.locks.request('noteo-team-synchro', work) : work => work();
  await alone(async () => {
    for (;;) {
      const batch = await gatherSync(VAULT_MAX);
      if (batch.count) {
        const { n } = await askSync('ranger', { n: sync.n, b: await seal(batch.text) });
        if (n === sync.n + 1) reachPacket(n); // sinon un autre appareil a rangé entre-temps : on lira le sien d'abord
        sync.stored = Date.now();
      }
      await settleSync(batch.taken);
      await keepSync();
      progress?.();
      if (batch.all) break;
    }
  });
  if (!outbox.size) Object.assign(sync, { v: 0, sealed: '' });
}

// Le coffre gratuit accepte 2 000 écritures par mois. Au rythme normal, il en faut une toutes les dix minutes de discussion.
const syncDay = () => Math.floor(Date.now() / 86400000);
function reachPacket(n) {
  sync.n = n;
  sync.days[syncDay()] = n;
  const old = Object.keys(sync.days).filter(day => day <= syncDay() - 30).sort((a, b) => b - a);
  for (const day of old.slice(1)) delete sync.days[day]; // d'il y a plus d'un mois, seul le dernier compte
}
function vaultGap() {
  if (Date.now() < sync.closed) return Infinity;
  const before = Math.max(0, ...Object.entries(sync.days).filter(([day]) => day <= syncDay() - 30).map(([, n]) => n));
  const month = sync.n - before + fileUse().writes; // les fichiers joints comptent aussi
  const minutes = month < 1000 ? 10 : month < 1400 ? 30 : month < 1700 ? 120 : month < 1850 ? 720 : Infinity;
  return Math.min(minutes, sync.misses > 2 ? 3 : Infinity) * SYNC_MINUTE; // relais en panne : le coffre passe plus souvent
}
// Dans combien de temps ranger : on respecte le rythme, puis on attend un moment calme, sans traîner.
function vaultWait() {
  const gap = vaultGap();
  if (!outbox.size || gap === Infinity) return Infinity;
  if (sync.full) return 0;
  return Math.max(0, sync.stored + gap - Date.now(), Math.min(sync.changedAt + 20000, sync.since + gap) - Date.now());
}

// === RECEVOIR ===
// Entre deux versions d'un même message, la plus récente. À la même milliseconde : l'effacée, sinon un choix fixe,
// pour que tous les appareils gardent la même.
const canonSync = x => (x && typeof x === 'object' && !Array.isArray(x)
  ? Object.fromEntries(Object.keys(x).filter(k => !LOCAL_ONLY.includes(k)).sort().map(k => [k, canonSync(x[k])])) : x);
function isBetter(a, b) {
  const later = stampOf(a) - stampOf(b);
  if (later) return later > 0;
  if (a.gone || b.gone) return !b.gone;
  if (a.key[0] === '~') return a.unread > b.unread;
  return JSON.stringify(canonSync(a)) > JSON.stringify(canonSync(b));
}

// La version de cet appareil, telle qu'il l'enverrait.
function mineOf(key, m) {
  if (key[0] === '~') return { key, maj: sync.unreadAt[key.slice(1)] || 0, unread: unread[key.slice(1)] || 0 };
  return m || (gone.has(key) ? { key, maj: gone.get(key), gone: true } : null);
}

function adoptMessage(m, r) { // garde le même objet : une réponse en cours peut encore s'en servir
  const isBox = x => x && typeof x === 'object' && !Array.isArray(x);
  for (const k of Object.keys(m)) if (!(k in r) && !LOCAL_ONLY.includes(k)) delete m[k];
  for (const k of Object.keys(r)) if (isBox(m[k]) && isBox(r[k])) adoptMessage(m[k], r[k]); else m[k] = r[k];
}

// stored : ces messages viennent du coffre, inutile de les y ranger encore.
async function receiveSync({ r: records }, { stored = false, calm = false } = {}) {
  const touched = new Set(), puts = [], drops = [], dead = [], settled = [];
  let found = 0;
  for (const { agent, ...r } of records) {
    const at = stampOf(r), m = known.get(r.key), mine = mineOf(r.key, m);
    const due = stored && outbox.get(r.key); // ce qu'on allait ranger : inutile si le coffre a déjà aussi bien
    if (due && !isBetter(m && stampOf(m) === due.maj ? m : due, r)) settled.push({ key: r.key, maj: at });
    if (mine && !isBetter(r, mine)) continue;
    if (r.key[0] === '~') {
      const who = r.key.slice(1);
      if (!agentOf(who)) continue;
      sync.unreadAt[who] = at;
      if (r.unread) unread[who] = r.unread; else delete unread[who];
      touched.add(who);
      continue;
    }
    if (r.gone) {
      gone.set(r.key, at);
      dead.push({ key: r.key, maj: at });
      if (!m) continue;
      chats[agent] = (chats[agent] || []).filter(x => x !== m);
      known.delete(r.key);
      drops.push(r.key);
    } else {
      if (Date.now() - at > 10 * SYNC_MINUTE) { // l'autre appareil s'est éteint avant la fin
        if (r.sent?.state === 'wait') r.sent.state = 'cut';
        if (r.mockup?.state === 'dessin') r.mockup.state = 'coupee';
      }
      if (!m) {
        if (calm) r.shown = true;
        (chats[agent] ||= []).push(r);
        known.set(r.key, r);
        found++;
      } else adoptMessage(m, r);
      puts.push({ ...known.get(r.key), agent });
    }
    touched.add(agent);
  }
  if (puts.length || drops.length) await dbChange(db, 'messages', s => { puts.forEach(m => s.put(m)); drops.forEach(key => s.delete(key)); });
  if (dead.length) await dbChange(syncDb, 'effaces', s => dead.forEach(e => s.put(e)));
  await settleSync(settled);
  saveUnread();
  for (const id of touched) {
    chats[id]?.sort((a, b) => (a.key < b.key ? -1 : 1));
    if (!agentOf(id)) continue;
    refreshChat(id);
    paintStatus(id);
    if (unread[id] && isOnScreen(id)) markRead(id);
    if (code.ready) chats[id]?.forEach(m => { if (m.change?.state === 'ouvert' && m.change.preview === 'attente') watchChange(id, m); });
  }
  if (touched.size && byId('codeBox').open) paintCodeBox();
  return found;
}

// Lit les paquets du coffre qu'on n'a pas encore. Renvoie le nombre de messages retrouvés.
async function readVault({ sonder = false, calm = false, progress } = {}) {
  let found = 0;
  for (let more = true; more;) {
    const { paquets, suite } = await askSync('lire', { n: sync.n, sonder });
    for (const p of paquets) {
      const data = await unseal(p.b).catch(() => ({ r: [] })); // paquet abîmé : on passe au suivant
      found += await receiveSync(data, { stored: true, calm });
      reachPacket(p.n);
      progress?.(found);
    }
    if (paquets.length) await keepSync();
    more = suite && paquets.length > 0;
  }
  return found;
}

// === LA COPIE COMPLÈTE : un nouvel appareil la lit d'un coup, au lieu de relire tous les paquets ===
async function saveCopy() {
  if (sync.n - sync.copy < 25 || Date.now() < sync.closed) return;
  const n = sync.n, all = await dbResult(db.transaction('messages').objectStore('messages').getAll());
  const texts = [...all.map(packed), ...Array.from(gone, ([key, maj]) => packed({ key, maj, gone: true })),
    ...Object.entries(sync.unreadAt).map(([agent, maj]) => packed({ key: `~${agent}`, maj, unread: unread[agent] || 0 }))];
  const parts = [[]];
  let size = 0;
  for (const text of texts) {
    if (size + text.length > VAULT_MAX && parts.at(-1).length) { parts.push([]); size = 0; }
    parts.at(-1).push(text);
    size += text.length;
  }
  const about = `"tag":"${newCode()}","n":${n},"of":${parts.length},"days":${JSON.stringify(sync.days)}`;
  for (const [i, list] of parts.entries()) await askSync('copie', { i, b: await seal(`{${about},"r":[${list.join(',')}]}`) });
  sync.copy = n;
  await keepSync();
}

async function readCopy(progress) {
  const parts = [];
  for (let i = 0; !i || i < parts[0].of; i++) {
    const { b } = await askSync('copie', { i }), part = b && await unseal(b).catch(() => null);
    if (!part || (i && part.tag !== parts[0].tag)) return 0; // pas de copie, ou en train d'être refaite : on lira tous les paquets
    parts.push(part);
  }
  let found = 0;
  for (const part of parts) progress?.(found += await receiveSync(part, { stored: true, calm: true }));
  Object.assign(sync, { n: parts[0].n, copy: parts[0].n, days: { ...parts[0].days } });
  await keepSync();
  return found;
}

// === LE BATTEMENT : donner, recevoir, ranger ===
async function beatSync() {
  clearTimeout(sync.timer);
  sync.quick = false;
  if (!sync.on) return;
  if (sync.busy) { sync.again = true; return; }
  sync.busy = true;
  sync.again = false;
  try {
    let b;
    if (sync.dirty) {
      sync.dirty = false;
      sync.sealed = '';
      const batch = await gatherSync(RELAY_MAX);
      if (!batch.count) sync.v = 0;
      else if (batch.all && batch.small) {
        b = sync.sealed = await seal(batch.text);
        sync.v = Math.max(Date.now(), sync.v + 1);
      } else sync.full = true;
    }
    let news;
    try { news = await askSync('suivre', { moi: TAB, v: sync.v, vu: sync.seen, b }); }
    catch (e) { if (b) sync.dirty = true; throw e; }
    if (news.renvoyer) { // le relais a oublié. S'il oublie à chaque fois, on n'insiste qu'une fois par minute
      sync.again = ++sync.misses < 5;
      sync.dirty = sync.again || Date.now() - sync.v > SYNC_MINUTE;
    } else if (b === undefined) sync.misses = 0;
    for (const { de, v, b: sealed } of news.direct) {
      if (sealed) await receiveSync(await unseal(sealed).catch(() => ({ r: [] })));
      sync.seen[de] = v;
      if (sealed) sync.heard = Date.now();
    }
    // On fouille jusqu'au bout du coffre à l'ouverture, et quand le relais ne sait plus où il en est.
    const quiet = Date.now() - sync.probed > SYNC_MINUTE, sonder = !sync.probed || (news.n === null && quiet);
    if (Date.now() > sync.closed && (sonder || (news.n > sync.n && quiet)) && !(await readVault({ sonder }))) sync.probed = Date.now();
    if (vaultWait() <= 0) await fillVault();
    shareFiles(); // sans attendre : un gros fichier ne doit pas retarder les messages
    Object.assign(sync, { failures: 0, refusals: 0, trouble: Date.now() < sync.closed ? 'limite' : '' });
  } catch (e) {
    if (e.code === 'limite') Object.assign(sync, { closed: Date.now() + 6 * 60 * SYNC_MINUTE, trouble: 'limite' });
    else if (e.code === 'inconnu') { if (++sync.refusals > 3) sync.trouble = 'refus'; }
    else if (sync.failures > 1) sync.trouble = 'hors';
    sync.failures++;
  }
  sync.busy = false;
  planSync();
  paintSync();
}

// Vite quand on se sert du site, de moins en moins souvent ensuite, plus du tout quand il est caché ou oublié ouvert.
function planSync() {
  clearTimeout(sync.timer);
  if (!sync.on || sync.trouble === 'refus') return;
  const idle = Date.now() - Math.max(sync.touched, sync.changedAt, sync.heard || 0);
  let wait = document.hidden || idle > 30 * SYNC_MINUTE ? Infinity : idle < 2 * SYNC_MINUTE ? 4000 : idle < 10 * SYNC_MINUTE ? 15000 : SYNC_MINUTE;
  wait = Math.min(wait, Math.max(1000, vaultWait()));
  if (sync.again) wait = 300;
  if (sync.failures) wait = Math.min(document.hidden ? 10 * SYNC_MINUTE : SYNC_MINUTE, 2000 * 2 ** Math.min(sync.failures, 9));
  sync.timer = setTimeout(beatSync, Math.min(wait, 60 * SYNC_MINUTE));
}

function hurrySync(wait = 700) {
  if (!sync.on || sync.quick) return;
  sync.quick = true;
  clearTimeout(sync.timer);
  sync.timer = setTimeout(beatSync, wait);
}

function touchSync() {
  const slept = Date.now() - sync.touched > 2 * SYNC_MINUTE;
  sync.touched = Date.now();
  if (slept) hurrySync(0);
}
for (const what of ['pointerdown', 'pointermove', 'keydown', 'wheel']) window.addEventListener(what, touchSync, { passive: true, capture: true });
window.addEventListener('online', () => { sync.failures = 0; hurrySync(0); });

document.addEventListener('visibilitychange', () => {
  if (!sync.on) return;
  if (!document.hidden) { sync.touched = Date.now(); return hurrySync(0); }
  // On quitte le site : ce qui attend part au coffre, même si la page se ferme.
  if (!outbox.size || Date.now() - sync.stored < vaultGap() / 10) return;
  const body = !sync.dirty && sync.sealed && new Blob([JSON.stringify({ action: 'ranger', id: sync.id, n: sync.n, b: sync.sealed })], { type: 'application/json' });
  if (body && navigator.sendBeacon?.('/api/sync', body)) {
    sync.stored = Date.now();
    keepSync().catch(() => {});
  } else { sync.full = true; hurrySync(0); }
});

// === ACTIVER, RELIER, ARRÊTER ===
async function enrolDevice(code, keys) {
  Object.assign(sync, keys, { code, n: 0, copy: 0, days: {}, stored: 0, unreadAt: {}, v: 0, sealed: '', seen: {}, dirty: true, full: false, closed: 0, probed: 0, since: 0, misses: 0, failures: 0, refusals: 0, trouble: '' });
  outbox.clear();
  gone.clear();
  known.clear();
  shareDue = true;
  for (const [agent, list] of Object.entries(chats)) {
    for (const m of list) {
      known.set(m.key, m);
      outbox.set(m.key, { key: m.key, agent, maj: stampOf(m) });
    }
  }
  for (const agent of Object.keys(unread)) outbox.set(`~${agent}`, { key: `~${agent}`, maj: 1, unread: unread[agent] });
  await dbChange(syncDb, 'attente', s => { s.clear(); outbox.forEach(e => s.put(e)); });
  await dbChange(syncDb, 'effaces', s => s.clear());
  await keepSync();
}

function runSync() {
  sync.on = true;
  sync.touched = Date.now();
  beatSync();
}

async function activateSync(fresh) {
  showSync({ mode: 'travail', text: 'Mise en ligne de vos conversations…' });
  try {
    const code = newCode(), keys = await unlockCode(code);
    await askSync('activer', { id: keys.id, nouveau: fresh });
    await enrolDevice(code, keys);
    const total = known.size;
    await fillVault(() => showSync({ mode: 'travail', text: `Mise en ligne de vos conversations… ${Math.round(100 * (1 - outbox.size / (total + 1)))} %` }));
    runSync();
    showSync({ mode: 'actif' });
  } catch (e) {
    if (sync.code) { runSync(); return showSync({ mode: 'actif' }); } // le code est bon, l'envoi reprendra tout seul
    showSync(e.code === 'deja' ? { mode: 'code' } : { mode: 'accueil', wrong: SYNC_ERRORS[e.code] || SYNC_ERRORS.panne });
  }
}

async function joinSync(text) {
  const code = cleanCode(text), before = syncView;
  if (code.length !== 16) return showSync({ ...before, wrong: 'Ce code est incomplet : il y a 16 lettres et chiffres.' });
  showSync({ mode: 'travail', text: 'Récupération de vos conversations…' });
  try {
    const keys = await unlockCode(code);
    await askSync('suivre', { id: keys.id, moi: TAB, v: 0 }); // le bon code ?
    sync.on = false;
    clearTimeout(sync.timer);
    await enrolDevice(code, keys);
    const progress = more => showSync({ mode: 'travail', text: `Récupération de vos conversations… ${more} messages` });
    let found = await readCopy(progress);
    found += await readVault({ sonder: true, calm: true, progress: more => progress(found + more) });
    sync.days[syncDay() - 30] ??= Math.max(0, sync.n - 1000); // rythme du mois passé inconnu : on suppose qu'il était soutenu
    await keepSync();
    runSync();
    showSync({ mode: 'relie', found });
  } catch (e) {
    if (sync.code === code) { runSync(); return showSync({ mode: 'actif' }); }
    showSync({ ...before, wrong: e.code === 'inconnu' ? "Ce n'est pas le bon code. Vérifiez-le sur votre autre appareil." : SYNC_ERRORS[e.code] || SYNC_ERRORS.panne });
  }
}

// Cet appareil garde ses messages, mais ne suit plus les autres.
async function stopSync() {
  clearTimeout(sync.timer);
  Object.assign(sync, { on: false, code: '', id: '', key: null, trouble: '' });
  outbox.clear();
  gone.clear();
  for (const name of ['reglages', 'attente', 'effaces']) await dbChange(syncDb, name, s => s.clear());
  paintSync();
  openSyncBox();
}

// === LA FENÊTRE « SYNCHRO » ===
const SYNC_ERRORS = {
  panne: 'Le site ne répond pas. Vérifiez votre connexion, puis recommencez.',
  limite: 'Le stockage gratuit de Vercel a atteint sa limite du mois. Réessayez dans quelques jours.',
  acces: 'Il faut le mot de passe du site.',
  plein: 'Trop de codes ont déjà été créés pour ce site.'
};
const SYNC_STATE = {
  '': ['good', 'La synchro est active. Vos messages arrivent sur vos autres appareils en quelques secondes.'],
  hors: ['', 'Pas de connexion pour le moment. Tout est gardé ici et partira dès que possible.'],
  limite: ['', 'Le stockage gratuit de Vercel a atteint sa limite du mois. Vos messages restent enregistrés ici, et la synchro complète reprendra toute seule.'],
  refus: ['bad', "Le site ne reconnaît plus ce code. Arrêtez la synchro ici, puis reliez cet appareil avec le nouveau code."]
};
let syncView = { mode: '' };
const syncLink = () => `${location.origin}/#relier=${sync.code}`;

function showSync(view) {
  syncView = view;
  const { mode, text, wrong, found } = view, trouble = wrong ? `<p class="wrong" role="alert">${esc(wrong)}</p>` : '';
  const button = (what, label, look = 'primary') => `<button type="button" class="${look}" data-sync="${what}">${label}</button>`;
  // Un nouvel appareil demande le mot de passe du site, que Vercel ne montre plus : on peut le relire ici.
  const password = siteKey ? `<p>Un nouvel appareil demande d'abord le mot de passe du site.</p><p class="site-key" id="siteKey" hidden></p>${button('cle', 'Voir le mot de passe', 'quiet')}` : '';
  byId('syncBody').innerHTML = {
    absent: () => '<p class="hint">Ce navigateur ne permet pas la synchro. Ouvrez le site dans Chrome, Edge ou Safari, à jour et hors navigation privée.</p>',
    attente: () => '<p class="hint">Le rangement en ligne n\'est pas encore branché. Il le sera à la prochaine mise en ligne du site.</p>',
    travail: () => `<p class="sync-wait" role="status"><span class="dots"><i></i><i></i><i></i></span>${esc(text)}</p>`,
    accueil: () => `<p>Retrouvez les mêmes conversations sur votre ordinateur et sur votre téléphone. Ce que vous écrivez sur l'un apparaît sur l'autre.</p>${trouble}
      ${button('activer', 'Activer la synchro')}
      <p class="soft">Vos messages sont chiffrés avant de partir : seuls vos appareils peuvent les lire.</p>
      ${button('code', "J'ai déjà un code", 'quiet')}${password}`,
    code: () => `<p>La synchro est déjà active sur un autre appareil. Ouvrez-y « Synchro », ${PHONE ? "puis visez son QR code avec l'appareil photo de ce téléphone, ou tapez" : 'puis tapez'} ici le code affiché.</p>
      <form id="syncForm"><input id="syncCode" placeholder="XXXX-XXXX-XXXX-XXXX" autocomplete="off" autocapitalize="characters" spellcheck="false" aria-label="Code de synchro" required>${trouble}
      <button type="submit" class="primary">Relier cet appareil</button></form>
      ${button('nouveau', "Je n'ai plus aucun appareil relié", 'quiet')}`,
    nouveau: () => `<p>On repart avec un nouveau code et les conversations de cet appareil. Celles qui ne sont que sur un autre appareil reviendront quand vous le relierez.</p>
      ${button('neuf', 'Créer un nouveau code')}${button('code', 'Retour', 'quiet')}`,
    lien: () => `<p>Relier cet appareil ? Vous aurez ici les mêmes conversations que sur l'autre.</p>${trouble}
      ${button('relier', 'Relier cet appareil')}${button('fermer', 'Pas maintenant', 'quiet')}`,
    relie: () => `<p class="hint good">C'est fait. ${found ? `${found} ${found > 1 ? 'messages retrouvés' : 'message retrouvé'}.` : 'Vos appareils sont reliés.'} Tout ce que vous écrirez apparaîtra des deux côtés.</p>
      ${button('fermer', 'Voir mes conversations')}`,
    actif: () => `<p class="hint ${SYNC_STATE[sync.trouble][0]}" id="syncState" role="status">${SYNC_STATE[sync.trouble][1]}</p>
      <div class="sync-link"><div class="qr" id="syncQr"></div><div>
        <h3>Relier un autre appareil</h3>
        <p>Visez ce carré avec l'appareil photo de votre téléphone, touchez le lien qui s'affiche, puis « Relier cet appareil ».</p>
        <p>Ou ouvrez « Synchro » sur l'autre appareil et tapez ce code :</p>
        <p class="sync-code">${sync.code.match(/.{4}/g).join('-')}</p>
        ${button('copier', 'Copier le lien', 'quiet')}
        ${password}
      </div></div>
      <p class="soft">Ce code ouvre vos conversations : ne le donnez à personne.</p>
      ${button('arreter', 'Arrêter la synchro sur cet appareil', 'quiet')}`,
    arreter: () => `<p>Cet appareil gardera ses conversations, mais il ne recevra plus celles des autres.</p>
      ${button('stop', 'Arrêter la synchro ici')}${button('retour', 'Annuler', 'quiet')}`
  }[mode]().replace(/« /g, '«\u00a0').replace(/ »/g, '\u00a0»');
  if (mode === 'actif') drawQr();
  if (mode === 'code' && !PHONE) byId('syncCode').focus();
}

async function drawQr() {
  try {
    const { default: encode } = await import('/qr.js');
    if (byId('syncQr')) byId('syncQr').innerHTML = encode(syncLink(), 'svg');
  } catch { byId('syncQr')?.remove(); /* le code à taper suffit */ }
}

async function openSyncBox() {
  if (!byId('syncBox').open) openBox('syncBox');
  if (!db || !syncDb || !window.crypto?.subtle || !window.CompressionStream) return showSync({ mode: 'absent' });
  if (sync.code) {
    showSync({ mode: 'actif' });
    hurrySync(0);
    return saveCopy().catch(() => {}); // prête pour l'appareil qui va se relier
  }
  showSync({ mode: 'travail', text: 'Un instant…' });
  try {
    const { ready, used } = await (await fetch('/api/sync')).json();
    showSync({ mode: !ready ? 'attente' : used ? 'code' : 'accueil' });
  } catch { showSync({ mode: 'accueil', wrong: SYNC_ERRORS.panne }); }
}

// Un point rouge sur le bouton quand la synchro a besoin du patron, et l'état dans la fenêtre si elle est ouverte.
function paintSync() {
  byId('syncBtn').classList.toggle('alert', sync.trouble === 'refus');
  const el = byId('syncState');
  if (el) { el.className = `hint ${SYNC_STATE[sync.trouble][0]}`; el.textContent = SYNC_STATE[sync.trouble][1]; }
}

byId('syncBtn').addEventListener('click', openSyncBox);
byId('syncClose').addEventListener('click', goBack);
byId('syncBox').addEventListener('cancel', e => { e.preventDefault(); goBack(); });
byId('syncBody').addEventListener('submit', e => { e.preventDefault(); joinSync(byId('syncCode').value); });
byId('syncBody').addEventListener('click', async e => {
  const b = e.target.closest('[data-sync]'), what = b?.dataset.sync;
  if (what === 'activer' || what === 'neuf') activateSync(what === 'neuf');
  else if (what === 'code' || what === 'nouveau' || what === 'arreter') showSync({ mode: what });
  else if (what === 'relier') joinSync(syncView.code);
  else if (what === 'retour') showSync({ mode: 'actif' });
  else if (what === 'stop') stopSync();
  else if (what === 'fermer') goBack();
  else if (what === 'cle') { byId('siteKey').textContent = siteKey; byId('siteKey').hidden = false; b.remove(); }
  else if (what === 'copier') {
    try { await navigator.clipboard.writeText(syncLink()); b.textContent = 'Lien copié'; }
    catch { b.textContent = 'Copie refusée : tapez le code'; }
  }
});

// Arrivée par le QR code : on demande avant de relier, car n'importe qui peut envoyer un lien.
function openSyncLink() {
  const link = /^#relier=([\w-]+)/.exec(location.hash);
  if (!link) return;
  history.replaceState(history.state, '', location.pathname); // le code ne reste pas dans la barre d'adresse
  if (cleanCode(link[1]) === sync.code) return openSyncBox();
  if (!byId('syncBox').open) openBox('syncBox');
  byId('syncBox').focus();
  showSync(db && syncDb && window.crypto?.subtle && window.CompressionStream ? { mode: 'lien', code: link[1] } : { mode: 'absent' });
}
window.addEventListener('hashchange', openSyncLink);

// === DÉMARRAGE ===
// openSync se lance avant la lecture des messages, startSync quand tout est affiché.
async function openSync() {
  try {
    const ask = indexedDB.open('noteo-team-synchro', 1);
    ask.onupgradeneeded = () => {
      ask.result.createObjectStore('reglages');
      ask.result.createObjectStore('attente', { keyPath: 'key' });
      ask.result.createObjectStore('effaces', { keyPath: 'key' });
    };
    const base = await dbResult(ask), all = name => dbResult(base.transaction(name).objectStore(name).getAll());
    const [[saved], waiting, dead] = await Promise.all([all('reglages'), all('attente'), all('effaces')]);
    waiting.forEach(e => outbox.set(e.key, e));
    dead.forEach(e => gone.set(e.key, e.maj));
    Object.assign(sync, saved);
    syncDb = base;
  } catch { /* ce navigateur refuse d'enregistrer : pas de synchro */ }
}

async function startSync() {
  for (const list of Object.values(chats)) list.forEach(m => known.set(m.key, m));
  if (sync.code && db) {
    try {
      Object.assign(sync, await unlockCode(sync.code));
      runSync();
    } catch { /* chiffrement impossible : les messages restent enregistrés ici */ }
  }
  openSyncLink();
}
