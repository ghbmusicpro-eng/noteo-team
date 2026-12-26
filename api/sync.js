// La synchro : une copie en ligne des conversations, pour les retrouver sur tous les appareils du patron.
// Tout arrive déjà chiffré par le navigateur, avec un code que ce serveur ne reçoit jamais : ici, rien n'est lisible.
// Deux endroits :
//   le coffre (Vercel Blob, privé) garde tout, en paquets numérotés 1, 2, 3… En gratuit, il accepte 2 000 écritures par mois.
//   le relais (le cache de Vercel) fait passer les derniers messages en quelques secondes. S'il se vide, le coffre prend la suite.
//   GET                                          -> { ready, used }  used : un appareil a déjà activé la synchro
//   POST { action: 'activer', id, nouveau }      -> { ok }, ou 409 si un autre code est déjà en service
//   POST { action: 'suivre', id, moi, v, b, vu } -> { n, direct: [{ de, v, b }], renvoyer }
//   POST { action: 'lire', id, n, sonder }       -> { paquets: [{ n, b }], suite }
//   POST { action: 'ranger', id, n, b }          -> { n }
//   POST { action: 'copie', id, i, b }           -> { b }  copie complète, pour qu'un nouvel appareil n'ait pas tout à relire
//   POST { action: 'deposer', id, f, i, b }      -> { ok }  un fichier joint, coupé en morceaux
//   POST { action: 'reprendre', id, f, i }       -> { b }
import { get, put } from '@vercel/blob';
import { getCache } from '@vercel/functions';
import { allowed } from './code.js';

process.env.VERCEL_BLOB_RETRIES ||= '2';
const KEEP = { ttl: 14 * 86400 }; // le relais oublie au bout de deux semaines
const MAX_CODES = 5;              // codes en service : le premier, et ceux qui remplacent un code perdu
const refuse = (status, code) => Object.assign(new Error(code), { status, code });

// === LE COFFRE ===
const token = () => (process.env.BLOB_READ_WRITE_TOKEN ? { token: process.env.BLOB_READ_WRITE_TOKEN } : {});

async function read(path) {
  const file = await get(`synchro/${path}`, { access: 'private', useCache: false, ...token() });
  return file && new Response(file.stream).text();
}

const write = (path, text, replace = false) =>
  put(`synchro/${path}`, text, { access: 'private', contentType: 'text/plain', allowOverwrite: replace, ...token() });

// Range sans jamais écraser. Renvoie false si la place est prise par autre chose.
async function writeNew(path, text) {
  try {
    await write(path, text);
    return true;
  } catch (e) {
    const there = await read(path).catch(() => null);
    if (there === null) throw e;
    return there === text; // déjà rangé par un premier essai dont la réponse s'est perdue
  }
}

// === LE RELAIS ===
async function recall(key) {
  try { return (await getCache().get(`synchro:${key}`)) ?? null; } catch { return null; }
}
async function remember(key, value) {
  try { await getCache().set(`synchro:${key}`, value, KEEP); } catch { /* relais en panne : le coffre suffit */ }
}

// La tête : n, le dernier paquet du coffre (null si on ne sait plus), et d, la dernière version envoyée par chaque fenêtre.
const headOf = async id => (await recall(`tete:${id}`)) || { n: null, d: {} };
async function changeHead(id, change) {
  const head = await headOf(id);
  change(head);
  await remember(`tete:${id}`, head);
  return head;
}

// === LES CODES EN SERVICE ===
let codes = null, looked = 0;
async function allCodes() {
  const shared = await recall('codes');
  if (shared) codes = shared;
  else if (!codes || Date.now() - looked > 60000) { // le coffre n'est relu que si le relais a oublié
    looked = Date.now();
    const found = [];
    for (let id; found.length < MAX_CODES && (id = await read(`code-${found.length + 1}`));) found.push(id);
    codes = found;
    await remember('codes', codes);
  }
  return codes;
}
const isKnown = async id => Boolean(codes?.includes(id)) || (await allCodes()).includes(id);

async function activate({ id, nouveau }) {
  if (await isKnown(id)) return { ok: true };
  if (codes.length && !nouveau) throw refuse(409, 'deja');
  if (codes.length >= MAX_CODES) throw refuse(409, 'plein');
  if (!(await writeNew(`code-${codes.length + 1}`, id))) { // un autre appareil vient d'activer la sienne
    codes = null;
    looked = 0;
    await remember('codes', null);
    throw refuse(409, 'deja');
  }
  codes = [...codes, id];
  await remember('codes', codes);
  await remember(`tete:${id}`, { n: 0, d: {} });
  return { ok: true };
}

// === SUIVRE : donne ce qui vient de changer ici (b), reçoit ce qui vient de changer ailleurs ===
async function follow({ id, moi, v = 0, b, vu = {} }) {
  if (b) await remember(`direct:${id}:${moi}`, { v, b });
  const head = !b ? await headOf(id) : await changeHead(id, h => {
    h.d[moi] = { v, t: Date.now() };
    h.d = Object.fromEntries(Object.entries(h.d).sort((x, y) => y[1].t - x[1].t).slice(0, 12)); // les vieilles fenêtres s'oublient
  });
  const fresh = Object.entries(head.d).filter(([de, at]) => de !== moi && at.v > (Number(vu[de]) || 0));
  const direct = await Promise.all(fresh.map(async ([de, at]) => ({ de, v: at.v, b: (await recall(`direct:${id}:${de}`))?.b || null })));
  // Deux envois au même instant peuvent s'effacer l'un l'autre : la fenêtre oubliée recommence.
  return { n: head.n, direct, renvoyer: v > (head.d[moi]?.v || 0) };
}

// === LIRE : les paquets rangés après le numéro n. sonder : ne pas se fier au relais, chercher jusqu'au bout ===
async function readAfter({ id, n, sonder }) {
  const head = await headOf(id), known = sonder || head.n === null ? Infinity : head.n;
  const paquets = [];
  let last = n, size = 0, width = 1, end = false;
  while (!end && last < known && size < 1000000) { // Vercel refuse les réponses de plus de 4,5 Mo
    const group = Array.from({ length: Math.min(width, known - last) }, (_, i) => read(`${id}/${last + 1 + i}`));
    for (const b of await Promise.all(group)) {
      if (b === null) { end = true; break; }
      paquets.push({ n: ++last, b });
      size += b.length;
    }
    width = Math.min(8, width * 2);
  }
  if (end && head.n !== last) await changeHead(id, h => { h.n = last; });
  return { paquets, suite: !end && last < known };
}

// === RANGER : un paquet de plus au coffre ===
async function store({ id, n, b }) {
  let k = Math.max((await headOf(id)).n || 0, n) + 1;
  for (const stop = k + 40; !(await writeNew(`${id}/${k}`, b)); k++) if (k >= stop) throw refuse(503, 'panne');
  await changeHead(id, h => { h.n = Math.max(h.n || 0, k); });
  return { n: k };
}

async function copy({ id, i, b }) {
  if (!b) return { b: await read(`${id}/copie-${i}`) };
  await write(`${id}/copie-${i}`, b, true);
  return { ok: true };
}

// === LES FICHIERS JOINTS : un morceau par écriture, relu seulement quand un autre appareil en a besoin ===
const deposit = async ({ id, f, i, b }) => { await write(`${id}/f-${f}-${i}`, b, true); return { ok: true }; };
const fetchPart = async ({ id, f, i }) => ({ b: await read(`${id}/f-${f}-${i}`) });

const ACTIONS = { activer: activate, suivre: follow, lire: readAfter, ranger: store, copie: copy, deposer: deposit, reprendre: fetchPart };
const SIZES = { suivre: 400000, deposer: 4100000 }; // Vercel refuse les demandes de plus de 4,5 Mo
const whole = x => Number.isInteger(x) && x >= 0 && x < 1e7;
const isValid = q => Object.hasOwn(ACTIONS, q.action) && /^[0-9a-f]{32}$/.test(q.id)
  && (q.b === undefined || (typeof q.b === 'string' && q.b.length > 0 && q.b.length < (SIZES[q.action] || 3000000)))
  && (q.action !== 'suivre' || (/^[0-9a-z]{8}$/.test(q.moi) && Number.isFinite(q.v)))
  && (!['lire', 'ranger'].includes(q.action) || whole(q.n))
  && (!['ranger', 'deposer'].includes(q.action) || Boolean(q.b))
  && (!['deposer', 'reprendre'].includes(q.action) || (/^[0-9a-z]{10}$/.test(q.f) && whole(q.i) && q.i < 20))
  && (q.action !== 'copie' || (whole(q.i) && q.i < 100));

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!process.env.BLOB_READ_WRITE_TOKEN && !process.env.BLOB_STORE_ID) return res.status(200).json({ ready: false, used: false });
  try {
    if (req.method === 'GET') return res.status(200).json({ ready: true, used: (await allCodes()).length > 0 });
    const q = (typeof req.body === 'string' ? JSON.parse(req.body) : req.body) || {};
    if (req.method !== 'POST' || !isValid(q)) throw refuse(400, 'demande');
    if (q.action === 'activer' ? !allowed(req) : !(await isKnown(q.id))) throw q.action === 'activer' ? refuse(401, 'acces') : refuse(403, 'inconnu');
    return res.status(200).json(await ACTIONS[q.action](q));
  } catch (e) {
    if (e.code && e.status) return res.status(e.status).json({ code: e.code });
    console.error('Synchro :', e.message);
    // Limite gratuite dépassée : Vercel suspend le stockage et répond 403.
    return res.status(502).json({ code: /suspended|\b403\b/i.test(e.message) ? 'limite' : 'panne' });
  }
}
