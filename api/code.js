// Les changements de code faits par les agents, sur le vrai dépôt GitHub de Noteo.
// Chaque changement vit sur une copie à part (une branche et une « pull request ») : le vrai code ne bouge que si le patron valide.
//   GET                                               -> { ready, missing, locked, open, site }
//   POST { action: 'situation' }                      -> { sha, site, online, waiting, files, images }  ce qui est en ligne, ce qui attend
//   POST { action: 'controler', number }              -> { errors, preview, link, up }  relecture de tout le code, et état du site
//   POST { action: 'tete', number }                   -> { sha }  version du code à lire
//   POST { action: 'verifier', files, version }       -> { errors }  relecture du code avant l'envoi (voir verif.js)
//   POST { action: 'proposer', title, files, number } -> { number, sha, url }  number : changement déjà ouvert à compléter
//   POST { action: 'source', number, version, files } -> { sha, files, big, added }  tout le code d'une version, avec un changement pas encore envoyé (voir essai.js)
//   POST { action: 'etat', number }                   -> { state, sha }
//   POST { action: 'relancer' }                       -> { sha }  redemande à Vercel la mise en ligne qu'il a refusée
//   POST { action: 'valider' | 'refuser' | 'annuler' | 'rouvrir', number } -> { state }  rouvrir : reprendre un changement refusé
// Il faut deux variables sur Vercel : GITHUB_TOKEN (la clé GitHub) et MOT_DE_PASSE (le site est public).
import { createHash, timingSafeEqual } from 'node:crypto';
import { audit, pieces, verify } from './verif.js';

const REPO = process.env.GITHUB_REPO || 'ghbmusicpro-eng/project-noteo';
const GITHUB = process.env.GITHUB_API || 'https://api.github.com';
const SITE = process.env.NOTEO_URL || `https://${REPO.split('/')[1]}.vercel.app`; // Noteo, la version en ligne
const wait = ms => new Promise(r => setTimeout(r, ms));

// === MOT DE PASSE : s'il est défini, tout le site le demande (voir aussi chat.js) ===
const hash = s => createHash('sha256').update(s).digest();
export function allowed(req) {
  const secret = process.env.MOT_DE_PASSE;
  if (!secret) return true;
  try { return timingSafeEqual(hash(decodeURIComponent(req.headers['x-mot-de-passe'] || '')), hash(secret)); }
  catch { return false; }
}

// Erreur à montrer telle quelle. code « edition » : c'est l'agent qui doit corriger son changement.
const problem = (message, code = 'github') => Object.assign(new Error(message), { code, shown: true });

async function github(path, { method = 'GET', body, raw } = {}) {
  const res = await fetch(path === '/graphql' ? GITHUB + path : `${GITHUB}/repos/${REPO}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${process.env.GITHUB_TOKEN}`,
      Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'noteo-team'
    },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(25000)
  });
  const text = await res.text();
  if (res.ok) return raw ? text : text ? JSON.parse(text) : null;
  if (res.status === 401) throw problem('la clé GitHub est refusée ou expirée');
  if (res.status === 403 && /not accessible/i.test(text)) throw problem("la clé GitHub n'a pas le droit d'écrire. Il lui faut « Contents » et « Pull requests » en lecture et écriture, sur project-noteo");
  let message = text.slice(0, 200);
  try { message = JSON.parse(text).message; } catch { /* réponse non JSON : on garde le début du texte */ }
  throw Object.assign(new Error(`GitHub a répondu ${res.status} : ${message}`), { status: res.status });
}

const pull = number => github(`/pulls/${Number(number)}`);
const headOf = async branch => (await github(`/git/ref/heads/${branch}`)).object.sha;

// === PROPOSER ===
async function fileAt(path, sha) {
  try { return await github(`/contents/${path.split('/').map(encodeURIComponent).join('/')}?ref=${sha}`, { raw: true }); }
  catch (e) { if (e.status === 404) return null; throw e; }
}

// Le nouveau texte d'un fichier. old : son texte actuel, null s'il n'existe pas.
function edited({ path, content, edits }, old) {
  if (content !== undefined) {
    // Refaire un fichier entier : seulement s'il est court, sinon l'agent n'en a lu qu'une partie et le reste serait perdu.
    if (old?.length > 25000) throw problem(`${path} est trop long pour être refait en entier : change seulement les passages concernés, avec <avant> et <apres>`, 'edition');
    if (old?.length > content.length * 3) throw problem(`ton <contenu> est bien plus court que ${path} : donne tout le fichier, ou seulement les passages qui changent avec <avant> et <apres>`, 'edition');
    return old?.includes('\r\n') ? content.replace(/\r?\n/g, '\r\n') : content;
  }
  if (old === null) throw problem(`${path} n'existe pas`, 'edition');
  let text = old.replace(/\r\n/g, '\n');
  for (const { before, after } of edits) {
    const parts = before ? text.split(before) : [];
    if (parts.length === 2) { text = parts.join(after); continue; }
    const where = `« ${before.trim().slice(0, 80)} »`;
    throw problem(parts.length > 2
      ? `dans ${path}, le passage ${where} apparaît ${parts.length - 1} fois : ajoute les lignes autour pour qu'il soit unique`
      : `dans ${path}, le passage ${where} est introuvable : recopie-le exactement comme dans le fichier`, 'edition');
  }
  return old.includes('\r\n') ? text.replace(/\n/g, '\r\n') : text;
}

async function newContent(file, sha) {
  const { path, base64 } = file;
  if (!/^[\w@.-]+(\/[\w@.-]+)*$/.test(path) || path.includes('..') || path.startsWith('.github/')) throw problem(`le chemin « ${path} » n'est pas autorisé`, 'edition');
  if (base64) return { sha: (await github('/git/blobs', { method: 'POST', body: { content: base64, encoding: 'base64' } })).sha }; // une image, un son…
  return { content: edited(file, await fileAt(path, sha)) };
}

async function propose({ title, files, number }) {
  const { default_branch: main } = await github('');
  const current = number ? await pull(number) : null;
  const open = current?.state === 'open' ? current : null; // un changement déjà validé ou refusé ne se complète plus
  const branch = open ? open.head.ref : `equipe-${Date.now().toString(36)}`;
  const parent = await headOf(open ? branch : main);
  const tree = [];
  if (new Set(files.map(f => f.path)).size < files.length) throw problem('le même fichier est donné deux fois : regroupe tous ses passages dans une seule balise <fichier>', 'edition'); // sinon GitHub ne garderait que le dernier
  for (const file of files) tree.push({ path: file.path, mode: '100644', type: 'blob', ...await newContent(file, parent) });
  const base = (await github(`/git/commits/${parent}`)).tree.sha;
  const next = (await github('/git/trees', { method: 'POST', body: { base_tree: base, tree } })).sha;
  if (next === base) throw problem('ce changement ne modifie rien', 'edition');
  const { sha } = await github('/git/commits', { method: 'POST', body: { message: title, tree: next, parents: [parent] } });
  if (open) {
    await github(`/git/refs/heads/${branch}`, { method: 'PATCH', body: { sha } });
    return { number: open.number, url: open.html_url, sha };
  }
  await github('/git/refs', { method: 'POST', body: { ref: `refs/heads/${branch}`, sha } });
  const pr = await github('/pulls', { method: 'POST', body: { title, head: branch, base: main, body: 'Changement préparé depuis Noteo Team.' } });
  return { number: pr.number, url: pr.html_url, sha };
}

// === OÙ EN EST UN CHANGEMENT ===
async function state(number) {
  const pr = await pull(number);
  if (pr.state !== 'open') return { state: pr.merged ? 'valide' : 'refuse', sha: pr.head.sha };
  return { state: 'ouvert', sha: pr.head.sha };
}

// Vercel construit la version en ligne et le dit sur GitHub. « limite » : il a refusé, parce que la limite gratuite du jour est atteinte. Le code n'y est pour rien.
async function built({ sha }) {
  const { statuses } = await github(`/commits/${sha}/status`);
  const name = REPO.split('/')[1];
  const sites = statuses.filter(s => s.context.startsWith('Vercel')).sort((a, b) => b.context.endsWith(name) - a.context.endsWith(name));
  const own = sites[0]?.context.endsWith(name) && sites[0]; // d'autres projets Vercel suivent le même code : c'est celui de Noteo qui compte
  const site = own || sites.find(s => s.state === 'success') || sites.find(s => s.state === 'pending') || sites[0];
  return { preview: !site || site.state === 'pending' ? 'attente' : site.state === 'success' ? 'prete' : /rate.?limit|retry in|too many/i.test(site.description || '') ? 'limite' : 'ratee', at: site?.updated_at };
}

// === OÙ EN EST NOTEO : ce qui est en ligne, ce qui attend, et les fichiers qui existent ===
const PICTURE = /^public\/(?!videos\/|voices\/).+\.(?:svg|png|webp|jpe?g|gif)$/i; // proposées au patron quand il retouche un visuel
const READABLE = /^(?:(?:src|electron|tests|\.github)\/.+\.(?:ts|cjs|mjs|js|css|html|yml|json)|[\w.-]+\.(?:md|html|json|ts))$/;
async function situation() {
  const { default_branch: main } = await github('');
  const [commits, pulls] = await Promise.all([github(`/commits?sha=${encodeURIComponent(main)}&per_page=10`), github('/pulls?state=open&sort=updated&direction=desc&per_page=8')]);
  const [{ sha }] = commits;
  const [{ tree }, site] = await Promise.all([github(`/git/trees/${sha}?recursive=1`), built({ sha })]);
  const waiting = pulls.map(pr => ({ number: pr.number, title: pr.title }));
  return {
    sha, site: { link: SITE, preview: site.preview, at: site.at }, waiting,
    online: commits.map(c => ({ title: c.commit.message.split('\n')[0], at: c.commit.committer.date })),
    files: tree.filter(f => f.type === 'blob' && READABLE.test(f.path)).map(f => f.path),
    images: tree.filter(f => f.type === 'blob' && PICTURE.test(f.path)).map(f => f.path.slice(7)).slice(0, 300)
  };
}

// Relit tout le code, puis regarde si Vercel l'a construit et si le site répond. errors : null si la relecture n'a pas pu se faire.
async function inspect(number) {
  const pr = number ? await pull(number) : null, main = pr ? '' : (await github('')).default_branch;
  const head = pr ? pr.head : { sha: await headOf(main), ref: main };
  const [errors, site, up] = await Promise.all([ // une version test s'essaie dans la page, voir essai.js
    audit(head.sha).catch(e => { console.error('relecture impossible :', e.message); return null; }), pr ? { preview: 'prete' } : built(head),
    fetch(SITE, { signal: AbortSignal.timeout(10000) }).then(r => r.ok, () => false)]);
  return { errors, preview: site.preview, link: pr ? '' : SITE, up };
}

// === DÉCIDER ===
async function merge(pr) {
  for (let attempt = 1; ; attempt++) {
    try {
      await github(`/pulls/${pr.number}/merge`, { method: 'PUT', body: { merge_method: 'squash', sha: pr.head.sha } });
      break;
    } catch (e) {
      // Juste après la création, GitHub vérifie encore si le changement passe : on lui laisse quelques secondes.
      if (![405, 409].includes(e.status)) throw e;
      if (attempt === 5 || (await pull(pr.number)).mergeable === false) throw problem("le code a changé entre-temps au même endroit. Refusez ce changement et demandez à l'agent de le refaire");
      await wait(1500);
    }
  }
  await dropBranch(pr);
}

const dropBranch = pr => github(`/git/refs/heads/${pr.head.ref}`, { method: 'DELETE' }).catch(() => { /* copie de travail devenue inutile */ });

async function decide(action, number) {
  const pr = await pull(number);
  if (action === 'annuler') {
    if (!pr.merged) throw problem("ce changement n'est pas dans le vrai code, il n'y a rien à annuler");
    const { data, errors } = await github('/graphql', {
      method: 'POST',
      body: { query: 'mutation($id: ID!) { revertPullRequest(input: { pullRequestId: $id }) { revertPullRequest { number } } }', variables: { id: pr.node_id } }
    });
    const undo = data?.revertPullRequest?.revertPullRequest?.number;
    if (!undo) throw problem(`GitHub n'a pas pu revenir en arrière : ${errors?.[0]?.message || 'sans raison'}`);
    await merge(await pull(undo));
    return { state: 'annule' };
  }
  if (action === 'rouvrir') {
    if (pr.merged) return { state: 'valide' };
    if (pr.state !== 'open') { // sa copie a été rangée au moment du refus : on la refait, au même point
      await github('/git/refs', { method: 'POST', body: { ref: `refs/heads/${pr.head.ref}`, sha: pr.head.sha } }).catch(e => { if (e.status !== 422) throw e; });
      await github(`/pulls/${pr.number}`, { method: 'PATCH', body: { state: 'open' } });
    }
    return { state: 'ouvert' };
  }
  if (pr.state !== 'open') return { state: pr.merged ? 'valide' : 'refuse' };
  if (action === 'valider') await merge(pr);
  else {
    await github(`/pulls/${pr.number}`, { method: 'PATCH', body: { state: 'closed' } });
    await dropBranch(pr);
  }
  return { state: action === 'valider' ? 'valide' : 'refuse' };
}

// Tout le code d'une version. added : les images et les sons que ce changement ajoute, pas encore sur le site.
async function source({ number, version, files }) {
  const pr = number ? await pull(number) : null, sha = version || (pr ? pr.head.sha : await headOf((await github('')).default_branch));
  const [code, changed] = await Promise.all([pieces(sha, files, edited), pr ? github(`/pulls/${pr.number}/files?per_page=100`) : []]);
  return { sha, ...code, added: changed.filter(f => f.status !== 'removed' && /^public\/(?!videos\/|voices\/|instruments\/)/.test(f.filename)).map(f => f.filename) };
}

// Vercel ne refait pas tout seul une mise en ligne qu'il a refusée : un commit vide la lui redemande.
async function askAgain() {
  const { default_branch: main } = await github(''), parent = await headOf(main);
  if ((await built({ sha: parent })).preview !== 'limite') return { sha: parent };
  const { tree } = await github(`/git/commits/${parent}`);
  const { sha } = await github('/git/commits', { method: 'POST', body: { message: 'Noteo Team : nouvelle demande de mise en ligne', tree: tree.sha, parents: [parent] } });
  await github(`/git/refs/heads/${main}`, { method: 'PATCH', body: { sha } });
  return { sha };
}

export default async function handler(req, res) {
  const missing = ['GITHUB_TOKEN', 'MOT_DE_PASSE'].filter(name => !process.env[name]);
  const open = allowed(req);
  if (req.method === 'GET') return res.status(200).json({ ready: open && !missing.length, missing, locked: Boolean(process.env.MOT_DE_PASSE), open, site: SITE });
  if (!open) { await wait(600); return res.status(401).json({ error: 'mot de passe incorrect', code: 'acces' }); }
  if (req.body?.action === 'verifier') { // si la relecture ne peut pas se faire, le changement part quand même
    try { return res.status(200).json({ errors: await verify(req.body.files, req.body.version, edited) }); }
    catch (e) { console.error('relecture impossible :', e.message); return res.status(200).json({ errors: [] }); }
  }
  if (missing.length) return res.status(503).json({ error: `il manque ${missing.join(' et ')} sur Vercel`, code: 'reglage' });

  const { action, title, files, number } = req.body || {};
  try {
    if (action === 'tete') return res.status(200).json({ sha: number ? (await pull(number)).head.sha : await headOf((await github('')).default_branch) });
    if (action === 'source') return res.status(200).json(await source({ number, version: req.body.version, files }));
    if (action === 'relancer') return res.status(200).json(await askAgain());
    if (action === 'situation') return res.status(200).json(await situation());
    if (action === 'controler') return res.status(200).json(await inspect(number));
    if (action === 'proposer') return res.status(200).json(await propose({ title: String(title || 'Changement').slice(0, 120), files, number }));
    if (action === 'etat') return res.status(200).json(await state(number));
    if (['valider', 'refuser', 'annuler', 'rouvrir'].includes(action)) return res.status(200).json(await decide(action, number));
    return res.status(400).json({ error: 'action inconnue', code: 'github' });
  } catch (e) {
    return res.status(e.code === 'edition' ? 422 : 502).json({ error: e.shown ? e.message : `GitHub ne répond pas comme prévu (${e.message})`, code: e.code || 'github' });
  }
}
