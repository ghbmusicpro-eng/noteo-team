// ============================================================
// LE CODE DE NOTEO : ce que les agents changent, et ce que le patron décide.
// Un agent écrit une balise <modifier>. Le serveur (api/code.js) applique le changement sur une copie à part et
// Vercel en fait une version test. Le patron valide ou refuse, et peut revenir en arrière plus tard.
// Ce fichier gère aussi le mot de passe du site : tous les appels au serveur passent par post().
// ============================================================

const byId = id => document.getElementById(id);
const code = { ready: false, missing: [], locked: false, open: true, site: 'https://project-noteo.vercel.app' }; // site : Noteo, la version en ligne

// === MOT DE PASSE : demandé une fois, puis retenu par ce navigateur ===
const KEY_STORE = 'noteo-team-cle';
let siteKey = '', asking = null;
try { siteKey = localStorage.getItem(KEY_STORE) || ''; } catch { /* il sera redemandé à chaque visite */ }
const keyHeader = () => ({ 'x-mot-de-passe': encodeURIComponent(siteKey) });

async function post(url, body, signal) {
  for (;;) {
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...keyHeader() }, body: JSON.stringify(body), signal });
    if (res.status !== 401) return res;
    await askPassword();
  }
}

const readCode = async () => Object.assign(code, await (await fetch('/api/code', { headers: keyHeader() })).json());

function askPassword() {
  return asking ||= new Promise((resolve, reject) => {
    byId('lockError').hidden = true;
    byId('lock').showModal();
    byId('lockForm').onsubmit = async e => {
      e.preventDefault();
      siteKey = byId('lockInput').value.trim();
      try { await readCode(); } catch { code.open = false; }
      if (!code.open) { byId('lockError').hidden = false; return; }
      try { localStorage.setItem(KEY_STORE, siteKey); } catch { /* redemandé à la prochaine visite */ }
      byId('lock').close();
    };
    byId('lock').onclose = () => {
      asking = null;
      if (code.open) resolve();
      else reject(new Error(ERROR_TEXT.acces));
    };
  });
}

// Au démarrage : le serveur a-t-il la clé GitHub ? Faut-il un mot de passe ?
async function startCode() {
  try {
    await readCode();
    if (!code.open) await askPassword();
  } catch { /* serveur injoignable ou mot de passe refusé : les agents proposent leur code par écrit */ }
  if (!code.ready) return;
  readSituation();
  for (const [id, list] of Object.entries(chats)) list.forEach(m => m.change && (m.change.live === 'attente' ? followOnline(id, m) : watchChange(id, m)));
}

// === OÙ EN EST NOTEO : relu avant chaque réponse d'un agent, pour qu'il sache ce qui est vraiment en ligne ===
let situation = null, situationAt = 0, readingSituation = null;
function readSituation(fresh) {
  if (!code.ready || (!fresh && Date.now() - situationAt < 20000)) return Promise.resolve();
  return readingSituation ||= post('/api/code', { action: 'situation' }).then(res => res.ok && res.json())
    .then(s => { if (s) { situation = s; situationAt = Date.now(); } }).catch(() => { /* on garde la dernière connue */ }).finally(() => { readingSituation = null; });
}

const whenOf = at => new Date(at).toLocaleString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
function situationText() {
  if (!situation) return '';
  const { site, online, waiting } = situation;
  const last = { prete: 'La dernière mise en ligne a réussi.', attente: 'La dernière mise en ligne se prépare : encore une ou deux minutes.', ratee: "La dernière mise en ligne a échoué : l'ancienne version reste en ligne." }[site.preview];
  const test = { prete: 'prête', attente: 'se prépare', ratee: 'ne se construit pas' };
  return `OÙ EN EST NOTEO, LU À L'INSTANT
Le site en ligne : ${site.link}. ${last}
Déjà en ligne, du plus récent au plus ancien :
${online.map(c => `- ${c.title} (${whenOf(c.at)})`).join('\n')}
Versions test, pas encore en ligne : ${waiting.length ? `\n${waiting.map(w => `- n°${w.number}, ${w.title} : ${test[w.preview]}${w.link ? `, ${w.link}` : ''}`).join('\n')}` : 'aucune.'}
Lis ceci avant de dire ce qui est fait, en ligne ou à déployer. Si ce que le patron demande est déjà en ligne, commence par « C'est déjà fait », dis en une phrase ce qu'il va y trouver, et donne le lien. Ne demande rien à un collègue.`;
}

// === CE QU'UN AGENT ÉCRIT ===
// <modifier titre="…"><fichier chemin="…"><avant>…</avant><apres>…</apres></fichier></modifier>
// Pour mettre un fichier du patron dans Noteo : <fichier chemin="public/noteo/logo.png" joint="joint/abc-logo.png"></fichier>
const inner = s => s.replace(/^[ \t]*\r?\n/, '').replace(/\r?\n[ \t]*$/, '');
// Un agent écrit parfois plusieurs balises <fichier> pour le même fichier : tous ses passages comptent.
function onePerPath(files) {
  const seen = new Map();
  for (const f of files) {
    const same = seen.get(f.path);
    if (same?.content !== undefined && f.edits) { // un nouveau fichier, corrigé aussitôt
      for (const { before, after } of f.edits) same.content = same.content.replace(before, () => after);
      continue;
    }
    if (!same?.edits || !f.edits) { seen.set(f.path, f); continue; }
    for (const e of f.edits) { // le même passage redonné : le dernier compte
      const twin = same.edits.find(x => x.before === e.before);
      if (twin) twin.after = e.after; else same.edits.push({ ...e });
    }
  }
  return [...seen.values()];
}
// Un changement écrit en plusieurs fois, entre deux lectures : tout part ensemble.
const joinChanges = (a, b) => (!a || !b ? a || b : { title: b.title || a.title, files: onePerPath([...a.files, ...b.files]), closed: a.closed && b.closed });

function parseChange(attrs, body, closed) {
  const files = [...body.replace(/<fichier\b([^>]*?)\/>/gi, '<fichier$1></fichier>').matchAll(/<fichier\b([^>]*)>([\s\S]*?)<\/fichier>/gi)].map(([, about, text]) => {
    const path = readAttr(about, 'chemin').replace(/^\.?\//, ''), whole = /<contenu>([\s\S]*?)<\/contenu>/i.exec(text), joint = readAttr(about, 'joint');
    if (joint) return { path, joint: /^joint\//i.test(joint) ? joint : `joint/${joint}` };
    if (whole) return { path, content: `${inner(whole[1])}\n` };
    return { path, edits: [...text.matchAll(/<avant>([\s\S]*?)<\/avant>\s*<apr[eè]s>([\s\S]*?)<\/apr[eè]s>/gi)].map(([, before, after]) => ({ before: inner(before), after: inner(after) })) };
  });
  return { title: readAttr(attrs, 'titre'), files: onePerPath(files), closed };
}

const openChange = id => (chats[id] || []).findLast(m => m.change?.state === 'ouvert' && !m.change.stale); // stale : dépassé, à refaire à partir du code actuel

// La version du code à lire : celle de son changement en cours, sinon le vrai code du moment.
async function codeVersion(id) {
  if (!code.ready) return 'HEAD';
  try { return (await (await post('/api/code', { action: 'tete', number: openChange(id)?.change.number })).json()).sha || 'HEAD'; }
  catch { return 'HEAD'; }
}

// Le serveur relit le code comme l'outil d'un développeur (api/verif.js). S'il ne répond pas, le changement part quand même.
async function codeErrors(files, version) {
  const code = files.filter(f => !f.base64 && /\.tsx?$/.test(f.path));
  if (!code.length) return [];
  try { return (await (await post('/api/code', { action: 'verifier', files: code, version })).json()).errors || []; }
  catch { return []; }
}

// Applique le changement. Renvoie { change }, ou { error, fixable } si l'agent peut corriger. broken : le changement est bon à garder, il manque quelque chose.
// last : dernier essai. Le changement part même avec une erreur, et le patron la voit.
async function sendChange(id, { title, files, closed }, last) {
  title ||= 'Changement';
  if (!closed) return { error: 'ta balise <modifier> est coupée, elle n\'a pas de fin. Fais un changement plus petit', fixable: true };
  if (!files.length || files.some(f => !f.path || (f.edits && !f.edits.length))) return { error: 'il manque un <fichier chemin="…">, ou ses parties <avant> et <apres>', fixable: true };
  const before = openChange(id);
  try {
    files = await Promise.all(files.map(async file => (file.joint ? { path: file.path, base64: await bytesForCode(file.joint) } : file)));
    if (files.reduce((n, f) => n + (f.base64?.length || 0), 0) > 4000000) return { error: 'ces fichiers sont trop lourds pour un seul changement : 3 Mo au maximum', fixable: true };
    const errors = await codeErrors(files, await codeVersion(id));
    if (errors.length && !last) return { error: errors.join('\n'), broken: true, fixable: true };
    const res = await post('/api/code', { action: 'proposer', title: `${nameOf(id)} : ${title}`, files, number: before?.change.number });
    const data = await res.json();
    if (!res.ok) return { error: data.error, fixable: data.code === 'edition' };
    for (const m of chats[id] || []) { // les versions que celle-ci complète ou remplace
      if (m.change?.state !== 'ouvert' || (m !== before && !m.change.stale)) continue;
      m.change.state = 'suite';
      save(id, m);
    }
    return { change: { ...data, title, paths: files.map(f => f.path), state: 'ouvert', preview: 'attente', since: Date.now(), ...(errors.length && { errors }) } };
  } catch (e) { return { error: e.message || ERROR_TEXT.reseau, fixable: e.fixable }; }
}

// Un fichier du patron, tel quel, pour le mettre dans le projet.
async function bytesForCode(path) {
  const { f, inside } = parseJoint(path), { base64, entriesOf } = await readers();
  if (!f) throw Object.assign(new Error(`il n'y a pas de fichier « ${path} »`), { fixable: true });
  const entries = inside && entriesOf(await bytesOf(f)), entry = entries && (entries[inside - 1] || entries.find(e => e.path.endsWith(inside)));
  return base64(new Blob([entry ? await entry.open() : await bytesOf(f)]));
}

// === LA VERSION TEST ===
const watched = new Set();
async function watchChange(id, m) {
  const c = m.change;
  if (watched.has(m.key)) return;
  watched.add(m.key);
  while (c.state === 'ouvert' && c.preview === 'attente') {
    try {
      const res = await post('/api/code', { action: 'etat', number: c.number });
      const info = await res.json();
      if (res.ok && c.state === 'ouvert') Object.assign(c, info);
    } catch { /* on réessaie juste après */ }
    if (c.state === 'ouvert' && c.preview === 'attente') {
      if (Date.now() - c.since > 15 * 60000) c.preview = 'perdue';
      else await new Promise(r => setTimeout(r, 6000));
    }
  }
  watched.delete(m.key);
  changed(id, m);
  if (c.state !== 'ouvert') return;
  if (c.auto && c.preview === 'prete' && !c.errors) return decideChange(id, m, 'valider'); // le patron a déjà demandé la mise en ligne
  const text = { prete: `La version test est prête : ${c.title}.`, ratee: `La version test ne marche pas : ${c.title}.`, perdue: `Pas de nouvelles de la version test : ${c.title}.` }[c.preview];
  roomHears(id, { text });
  notifyBoss(id, text, `${nameOf(id)} attend votre accord`);
}

function changed(id, m) {
  save(id, m);
  refreshChat(id);
  paintStatus(id);
  if (byId('codeBox').open) paintCodeBox();
}

// === LA DÉCISION DU PATRON ===
async function decideChange(id, m, action) {
  const c = m.change;
  c.busy = true;
  c.error = '';
  changed(id, m);
  try {
    const res = await post('/api/code', { action, number: c.number });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);
    c.state = data.state;
  } catch (e) {
    c.error = e.message;
    c.stale = /a changé entre-temps/.test(e.message);
  }
  c.busy = false;
  if (c.state === 'valide') followOnline(id, m);
  changed(id, m);
}

// Après l'accord, on suit la mise en ligne jusqu'au bout, puis on prévient le patron.
const followed = new Set();
async function followOnline(id, m) {
  const c = m.change;
  if (followed.has(m.key)) return;
  followed.add(m.key);
  if (c.live !== 'attente') { c.live = 'attente'; c.since = Date.now(); }
  while (c.live === 'attente') {
    await new Promise(r => setTimeout(r, 6000));
    await readSituation(true);
    if (situation && situation.site.preview !== 'attente') c.live = situation.site.preview;
    else if (Date.now() - c.since > 15 * 60000) c.live = 'perdue';
  }
  followed.delete(m.key);
  changed(id, m);
  if (c.state !== 'valide') return;
  const text = c.live === 'prete' ? `C'est en ligne : ${c.title}.` : `La mise en ligne n'a pas abouti : ${c.title}.`;
  roomHears(id, { text });
  notifyBoss(id, text, c.live === 'prete' ? 'Noteo est à jour' : 'Mise en ligne à revoir');
}

// === UN AGENT MET EN LIGNE, à la demande du patron ===
const cardOf = number => Object.entries(chats).flatMap(([id, list]) => list.filter(m => m.change?.number === number && m.change.state !== 'suite').map(m => ({ id, m }))).at(-1);

// Met en ligne la version test de ce numéro, sinon celle de l'agent, sinon la plus récente. Renvoie ce que l'agent doit savoir pour répondre.
async function goLive(id, number) {
  await readSituation(true);
  if (!situation) return "GitHub ne répond pas : rien n'a été mis en ligne. Dis-le au patron en une phrase.";
  const { site, online, waiting } = situation, mine = openChange(id)?.change.number;
  const target = waiting.find(w => w.number === number) || waiting.find(w => w.number === mine) || waiting[0];
  if (!target) return `Aucune version test n'attend : tout ce que l'équipe a fait est déjà en ligne sur ${site.link}. Le dernier changement : « ${online[0].title} », ${whenOf(online[0].at)}. Dis-le au patron en une phrase, avec le lien.`;
  const card = cardOf(target.number), who = card && card.id !== id ? nameOf(card.id) : '';
  if (target.preview === 'ratee') return `« ${target.title} » n'est pas en ligne : cette version ne se construit pas, elle a une erreur. ${who ? `Demande à ${who} de la corriger, avec <envoyer>.` : 'Corrige-la maintenant avec <modifier>.'}`;
  if (target.preview === 'attente') {
    if (!card) return `« ${target.title} » n'est pas encore en ligne : cette version se construit encore, une ou deux minutes. Dis-le au patron.`;
    card.m.change.auto = true;
    changed(card.id, card.m);
    watchChange(card.id, card.m);
    return `« ${target.title} » se construit encore. L'application la mettra en ligne toute seule dès qu'elle est prête, dans une ou deux minutes, et le patron sera prévenu. Dis-le-lui en une phrase.`;
  }
  let error = '';
  if (card) {
    await decideChange(card.id, card.m, 'valider');
    if (card.m.change.state !== 'valide') error = card.m.change.error || 'GitHub a refusé';
  } else {
    try {
      const res = await post('/api/code', { action: 'valider', number: target.number }), data = await res.json();
      if (!res.ok) error = data.error;
    } catch (e) { error = e.message; }
  }
  if (/a changé entre-temps/.test(error)) return `« ${target.title} » n'est pas en ligne : le code a changé entre-temps au même endroit. ${who ? `Demande à ${who} de refaire ce changement à partir du code actuel, avec <envoyer>.` : 'Refais ce changement maintenant à partir du code actuel, avec <modifier> et <deployer></deployer>.'}`;
  if (error) return `« ${target.title} » n'est pas en ligne : ${error}. Dis-le au patron en une phrase.`;
  return `C'est fait : « ${target.title} » est validé. Il sera visible sur ${site.link} dans une ou deux minutes, et le patron sera prévenu. Dis-le-lui en une phrase, avec le lien.`;
}

// Le patron demande d'essayer ou de vérifier : tout le code est relu, et on regarde si le site est construit et s'il répond.
async function checkNoteo(number) {
  try {
    const res = await post('/api/code', { action: 'controler', number }), data = await res.json();
    if (!res.ok) throw new Error(data.error);
    const { errors, preview, link, up } = data, what = number ? `La version test n°${number}` : 'La version en ligne';
    return `Résultat de la vérification, faite à l'instant.
- Le code : ${!errors ? 'la relecture n\'a pas pu se faire cette fois.' : errors.length ? `${errors.length} erreur${errors.length > 1 ? 's' : ''}.\n${errors.join('\n')}` : 'relu en entier, aucune erreur.'}
- ${what} : ${{ prete: 'construite sans erreur', attente: 'encore en construction', ratee: 'ne se construit pas' }[preview]}.${link ? ` ${link}` : ''}
- Le site en ligne : ${up ? 'il répond.' : 'il ne répond pas.'}
Personne n'a cliqué dans l'application ni écouté le son.${errors?.length || preview === 'ratee' ? ' Corrige maintenant ces erreurs avec <modifier>.' : ''} Donne le résultat au patron simplement, en une ou deux phrases, sans terme technique, avec le lien pour l'essayer.`;
  } catch (e) { return `La vérification n'a pas pu se faire (${e.message || ERROR_TEXT.reseau}). Dis-le au patron en une phrase.`; }
}

const CHANGE_TEXT = {
  attente: '⏳ La version test se prépare, une à deux minutes…',
  prete: '🟢 La version test est prête. Regardez-la, puis décidez.',
  ratee: "⚠️ La version test ne marche pas. Le vrai code n'a pas bougé.",
  perdue: "⚠️ Vercel ne donne pas de nouvelles de la version test. Le vrai code n'a pas bougé.",
  valide: '✅ C\'est en ligne dans Noteo.',
  refuse: "❌ Refusé. Le vrai code n'a pas bougé.",
  annule: "↩️ Annulé. L'ancienne version revient dans une ou deux minutes.",
  suite: '⤵️ Complété par un changement plus récent.'
};

function renderChange(id, m) {
  const c = m.change, open = c.state === 'ouvert';
  const online = c.state === 'valide' && c.live; // la mise en ligne, après l'accord
  const text = online === 'attente' ? '✅ Validé. Mise en ligne en cours, une ou deux minutes…'
    : online === 'ratee' || online === 'perdue' ? "⚠️ Validé, mais la mise en ligne n'a pas abouti. L'ancienne version reste en ligne."
    : open && c.stale ? '⚠️ Le code a changé entre-temps au même endroit. Il faut refaire ce changement.'
    : open && c.auto && c.preview === 'attente' ? '⏳ La version test se prépare. Elle ira en ligne toute seule dès qu\'elle sera prête.'
    : CHANGE_TEXT[open ? c.preview : c.state];
  const button = (action, label, look = '') => `<button type="button" class="${look}" data-change="${action}" data-of="${id}" data-key="${m.key}"${c.busy ? ' disabled' : ''}>${label}</button>`;
  const buttons = [
    open && c.preview === 'prete' && c.link && `<a class="see" href="${esc(c.link)}" target="_blank" rel="noopener">Voir la version test</a>`,
    open && c.preview === 'prete' && !c.stale && button('valider', 'Mettre en ligne', 'yes'),
    c.state === 'valide' && online !== 'attente' && `<a class="see" href="${esc(code.site)}" target="_blank" rel="noopener">Ouvrir Noteo</a>`,
    open && c.stale && button('refaire', `Demander à ${esc(nameOf(id))} de le refaire`, 'yes'),
    (open ? c.preview === 'ratee' || c.errors : online === 'ratee') && button('corriger', `Demander à ${esc(nameOf(id))} de corriger`, 'yes'),
    open && c.preview === 'perdue' && button('verifier', 'Vérifier encore'),
    open && button('refuser', 'Refuser'),
    c.state === 'valide' && button('annuler', 'Revenir en arrière')
  ].filter(Boolean).join('');
  return `<div class="change ${open ? c.preview : c.state}">
    <div class="mock-top"><strong>${esc(c.title)}</strong>${open || c.state === 'valide' ? button('modifier', `${svg(ICON.pencil)}Modifier`, 'mock-edit') : ''}</div>
    <span class="files">${c.paths.map(esc).join(', ')} · <a href="${esc(c.url)}/files" target="_blank" rel="noopener">voir le code</a></span>
    <span>${c.busy ? '⏳ Un instant…' : text}</span>
    ${open && c.errors ? '<span class="wrong">⚠️ À la relecture, il reste une erreur dans ce code. Faites-la corriger avant de la mettre en ligne.</span>' : ''}
    ${c.error && !c.stale ? `<span class="wrong">⚠️ ${esc(c.error)}.</span>` : ''}
    ${buttons ? `<div class="buttons">${buttons}</div>` : ''}</div>`;
}

document.addEventListener('click', e => {
  const b = e.target.closest('[data-change]');
  if (!b) return;
  const id = b.dataset.of, m = chats[id].find(x => x.key === b.dataset.key);
  if (['corriger', 'refaire', 'modifier'].includes(b.dataset.change) && byId('codeBox').open) { byId('codeBox').close(); freeLayer(); }
  if (b.dataset.change === 'refaire') { selectAgent(id); bossSays(id, `Le code de Noteo a changé entre-temps. Refaites « ${m.change.title} » à partir du code actuel, s'il vous plaît.`); }
  else if (b.dataset.change === 'modifier') { // le vrai Noteo ne se retouche pas à la main : l'agent en montre l'écran, avec « Modifier » (voir edit.js)
    selectAgent(id);
    bossSays(id, `Montrez-moi en maquette l'écran de « ${m.change.title} », fidèle à cette version, pour que je puisse le modifier moi-même.`, { quote: quoteOf(id, m) });
  } else if (b.dataset.change === 'corriger') { selectAgent(id); bossSays(id, m.change.errors ? `Il reste une erreur dans « ${m.change.title} ». Corrigez-la, s'il vous plaît.\n${m.change.errors.join('\n')}` : `La version test de « ${m.change.title} » ne marche pas, elle ne se construit pas. Corrigez-la, s'il vous plaît.`); }
  else if (b.dataset.change === 'verifier') { m.change.preview = 'attente'; m.change.since = Date.now(); changed(id, m); watchChange(id, m); }
  else decideChange(id, m, b.dataset.change);
});

// Ce que l'agent apprend de la décision, à sa prochaine réponse.
const changeNews = c => `[Application] Ton changement « ${c.title} » : ${{
  ouvert: { attente: "il est appliqué sur une version test, qui se prépare.", prete: "il est sur une version test. Le patron n'a pas encore décidé.", ratee: 'la version test ne se construit pas : il y a une erreur dans ton code.', perdue: "il est appliqué, mais la version test n'arrive pas." }[c.preview],
  valide: { attente: 'le patron a validé, la mise en ligne est en cours.', ratee: "le patron a validé, mais la mise en ligne a échoué.", perdue: "le patron a validé, mais la mise en ligne n'arrive pas." }[c.live] || 'le patron a validé, il est en ligne.', refuse: "le patron a refusé, le vrai code n'a pas changé.",
  annule: "le patron est revenu en arrière, il n'est plus dans le vrai code.", suite: 'tu l\'as complété ensuite.'
}[c.state]}`;

// === FENÊTRE « CODE » : le guide de connexion, puis tous les changements ===
const TOKEN_PAGE = 'https://github.com/settings/personal-access-tokens/new?name=Noteo%20Team&description=Acces%20de%20mes%20agents%20au%20code%20de%20Noteo&target_name=ghbmusicpro-eng&expires_in=365&contents=write&pull_requests=write';
const VERCEL_PAGE = 'https://vercel.com/ghb16/noteo-teamchat';

function paintCodeBox() {
  const all = Object.entries(chats).flatMap(([id, list]) => list.filter(m => m.change && m.change.state !== 'suite').map(m => ({ id, m }))).sort((a, b) => (a.m.key < b.m.key ? 1 : -1));
  const link = (url, label) => `<a href="${url}" target="_blank" rel="noopener">${label}</a>`;
  const guide = `<p class="hint">Vos agents lisent le vrai code de Noteo. Pour qu'ils puissent aussi le modifier, il manque ${esc(new Intl.ListFormat('fr').format(code.missing))} sur Vercel.</p>
    <ol class="guide">
      <li>Créez la clé GitHub avec ${link(TOKEN_PAGE, 'cette page déjà remplie')}. Dans « Repository access », choisissez <b>Only select repositories</b> puis <b>project-noteo</b>. Cliquez sur <b>Generate token</b> et copiez la clé.</li>
      <li>Ouvrez ${link(`${VERCEL_PAGE}/settings/environment-variables`, 'les réglages de votre site')} et ajoutez <b>GITHUB_TOKEN</b> (la clé copiée) et <b>MOT_DE_PASSE</b> (un mot de passe que vous inventez, 10 caractères au moins).</li>
      <li>Ouvrez ${link(`${VERCEL_PAGE}/deployments`, 'la liste des déploiements')}. Sur le premier de la liste, cliquez sur <b>⋯</b> puis <b>Redeploy</b>, et rechargez cette page.</li>
    </ol>`;
  byId('codeBody').innerHTML = (code.missing.length ? guide : `<p class="hint good">Vos agents peuvent modifier Noteo. Chaque changement passe par une version test. Il va en ligne quand vous appuyez sur « Mettre en ligne », ou quand vous le demandez à un agent. ${link(esc(code.site), 'Ouvrir Noteo')}</p>`)
    + (all.length ? all.map(({ id, m }) => `<div class="change-row">${getAvatar(agentOf(id))}<div><span class="hint">${esc(nameOf(id))}, ${esc(dayOf(m).toLowerCase())} à ${esc(m.time)}</span>${renderChange(id, m)}</div></div>`).join('') : '<p class="none">Aucun changement pour le moment.</p>');
}

byId('codeBtn').addEventListener('click', () => { paintCodeBox(); openBox('codeBox'); });
byId('codeClose').addEventListener('click', goBack);
