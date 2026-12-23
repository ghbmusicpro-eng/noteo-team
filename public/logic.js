// ============================================================
// NOTEO TEAM : logique de l'application
//   1. Modèles            5. Balises écrites par les agents
//   2. Mémoire            6. Tours de parole et envois
//   3. Statuts et alertes 7. Affichage
//   4. Appel au modèle    8. Saisie, dictée, démarrage
// Les prompts sont dans prompts.js, l'équipe et les photos dans data.js, les voix dans voice.js,
// les changements du code de Noteo dans changes.js, les appels et les réunions dans room.js.
// ============================================================

const VERSION = 'v8';
const BOSS = 'patron';

// === 1. MODÈLES : Sonnet pour Laïla et les techniques, Haiku pour les autres ===
const SONNET = 'claude-sonnet-5-5';
const HAIKU = 'claude-haiku-5-5';
const AGENT_MODELS = {
  laila: SONNET,
  arjun: SONNET, megan: SONNET, kevin: SONNET, tyler: SONNET, daniel: SONNET,
  jessica: SONNET, tom: SONNET, nina: SONNET, mark: SONNET, chloe: SONNET,
  victor: SONNET, zoe: SONNET, lauren: SONNET, jake: SONNET, sam: SONNET,
  adam: HAIKU, emily: HAIKU, sophie: HAIKU, ethan: HAIKU, carmen: HAIKU
};

// Garde-fous de dépense
const MAX_PARALLEL = 5;        // appels en même temps
const MAX_HISTORY = 20;        // messages relus à chaque réponse
const MAX_READ_ROUNDS = 3;     // allers-retours de lecture par réponse
const MAX_FIXES = 2;           // corrections d'un changement de code qui ne s'applique pas
const MAX_FILES = 4;           // fichiers par lecture
const MAX_READ_CHARS = 100000; // caractères de code lus par réponse
const MAX_COLLEAGUES = 4;      // collègues consultés par réponse
const PAGE = 60;               // messages affichés d'un coup dans une conversation

const REPO_RAW = 'https://raw.githubusercontent.com/ghbmusicpro-eng/project-noteo/';

// === 2. MÉMOIRE ===
// Chaque message est enregistré dans ce navigateur dès qu'il apparaît ou qu'il change, un par un.
// Rien ne s'efface tout seul : ni avec le temps, ni avec une mise à jour, ni avec deux onglets ouverts en même temps.
const OLD_STORE = 'noteo-team-v6'; // mémoire des versions 6 et 7, reprise au premier démarrage
const UNREAD_STORE = 'noteo-team-non-lus';
const chats = chatHistories;   // déclaré dans data.js : { idAgent: [messages] }
let unread = {};               // messages non lus par agent
let currentAgent = null;
const working = {};            // tâches en cours par agent
const retries = new Map();     // message d'erreur -> fonction pour réessayer
let db = null;                 // la base du navigateur, null s'il refuse d'enregistrer

const openMemory = () => new Promise((resolve, reject) => {
  const ask = indexedDB.open('noteo-team', 1);
  ask.onupgradeneeded = () => ask.result.createObjectStore('messages', { keyPath: 'key' });
  ask.onsuccess = () => resolve(ask.result);
  ask.onerror = () => reject(ask.error);
});
const readMemory = () => new Promise((resolve, reject) => {
  const ask = db.transaction('messages').objectStore('messages').getAll();
  ask.onsuccess = () => resolve(ask.result);
  ask.onerror = () => reject(ask.error);
});

function writeMemory(change) {
  if (!db) return;
  const work = db.transaction('messages', 'readwrite');
  work.onabort = () => { document.getElementById('memoryTrouble').hidden = false; }; // disque plein, par exemple
  change(work.objectStore('messages'));
  work.commit?.(); // tout de suite : la page peut se fermer juste après
}
const save = (id, m) => writeMemory(store => store.put({ ...m, agent: id }));
const saveUnread = () => { try { localStorage.setItem(UNREAD_STORE, JSON.stringify(unread)); } catch { /* simple compteur */ } };

function forget(id, m) {
  chats[id] = chats[id].filter(x => x !== m);
  writeMemory(store => store.delete(m.key));
  refreshChat(id);
}

async function loadMemory() {
  try {
    db = await openMemory();
    let saved = await readMemory();
    const old = JSON.parse(localStorage.getItem(OLD_STORE));
    if (!saved.length && old?.chats) {
      saved = Object.entries(old.chats).flatMap(([agent, list]) => list.map(m => ({ ...m, agent })));
      saved.forEach(m => save(m.agent, m));
    }
    saved.sort((a, b) => (a.key < b.key ? -1 : 1)); // la clé commence par l'heure : c'est l'ordre d'arrivée
    for (const { agent, ...m } of saved) (chats[agent] ||= []).push(m);
    unread = JSON.parse(localStorage.getItem(UNREAD_STORE)) || old?.unread || {};
    navigator.storage?.persist?.(); // demande au navigateur de ne jamais faire le ménage ici
  } catch { document.getElementById('memoryTrouble').hidden = false; }
  for (const list of Object.values(chats)) {
    for (const m of list) {
      m.shown = true;
      delete m.pending;
      delete m.unfolded;
      if (m.change) delete m.change.busy;
      if (m.sent?.state === 'wait') m.sent.state = 'cut';
    }
  }
}

const agentOf = id => AGENTS.find(a => a.id === id);
const nameOf = id => (id === BOSS ? 'le patron' : agentOf(id)?.name || id);
const plain = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[‘’]/g, "'").toLowerCase().trim();
const now = () => new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });

// La clé d'un message commence par son heure d'arrivée. Donne « Aujourd'hui », « Hier » ou « lundi 21 décembre ».
function dayOf(m) {
  const day = new Date(parseInt(m.key.slice(0, 8), 36)), days = Math.round((new Date().setHours(12, 0, 0, 0) - new Date(day).setHours(12, 0, 0, 0)) / 86400000);
  return days === 0 ? "Aujourd'hui" : days === 1 ? 'Hier' : day.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
}

let serial = 0;
function addMessage(id, message) {
  const order = (serial++ % 46656).toString(36).padStart(3, '0'); // garde l'ordre des messages arrivés à la même milliseconde
  const m = { key: Date.now().toString(36) + order + Math.random().toString(36).slice(2, 5), time: now(), ...message };
  (chats[id] ||= []).push(m);
  save(id, m);
  refreshChat(id);
  return m;
}

// === 3. STATUTS ET ALERTES ===
// Vert : disponible. Bleu qui clignote : travaille. Bleu fixe : nouveau message. Rouge : attend ton accord.
const STATUS_LABEL = {
  working: 'Travaille', 'needs-approval': 'Attend votre accord', 'has-message': 'Nouveau message', '': 'Disponible'
};
const waitsForApproval = id => (chats[id] || []).some(m => (m.approval && !m.approvalDone) || (m.change?.state === 'ouvert' && m.change.preview !== 'attente'));

function statusOf(id) {
  if (working[id] > 0) return 'working';
  if (waitsForApproval(id)) return 'needs-approval';
  if (unread[id] > 0) return 'has-message';
  return '';
}

function paintStatus(id) {
  const item = document.querySelector(`.agent-item[data-id="${id}"]`);
  if (!item) return;
  const status = statusOf(id);
  const dot = item.querySelector('.online-dot');
  dot.className = `online-dot ${status}`.trim();
  dot.title = STATUS_LABEL[status];
  const badge = item.querySelector('.notif-badge');
  badge.hidden = !unread[id];
  badge.textContent = unread[id] || '';
  const total = Object.values(unread).reduce((a, b) => a + b, 0);
  document.title = (total ? `(${total}) ` : '') + 'Noteo Team';
}

function setWorking(id, delta) {
  working[id] = Math.max(0, (working[id] || 0) + delta);
  paintStatus(id);
  refreshChat(id);
}

const isOnScreen = id => currentAgent?.id === id && !document.hidden;

function markRead(id) {
  if (!unread[id]) return;
  delete unread[id];
  saveUnread();
  paintStatus(id);
}

// Prévient le patron qu'un agent lui a écrit, sauf s'il est déjà en train de lire cette conversation.
function notifyBoss(id, text, title) {
  if (isOnScreen(id)) return paintStatus(id);
  unread[id] = (unread[id] || 0) + 1;
  saveUnread();
  paintStatus(id);
  showToast(id, text, title);
}

function showToast(id, text, title) {
  const box = document.getElementById('toasts');
  const el = document.createElement('button');
  el.type = 'button';
  el.className = 'toast' + (waitsForApproval(id) ? ' urgent' : '');
  el.dataset.id = id;
  el.innerHTML = `${getAvatar(agentOf(id), 'sm')}<span class="toast-text"><strong>${esc(title)}</strong><span>${esc(excerpt(text))}</span></span>`;
  const close = () => el.remove();
  el.addEventListener('click', () => { close(); selectAgent(id); });
  box.append(el);
  while (box.children.length > 4) box.firstElementChild.remove();
  const arm = () => setTimeout(close, 9000);
  if (document.hidden) document.addEventListener('visibilitychange', arm, { once: true });
  else arm();
}

// === 4. APPEL AU MODÈLE ===
let running = 0;
const queue = [];
async function withSlot(fn) {
  while (running >= MAX_PARALLEL) await new Promise(resolve => queue.push(resolve));
  running++;
  try { return await fn(); }
  finally { running--; queue.shift()?.(); }
}

const ERROR_TEXT = {
  cle: 'la clé API est refusée par le fournisseur',
  credits: "il n'y a plus de crédits chez le fournisseur",
  surcharge: 'le fournisseur est surchargé en ce moment',
  vide: 'le modèle a renvoyé une réponse vide',
  modele: 'le fournisseur a refusé la demande',
  acces: 'il faut le mot de passe du site',
  reseau: 'la connexion a été coupée'
};

const callModel = (id, messages, think, oral, live) =>
  askModel({ model: think ? SONNET : AGENT_MODELS[id] || HAIKU, system: systemPrompt(id, oral), messages, think }, live);

// Avec live = { onText, signal }, le texte arrive au fil de l'eau : onText reçoit tout ce qui est déjà écrit.
// Annuler avec la raison « coupe » garde ce qui a été reçu ; toute autre annulation jette la demande.
function askModel(request, { onText, signal } = {}) {
  const body = onText ? { ...request, stream: true } : request;
  return withSlot(async () => {
    for (let attempt = 1; ; attempt++) {
      let data = null, text = '';
      try {
        const res = await post('/api/chat', body, signal);
        if (!/event-stream/.test(res.headers.get('content-type') || '')) {
          data = await res.json();
          if (res.ok && data.reply) { onText?.(data.reply); return data.reply; }
        } else {
          for await (const event of readEvents(res.body)) {
            if (event.t) onText(text += event.t);
            else if (event.error) data = event;
          }
          if (text) return text;
        }
      } catch (e) { // réseau coupé, annulation ou réponse illisible : traité juste après
        if (e.message === ERROR_TEXT.acces) throw e;
      }
      if (signal?.aborted && !(signal.reason === 'coupe' && text)) throw new Error('annulé');
      if (signal?.aborted) return text.replace(/<(envoyer|lire|accord|reunion|travail)\b(?![\s\S]*<\/\1>)[\s\S]*$/i, ''); // balise à moitié écrite
      if (text) return text; // coupure en pleine réponse : on garde ce qui est arrivé
      const code = data?.code || 'reseau';
      if (attempt === 1 && code !== 'cle' && code !== 'credits') {
        await new Promise(r => setTimeout(r, 1200));
        continue;
      }
      throw new Error(ERROR_TEXT[code] || ERROR_TEXT.reseau);
    }
  });
}

async function* readEvents(stream) {
  const reader = stream.pipeThrough(new TextDecoderStream()).getReader();
  for (let buffer = ''; ;) {
    const { done, value } = await reader.read();
    if (done) return;
    buffer += value;
    for (let end; (end = buffer.indexOf('\n\n')) >= 0; buffer = buffer.slice(end + 2)) {
      yield JSON.parse(buffer.slice(5, end)); // chaque événement est « data: {…} »
    }
  }
}

// === 5. BALISES ÉCRITES PAR LES AGENTS ===
// <envoyer a="...">…</envoyer>   <lire>…</lire>   <accord>…</accord>   <reunion avec="...">…</reunion>
// <modifier titre="...">…</modifier> (voir changes.js)   <travail>…</travail> (au téléphone)
const readAttr = (attrs, name) => {
  const m = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|“([^”]*)”|'([^']*)'|([^\\s>]+))`, 'i').exec(attrs);
  return m ? (m[1] ?? m[2] ?? m[3] ?? m[4]).trim() : '';
};

function parseTags(raw) {
  const sends = [], reads = [];
  let approval = '', meeting = null, change = null, job = '';
  const text = raw
    .replace(/<modifier\b([^>]*)>([\s\S]*?)(<\/modifier>|$)/gi, (_, attrs, body, end) => { change = parseChange(attrs, body, Boolean(end)); return ''; })
    .replace(/<travail>([\s\S]*?)(?:<\/travail>|$)/gi, (_, what) => { job = what.trim(); return ''; })
    .replace(/<envoyer\b([^>]*)>([\s\S]*?)(?:<\/envoyer>|$)/gi, (_, attrs, message) => {
      const who = readAttr(attrs, '[aà]');
      // Écrire au patron, c'est répondre normalement : on garde le texte.
      if (who && /^(le )?(patron|boss)$/.test(plain(who))) return `\n${message.trim()}\n`;
      if (who && message.trim()) sends.push({ to: who, message: message.trim(), back: /^oui$/i.test(readAttr(attrs, 'retour')) });
      return '';
    })
    .replace(/<lire>([\s\S]*?)(?:<\/lire>|$)/gi, (_, list) => {
      reads.push(...list.split(/[\n,]+/).map(p => p.trim().replace(/^\.?\//, '')).filter(Boolean));
      return '';
    })
    .replace(/<accord>([\s\S]*?)(?:<\/accord>|$)/gi, (_, what) => { approval = what.trim(); return ''; })
    .replace(/<reunion\b([^>]*)>([\s\S]*?)(?:<\/reunion>|$)/gi, (_, attrs, topic) => { meeting = { with: readAttr(attrs, 'avec'), topic: topic.trim() }; return ''; })
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return { text, sends, reads: [...new Set(reads)].slice(0, MAX_FILES), approval, meeting, change, job };
}

// « daniel », « Tyler et Daniel », « Audio & MIDI », « tous » -> liste d'agents
function resolveRecipients(to, sender) {
  const ids = new Set(), unknown = [];
  for (const part of to.split(/\s*(?:,|;|\bet\b|\band\b)\s*/i).filter(Boolean)) {
    const p = plain(part);
    const agent = AGENTS.find(a => a.id === p || plain(a.name) === p);
    // « le département musique », « l'équipe audio » : on ne garde que le nom du département
    const team = p.replace(/^(?:toute? )?(?:le |la |l')?(?:departement|equipe|service) (?:de la |de l'|du |des |de |d')?/, '');
    const dept = DEPTS.find(d => plain(d.name) === team || plain(d.name).split(/\s*&\s*/).includes(team));
    if (agent) ids.add(agent.id);
    else if (/^(tous|toutes|tout le monde|(toute )?l'equipe|equipe|all|everyone)$/.test(p)) AGENTS.forEach(a => a.secretary || ids.add(a.id));
    else if (dept) AGENTS.forEach(a => a.dept === dept.name && !a.secretary && ids.add(a.id));
    else unknown.push(part);
  }
  ids.delete(sender);
  return { ids: [...ids], unknown };
}

// Un agent qui annonce un envoi sans mettre la balise n'a rien envoyé : on le détecte pour le faire corriger.
const SAYS_SENDING = new RegExp("\\b(?:je (?:le |la |les |l'|lui |leur )*(?:transmets|envoie|previens|relaie|contacte|fais suivre|fais passer|passe)"
  + "|je vais (?:le |la |les |l'|lui |leur )*(?:transmettre|envoyer|prevenir|relayer|contacter|faire suivre|faire passer|passer|demander)"
  + "|c'est (?:transmis|envoye|parti)|message (?:transmis|envoye))\\b");
function claimsSending(id, text) {
  const t = plain(text);
  if (!SAYS_SENDING.test(t) || t.endsWith('?')) return false;
  return id === 'laila' || AGENTS.some(a => a.id !== id && new RegExp(`\\b${plain(a.name)}\\b`).test(t));
}

// Un agent qui annonce une action sans la balise n'a rien fait. Renvoie de quoi le faire corriger, ou rien.
const SAYS_CODING = /\b(j'ai (?:modifie|change|corrige|ajoute|remplace|prepare)|je (?:modifie|corrige|remplace|prepare) |version test)\b/;
const SAYS_JOB = /\b(je m'en occupe|je m'y mets|je (?:le|la|les) (?:fais|prepare)|je (?:regarde|verifie) (?:ca|le code|dans le code|et je)|je vais (?:le |la |les |l'|vous )*(?:faire|modifier|changer|corriger|ajouter|regarder|verifier|preparer|lire))\b/;
function brokenPromise(id, out, sends, oral) {
  const t = plain(out.text), fix = "Si tu ne le fais pas maintenant, réécris ta réponse sans l'annoncer.";
  if (sends.length || out.meeting || t.endsWith('?')) return '';
  if (claimsSending(id, out.text)) return "Ta réponse annonce un envoi, mais elle ne contient aucune balise <envoyer> : rien n'est parti. Réécris ta réponse complète avec la balise. Si tu parlais d'un envoi déjà fait, ou si tu n'envoies rien, réécris-la sans annoncer d'envoi.";
  if (id === 'laila') return '';
  if (oral && !out.job && SAYS_JOB.test(t)) return `Ta réponse promet un travail, mais elle ne contient aucune balise <travail> : rien ne se fera. Réécris ta réponse complète avec la balise. ${fix}`;
  if (!oral && code.ready && !out.change && !openChange(id) && SAYS_CODING.test(t)) return `Ta réponse annonce un changement du code, mais elle ne contient aucune balise <modifier> : rien n'a changé. Réécris ta réponse complète avec la balise. ${fix}`;
  return '';
}

// Le texte sans les balises, même si la dernière est encore en train de s'écrire : c'est ce qu'on peut dire à voix haute.
const withoutTags = raw => raw
  .replace(/<(envoyer|lire|accord|reunion|modifier|travail)\b[\s\S]*?<\/\1>/gi, '')
  .replace(/<(?:envoyer|lire|accord|reunion|modifier|travail)\b[\s\S]*$/i, '')
  .replace(/<\/?\w*$/, '');

async function readFiles(paths, budget, version) {
  let left = budget;
  const parts = await Promise.all(paths.map(async path => {
    try {
      if (!/^[\w./@-]+$/.test(path) || path.includes('..')) throw new Error('chemin invalide');
      const res = await fetch(`${REPO_RAW}${version}/${path}`);
      if (!res.ok) throw new Error(res.status === 404 ? "ce fichier n'existe pas" : `erreur ${res.status}`);
      return { path, body: await res.text() };
    } catch (e) { return { path, error: e.message }; }
  }));
  const text = parts.map(({ path, body, error }) => {
    if (error) return `=== ${path} : lecture impossible (${error}) ===`;
    const shown = body.slice(0, Math.max(0, left));
    left -= shown.length;
    return `=== ${path}${shown.length < body.length ? ` (début seulement, ${shown.length} caractères sur ${body.length})` : ''} ===\n${shown}`;
  }).join('\n\n');
  return { text, left, failed: parts.filter(p => p.error).map(p => p.path) };
}

// === 6. TOURS DE PAROLE ET ENVOIS ===

// Ce que le modèle relit : ses propres messages d'un côté, tout ce qu'il a reçu de l'autre. asked : c'est à ce message qu'il répond.
function asApiMessage(id, m, asked) {
  if (m.sent) {
    const { to, message, state, reply, back } = m.sent, who = nameOf(to);
    const outcome = {
      wait: 'Pas encore de réponse.',
      ok: back ? 'Sa réponse est plus bas.' : `${who} a répondu directement au patron : « ${reply} »`,
      fail: `${who} n'a pas pu répondre (panne technique).`,
      cut: "La réponse n'est jamais arrivée (page rechargée)."
    }[state];
    return { role: 'user', content: `[Système] Ton message est bien parti à ${who} : « ${message} ». ${outcome}` };
  }
  if (m.from === id) return [{ role: 'assistant', content: m.raw || m.text }, ...(m.change ? [{ role: 'user', content: changeNews(m.change) }] : [])];
  if (m.job) return { role: 'user', content: `[Système] ${asked ? "Le travail que tu viens de promettre au patron pendant l'appel" : "Un travail promis pendant l'appel, que tu fais à côté"} : ${m.job}\n${asked ? "Fais-le maintenant, pour de vrai. Ta réponse s'affichera" : "Le résultat s'affiche"} dans votre conversation écrite.` };
  if (m.api) return { role: 'user', content: m.api };
  if (m.from === BOSS) return { role: 'user', content: `[Message du patron${m.cut ? `, qui t'a coupé la parole pendant que tu disais « ${m.cut} »` : ''}]\n${m.text}` };
  return null; // lignes purement visuelles : lectures, erreurs
}

function contextFor(id, trigger) {
  const list = chats[id] || [];
  return list.slice(list.findLastIndex(m => m.topic) + 1)
    .filter(m => m !== trigger && !m.pending)
    .slice(-MAX_HISTORY)
    .flatMap(m => asApiMessage(id, m) || []);
}

// Un agent ne traite qu'un message à la fois, dans l'ordre d'arrivée.
const lines = {};
function inLine(id, fn) {
  const next = (lines[id] || Promise.resolve()).then(fn);
  lines[id] = next.catch(() => {});
  return next;
}

// Fait répondre un agent à un message. Renvoie son texte final, ou null en cas de panne.
async function speak(id, trigger, options = {}) {
  const result = await inLine(id, () => takeTurn(id, trigger, options));
  if (!result) return null;
  return (await result.followUp) || result.text;
}

async function takeTurn(id, trigger, options) {
  const { to = BOSS, canSend = true, oral = false, live } = options; // live : appel en cours, voir room.js
  const cancel = () => { forget(id, trigger); return null; };
  if (live?.signal.aborted) return cancel();
  delete trigger.pending;
  setWorking(id, 1);
  try {
    const base = [...contextFor(id, trigger), asApiMessage(id, trigger, true)];
    const extra = [], sends = [];
    const retry = (raw, why) => extra.push({ role: 'assistant', content: raw }, { role: 'user', content: `[Système] ${why}` });
    let approval = '', change = null, trouble = '', rounds = 0, fixes = 0, budget = MAX_READ_CHARS, corrected = false, spoken = '', line, raw, out;

    for (;;) {
      line = live && !corrected ? live.open(id) : null;
      raw = await callModel(id, [...base, ...extra], rounds + fixes > 0 && !oral, oral, live && { signal: live.signal, onText: text => line?.feed(withoutTags(text)) });
      out = parseTags(raw);
      if (spoken) out.text = spoken; // correction après coup : ce qui a été dit reste dit
      if (live?.signal.aborted) { // le patron a coupé la parole : on garde ce qui était écrit, et rien d'autre ne part
        if (live.signal.reason !== 'coupe') return cancel();
        out = { text: out.text, sends: [], reads: [] };
        sends.length = 0;
        approval = '';
        break;
      }
      if (canSend) sends.push(...out.sends);
      approval = out.approval || approval;

      if (out.reads.length && rounds < MAX_READ_ROUNDS) {
        rounds++;
        line?.close(withoutTags(raw));
        const note = addMessage(id, { info: `📖 ${nameOf(id)} lit ${out.reads.join(', ')}` });
        const files = await readFiles(out.reads, budget, await codeVersion(id));
        budget = files.left;
        if (files.failed.length) { note.info += ` (introuvable : ${files.failed.join(', ')})`; save(id, note); refreshChat(id); }
        const last = rounds === MAX_READ_ROUNDS || budget <= 0;
        retry(raw, `Voici les fichiers demandés.\n\n${files.text}\n\n${last ? "C'était ta dernière lecture : réponds maintenant." : 'Réponds maintenant, ou lis encore si c\'est indispensable.'}`);
        continue;
      }
      const promise = corrected || !canSend ? '' : brokenPromise(id, out, sends, oral);
      if (promise) {
        corrected = true;
        if (live) { spoken = out.text; line.close(withoutTags(raw)); }
        retry(raw, promise);
        continue;
      }
      if (out.change) {
        if (!fixes) addMessage(id, { info: `🔧 ${nameOf(id)} prépare une version test` });
        const result = code.ready ? await sendChange(id, out.change) : { error: "l'accès au code n'est pas encore branché (bouton « Code »)" };
        if (result.fixable && fixes < MAX_FIXES) {
          fixes++;
          retry(raw, `Ton changement n'a pas été appliqué : ${result.error}. Rien n'a été modifié. Réécris ta réponse avec la balise <modifier> complète et corrigée.`);
          continue;
        }
        change = result.change;
        trouble = result.error;
      }
      break;
    }

    let invite = null;
    if (out.meeting && to === BOSS) {
      const { ids, unknown } = resolveRecipients(out.meeting.with, '');
      if (ids.length) invite = { ids, topic: out.meeting.topic };
      if (unknown.length) addMessage(id, { info: `⚠️ Personne ne porte ce nom dans l'équipe : ${unknown.join(', ')}` });
    }
    if (change && !out.text) out.text = 'Mon changement est prêt.';
    if (!out.text && !sends.length && !approval && !invite && !out.job) throw new Error(ERROR_TEXT.vide);
    if (out.text || approval || invite) {
      const m = addMessage(id, { from: id, to, text: out.text, raw, ...(approval && { approval }), ...(invite && { invite }), ...(change && { change }) });
      if (live) live.saved = sends.length || out.job ? 'envoi' : [trigger, m]; // ce qu'il faudrait effacer si le patron n'avait pas fini sa phrase
      if (to === BOSS) {
        roomHears(id, m, live && { line, raw: withoutTags(raw), done: corrected, cut: live.signal.aborted });
        notifyBoss(id, out.text || approval || 'La réunion est prête.', approval ? `${nameOf(id)} attend votre accord` : `${nameOf(id)} vous a écrit`);
      }
      if (change) watchChange(id, m);
    } else line?.close(''); // rien à dire, juste des envois
    if (trouble) addMessage(id, { info: `⚠️ Le changement n'a pas été appliqué, rien n'a été modifié : ${trouble}.`, api: `[Système] Ton changement n'a pas été appliqué : ${trouble}. Rien n'a été modifié.` });
    if (canSend && !sends.length && corrected && claimsSending(id, out.text)) {
      addMessage(id, { info: `⚠️ En réalité, rien n'est parti. Redites à ${nameOf(id)} à qui envoyer le message.` });
    }
    if (out.job && oral) startJob(id, out.job);
    return { text: out.text, followUp: sends.length ? sendAll(id, sends, { oral, live }) : null };
  } catch (error) {
    if (live?.signal.aborted) return cancel();
    const m = addMessage(id, { error: `${nameOf(id)} n'a pas pu répondre : ${error.message}.` });
    retries.set(m.key, () => {
      forget(id, m);
      retries.delete(m.key);
      return speak(id, trigger, options);
    });
    refreshChat(id);
    if (to === BOSS) notifyBoss(id, m.error, 'Problème technique');
    return null;
  } finally {
    setWorking(id, -1);
  }
}

// Un travail promis au téléphone se fait à côté, pendant que l'appel continue.
function startJob(id, job) {
  return takeTurn(id, addMessage(id, { info: `🛠️ ${nameOf(id)} s'en occupe : ${job}`, job }), {});
}

// Livre pour de vrai les messages écrits dans les balises, tous en même temps.
async function sendAll(from, sends, call) {
  const forBoss = from === 'laila'; // Laïla transmet au nom du patron : on répond au patron, pas à elle
  const jobs = [];
  for (const s of sends) {
    const { ids, unknown } = resolveRecipients(s.to, from);
    for (const who of unknown) {
      addMessage(from, {
        info: `⚠️ Rien envoyé à « ${who} » : personne ne porte ce nom dans l'équipe`,
        api: `[Système] Échec : personne ne s'appelle « ${who} » dans l'équipe. Rien n'a été envoyé à ce nom.`
      });
    }
    for (const to of ids) jobs.push({ to, message: s.message, back: s.back || !forBoss });
  }
  const list = forBoss ? jobs : jobs.slice(0, MAX_COLLEAGUES);
  const wantsAnswers = list.some(j => j.back);
  if (wantsAnswers) setWorking(from, 1);
  try {
    // Un envoi à beaucoup de monde ne déclenche pas de discussions en chaîne.
    const answers = await Promise.all(list.map(job => deliver(from, job, forBoss, forBoss && list.length <= 3)));
    const useful = answers.filter(a => a.back);
    if (!useful.length) return null;
    const trigger = addMessage(from, {
      hidden: true, pending: true,
      api: `[Système] Les réponses de tes collègues sont arrivées :\n${useful.map(a => `- ${nameOf(a.to)} : ${a.reply || "pas de réponse (panne technique)"}`).join('\n')}\n\nÉcris maintenant ta réponse au patron en t'appuyant dessus.`
    });
    return await speak(from, trigger, { canSend: false, ...(call?.live?.signal.aborted ? {} : call) });
  } finally {
    if (wantsAnswers) setWorking(from, -1);
  }
}

async function deliver(from, { to, message, back }, forBoss, canSend) {
  const line = addMessage(from, { sent: { to, message, state: 'wait', back } });
  if (forBoss) settleApprovals(to);
  const inbox = addMessage(to, {
    from, text: message, pending: true, viaLaila: forBoss,
    api: forBoss
      ? `[Message du patron, transmis par Laïla]\n${message}`
      : `[Message de ${nameOf(from)}, ${agentOf(from).role}]\n${message}\n\n[Système] Réponds à ${nameOf(from)}, pas au patron, en quelques phrases.`
  });
  const reply = await speak(to, inbox, { to: forBoss ? BOSS : from, canSend });
  line.sent.state = reply ? 'ok' : 'fail';
  line.sent.reply = reply || '';
  save(from, line);
  refreshChat(from);
  return { to, reply, back };
}

// Dès que le patron parle à un agent, directement ou via Laïla, sa demande d'accord est considérée comme traitée.
function settleApprovals(id) {
  for (const m of chats[id] || []) {
    if (!m.approval || m.approvalDone) continue;
    m.approvalDone = true;
    save(id, m);
  }
}

// Le patron écrit à un agent.
function bossSays(id, text, options = {}) {
  settleApprovals(id);
  const m = addMessage(id, { from: BOSS, text, pending: true, ...(options.cut && { cut: options.cut }) });
  paintStatus(id);
  return speak(id, m, options);
}

// === 7. AFFICHAGE ===
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const excerpt = (s, n = 110) => {
  const t = String(s).replace(/```[\s\S]*?(```|$)/g, '[code]').replace(/[*`#]/g, '').replace(/\s+/g, ' ').trim();
  return t.length > n ? t.slice(0, n).trimEnd() + '…' : t;
};

// Mise en forme simple : blocs de code, gras, titres, listes. Tout le reste est affiché tel quel.
function formatText(text) {
  const blocks = [];
  const withoutCode = String(text).replace(/```[^\n]*\n?([\s\S]*?)(?:```|$)/g, (_, code) => `\u0001${blocks.push(code.replace(/\n$/, '')) - 1}\u0002`);
  return esc(withoutCode)
    .replace(/`([^`\n]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
    .replace(/^#{1,4}\s+(.+)$/gm, '<strong>$1</strong>')
    .replace(/^[ \t]*[-*]\s+/gm, '• ')
    .replace(/\n*\u0001(\d+)\u0002\n*/g, (_, i) => `<pre><code>${esc(blocks[i])}</code></pre>`);
}

function getAvatar(agent, size = 'sm') {
  const photo = PHOTOS[agent.id];
  const sec = agent.secretary ? ' secretary' : '';
  if (photo) {
    if (size === 'sm') return `<img class="agent-avatar-sm${sec}" src="${photo}" alt="">`;
    if (size === 'md') return `<img class="chat-header-avatar" src="${photo}" alt="">`;
    return `<img class="profile-avatar${sec}" src="${photo}" alt="${esc(agent.name)}">`;
  }
  const colors = ['#6366f1', '#ec4899', '#14b8a6', '#f59e0b', '#10b981', '#8b5cf6', '#ef4444'];
  return `<div class="avatar-initials ${size}" style="background:${colors[agent.name.charCodeAt(0) % colors.length]}">${agent.name.charAt(0)}</div>`;
}

function renderSidebar() {
  document.getElementById('deptList').innerHTML = DEPTS.map(dept => `
    <div class="dept-group">
      <div class="dept-title open" onclick="this.classList.toggle('open');this.nextElementSibling.style.display=this.classList.contains('open')?'block':'none'">
        <span class="arrow">▶</span> <span>${dept.icon} ${esc(dept.name)}</span>
      </div>
      <div class="dept-agents">${AGENTS.filter(a => a.dept === dept.name).map(a => `
        <div class="agent-item" data-id="${a.id}" onclick="selectAgent('${a.id}')">
          <div class="avatar-wrap">${getAvatar(a, 'sm')}<span class="online-dot"></span></div>
          <div class="agent-info-sm">
            <div class="agent-name-sm">${esc(a.name)}</div>
            <div class="agent-role-sm">${esc(a.role)}</div>
          </div>
          <span class="notif-badge" hidden></span>
        </div>`).join('')}
      </div>
    </div>`).join('');
  AGENTS.forEach(a => paintStatus(a.id));
}

function renderProfile(agent) {
  document.getElementById('profilePanel').style.display = 'flex';
  const badges = (agent.badges || []).map((b, i) => `<span class="badge ${agent.badgeClasses[i] || 'badge-senior'}">${esc(b)}</span>`).join('');
  const collabs = (agent.collabs || []).filter(agentOf).map(id => `<span class="collab-tag" onclick="selectAgent('${id}')">${esc(nameOf(id))}</span>`).join('');
  document.getElementById('profileContent').innerHTML = `
    <div class="profile-header">
      ${getAvatar(agent, 'lg')}
      <div class="profile-name">${esc(agent.name)}</div>
      <div class="profile-title">${esc(agent.role)}</div>
      <div class="profile-dept">${esc(agent.dept)}</div>
      <div class="profile-badges">${badges}</div>
    </div>
    <div class="profile-bio">${esc(agent.bio)}</div>
    <div class="profile-section"><h4>Compétences</h4><ul>${agent.skills.map(s => `<li>${esc(s)}</li>`).join('')}</ul></div>
    <div class="profile-section"><h4>Voix</h4>${voiceControls(agent.id)}</div>
    <div class="profile-section"><h4>Collabore avec</h4><div class="collab-tags">${collabs}</div></div>`;
}

function renderHeader(agent) {
  const sonnet = AGENT_MODELS[agent.id] === SONNET;
  document.getElementById('chatHeader').innerHTML = `
    ${getAvatar(agent, 'md')}
    <div class="chat-header-info">
      <h3>${esc(agent.name)} <span class="tier ${sonnet ? 'tier-sonnet' : 'tier-haiku'}">${sonnet ? '⚡ Sonnet' : '💬 Haiku'}</span></h3>
      <span>${esc(agent.role)}</span>
    </div>
    <div class="chat-actions">
      <button class="chat-action-btn call" onclick="startRoom(['${agent.id}'])" aria-label="Appeler">📞 <span>Appeler</span></button>
      <button class="chat-action-btn" onclick="assignTask()" aria-label="Assigner une tâche">📋 <span>Assigner tâche</span></button>
      <button class="chat-action-btn" onclick="newTopic()" aria-label="Nouveau sujet">✨ <span>Nouveau sujet</span></button>
    </div>`;
}

function renderSentLine(m) {
  const { to, state, reply } = m.sent, who = `<strong>${esc(nameOf(to))}</strong>`;
  const text = {
    wait: `📨 Envoyé à ${who}, réponse en cours…`,
    ok: `✅ ${who} a répondu : « ${esc(excerpt(reply))} »`,
    fail: `⚠️ ${who} n'a pas pu répondre`,
    cut: `⏸️ Envoyé à ${who}, réponse interrompue par le rechargement de la page`
  }[state];
  return `<button type="button" class="msg system link" data-open="${to}">${text} <u>Ouvrir</u></button>`;
}

// Toute la discussion d'une réunion, repliée.
function renderMeeting(m) {
  const { ids, topic, log } = m.meeting;
  return `<div class="msg system meeting"><button type="button" data-unfold="${m.key}">👥 Réunion avec ${esc(nameList(ids))}${topic ? ` : ${esc(topic)}` : ''} <u>${m.unfolded ? 'Replier' : 'Voir toute la discussion'}</u></button>
    ${m.unfolded ? log.map(l => `<p><strong>${l.who === BOSS ? 'Vous' : esc(nameOf(l.who))}</strong> ${esc(l.text)}</p>`).join('') : ''}</div>`;
}

function renderMessage(id, m) {
  if (m.hidden) return '';
  const time = `<span class="time">${esc(m.time || '')}</span>`;
  const fresh = m.shown ? '' : ' fresh';
  m.shown = true;
  if (m.sent) return renderSentLine(m);
  if (m.meeting) return renderMeeting(m);
  if (m.info) return `<div class="msg system">${esc(m.info)}</div>`;
  if (m.error) {
    return `<div class="msg error">⚠️ ${esc(m.error)}${retries.has(m.key) ? ` <button type="button" data-retry="${m.key}">Réessayer</button>` : ''}</div>`;
  }
  if (m.from === id) {
    const label = m.to && m.to !== BOSS ? `<span class="who">Réponse à ${esc(nameOf(m.to))}</span>` : '';
    const approval = !m.approval ? '' : `<div class="approval${m.approvalDone ? ' done' : ''}">
      <strong>${m.approvalDone ? 'Accord demandé' : '🔴 Attend votre accord'}</strong><span>${esc(m.approval)}</span>
      ${m.approvalDone ? '' : '<div><button type="button" data-answer="Oui, c\'est d\'accord, allez-y.">✅ D\'accord</button><button type="button" data-answer="Non, ne faites pas ça.">❌ Non</button></div>'}</div>`;
    const change = m.change ? renderChange(id, m) : '';
    const invite = !m.invite ? '' : `<button type="button" class="invite" data-invite="${m.key}"><strong>${m.invite.ids.length > 1 ? '👥 Démarrer la réunion' : `📞 Appeler ${esc(nameOf(m.invite.ids[0]))}`}</strong><span>${esc([m.invite.ids.length > 1 && nameList(m.invite.ids), m.invite.topic].filter(Boolean).join(' · '))}</span></button>`;
    return `<div class="msg agent${fresh}">${label}<div class="txt">${formatText(m.text)}</div>${approval}${change}${invite}${time}</div>`;
  }
  if (m.from === BOSS) return `<div class="msg user${fresh}"><div class="txt">${formatText(m.text)}</div>${time}</div>`;
  const label = m.viaLaila ? 'Vous, par Laïla' : `Message de ${esc(nameOf(m.from))}`;
  return `<div class="msg ${m.viaLaila ? 'user' : 'colleague'}${fresh}"><span class="who">${label}</span><div class="txt">${formatText(m.text)}</div>${time}</div>`;
}

const visible = {}; // messages affichés par conversation, quand on remonte plus loin que la première page

// Redessine la conversation, uniquement si c'est bien celle qui est à l'écran.
function refreshChat(id) {
  if (currentAgent?.id !== id) return;
  const box = document.getElementById('chatMessages');
  const atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 120;
  const typing = working[id] > 0
    ? `<div class="msg agent typing"><i></i><i></i><i></i><span>${esc(nameOf(id))} travaille</span></div>` : '';
  const list = chats[id] || [], hidden = Math.max(0, list.length - (visible[id] || PAGE));
  const top = hidden ? `<button type="button" class="msg system link" data-older>⬆️ Voir les messages précédents (${hidden})</button>`
    : `<div class="msg agent"><div class="txt">${esc(greeting(agentOf(id)))}</div></div>`;
  let day = '';
  box.innerHTML = top + list.slice(hidden).map(m => {
    const html = renderMessage(id, m), title = html && dayOf(m) !== day ? `<div class="day">${day = dayOf(m)}</div>` : '';
    return title + html;
  }).join('') + typing;
  if (atBottom) box.scrollTop = box.scrollHeight;
}

function selectAgent(id) {
  const agent = agentOf(id);
  if (!agent) return;
  if (currentAgent) drafts[currentAgent.id] = chatInput.value;
  currentAgent = agent;
  document.querySelectorAll('.agent-item').forEach(el => el.classList.toggle('active', el.dataset.id === id));
  document.getElementById('welcomeScreen').style.display = 'none';
  document.getElementById('chatArea').style.display = 'flex';
  renderProfile(agent);
  renderHeader(agent);
  refreshChat(id);
  const box = document.getElementById('chatMessages');
  box.scrollTop = box.scrollHeight;
  chatInput.value = drafts[id] || '';
  resizeInput();
  markRead(id);
  document.querySelectorAll(`.toast[data-id="${id}"]`).forEach(t => t.remove());
}

document.getElementById('chatMessages').addEventListener('click', e => {
  const el = e.target.closest('[data-open],[data-retry],[data-answer],[data-invite],[data-older],[data-unfold]');
  if (!el) return;
  const box = e.currentTarget;
  if (el.dataset.older !== undefined) {
    const below = box.scrollHeight - box.scrollTop;
    visible[currentAgent.id] = (visible[currentAgent.id] || PAGE) + PAGE;
    refreshChat(currentAgent.id);
    box.scrollTop = box.scrollHeight - below; // on reste au même endroit de la discussion
    return;
  }
  if (el.dataset.unfold) {
    const m = chats[currentAgent.id].find(x => x.key === el.dataset.unfold);
    m.unfolded = !m.unfolded;
    return refreshChat(currentAgent.id);
  }
  if (el.dataset.invite) {
    const { invite } = chats[currentAgent.id].find(m => m.key === el.dataset.invite);
    return startRoom(invite.ids, invite.topic);
  }
  if (el.dataset.open) selectAgent(el.dataset.open);
  else if (el.dataset.retry) { const again = retries.get(el.dataset.retry); if (again) { again(); refreshChat(currentAgent.id); } }
  else bossSays(currentAgent.id, el.dataset.answer);
});

function assignTask() {
  const agent = currentAgent;
  const text = agent && prompt(`Assigner une tâche à ${agent.name} :`);
  if (text && text.trim()) bossSays(agent.id, `Nouvelle tâche : ${text.trim()}`);
}

// L'agent repart sur une page blanche, mais rien n'est effacé : l'ancienne discussion reste au-dessus.
function newTopic() {
  if (!currentAgent) return;
  addMessage(currentAgent.id, { info: '✨ Nouveau sujet', topic: true });
}

// === 8. SAISIE, DICTÉE, DÉMARRAGE ===
const chatInput = document.getElementById('chatInput');
const drafts = {}; // texte commencé, gardé quand on change de conversation

function resizeInput() {
  chatInput.style.height = 'auto';
  chatInput.style.height = Math.min(chatInput.scrollHeight, 120) + 'px';
}

function sendMessage() {
  const text = chatInput.value.trim();
  if (!currentAgent || !text) return;
  stopDictation();
  chatInput.value = '';
  resizeInput();
  const box = document.getElementById('chatMessages');
  box.scrollTop = box.scrollHeight;
  bossSays(currentAgent.id, text);
}

chatInput.addEventListener('keydown', e => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); sendMessage(); }
});
chatInput.addEventListener('input', resizeInput);
document.getElementById('sendBtn').addEventListener('click', sendMessage);

document.getElementById('searchBar').addEventListener('input', e => {
  const q = plain(e.target.value);
  document.querySelectorAll('.agent-item').forEach(el => {
    const a = agentOf(el.dataset.id);
    el.style.display = !q || plain([a.name, a.role, a.dept, ...(a.skills || [])].join(' ')).includes(q) ? '' : 'none';
  });
});

const micBtn = document.getElementById('micBtn');
const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
let recognition = null; // non nul seulement pendant une dictée

function stopDictation() {
  if (!recognition) return;
  const r = recognition;
  recognition = null;
  r.onresult = null; // un résultat en retard ne doit pas revenir remplir le champ
  r.stop();
  micBtn.classList.remove('recording');
}

function startDictation() {
  const r = new Recognition();
  const before = chatInput.value ? chatInput.value.trimEnd() + ' ' : '';
  r.continuous = true;
  r.interimResults = true;
  r.lang = 'fr-FR';
  r.onresult = event => {
    // On reprend tous les morceaux depuis le début : sinon chaque pause efface la phrase d'avant.
    chatInput.value = before + Array.from(event.results, x => x[0].transcript).join('');
    resizeInput();
  };
  r.onend = r.onerror = () => {
    if (recognition !== r) return;
    recognition = null;
    micBtn.classList.remove('recording');
  };
  recognition = r;
  r.start();
  micBtn.classList.add('recording');
}

if (Recognition) micBtn.addEventListener('click', () => (recognition ? stopDictation() : startDictation()));
else micBtn.style.display = 'none';

document.addEventListener('visibilitychange', () => { if (!document.hidden && currentAgent) markRead(currentAgent.id); });

document.getElementById('version').textContent = VERSION;
async function start() {
  await loadMemory();
  renderSidebar();
  selectAgent('laila');
  startCode();
}
window.addEventListener('DOMContentLoaded', start); // changes.js et room.js sont chargés juste après ce fichier
