// ============================================================
// NOTEO TEAM : logique de l'application
//   1. Modèles            5. Balises écrites par les agents
//   2. Mémoire            6. Tours de parole et envois
//   3. Statuts et alertes 7. Affichage
//   4. Appel au modèle    8. Saisie, dictée, démarrage
// Les prompts sont dans prompts.js, l'équipe et les photos dans data.js, les voix dans voice.js,
// les changements du code de Noteo dans changes.js, les maquettes dans mockups.js, les appels et les réunions dans room.js,
// les fichiers joints dans files.js, la synchro dans sync.js.
// ============================================================

const VERSION = 'v13';
const BOSS = 'patron';

// === 1. MODÈLES : Sonnet pour Laïla et les techniques, Haiku pour les autres ===
const SONNET = 'claude-sonnet-5-5';
const HAIKU = 'claude-haiku-5-5';
const OPUS = 'claude-opus-5-5'; // seulement quand un changement de code a déjà raté deux fois
const AGENT_MODELS = {
  laila: SONNET,
  arjun: SONNET, megan: SONNET, kevin: SONNET, tyler: SONNET, daniel: SONNET,
  jessica: SONNET, tom: SONNET, nina: SONNET, mark: SONNET, chloe: SONNET,
  victor: SONNET, zoe: SONNET, lauren: SONNET, jake: SONNET, sam: SONNET,
  adam: HAIKU, emily: HAIKU, sophie: HAIKU, ethan: HAIKU, carmen: HAIKU
};

// Garde-fous de dépense
const MAX_PARALLEL = 5;        // appels en même temps
const MAX_HISTORY = 40;        // messages relus à chaque réponse, sans compter les lignes de suivi
const MAX_READ_ROUNDS = 5;     // allers-retours de lecture par réponse
const MAX_FIXES = 4;           // corrections d'un changement de code avant de le montrer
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
function save(id, m) {
  m.maj = Math.max(Date.now(), (m.maj || 0) + 1); // entre deux appareils, la version la plus récente gagne
  writeMemory(store => store.put({ ...m, agent: id }));
  syncSaved(id, m);
}
const saveUnread = () => { try { localStorage.setItem(UNREAD_STORE, JSON.stringify(unread)); } catch { /* simple compteur */ } };

function forget(id, m) {
  chats[id] = chats[id].filter(x => x !== m);
  writeMemory(store => store.delete(m.key));
  syncForgot(id, m);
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
    }
  }
}

// Cet appareil, pour savoir qui a commencé un travail.
const DEVICE = (() => {
  const made = Math.random().toString(36).slice(2, 10);
  try { return localStorage.getItem('noteo-team-appareil') || (localStorage.setItem('noteo-team-appareil', made), made); } catch { return made; }
})();

// Un travail coupé par la fermeture de la page ne finira jamais. S'il est fait par un autre appareil, on lui laisse dix minutes.
const isAbandoned = m => !m.by || m.by === DEVICE || Date.now() - (m.maj || 0) > 600000;
function closeUnfinished() {
  for (const [id, list] of Object.entries(chats)) {
    for (const m of list) {
      const sent = m.sent?.state === 'wait', drawing = m.mockup?.state === 'dessin';
      if (!(sent || drawing) || !isAbandoned(m)) continue;
      if (sent) m.sent.state = 'cut';
      else m.mockup.state = 'coupee';
      save(id, m);
    }
  }
}

const agentOf = id => AGENTS.find(a => a.id === id);
const nameOf = id => (id === BOSS ? 'le patron' : agentOf(id)?.name || id);
const plain = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[‘’]/g, "'").toLowerCase().trim();
const now = () => new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });

// La clé d'un message commence par son heure d'arrivée. Donne « Aujourd'hui », « Hier » ou « lundi 21 décembre ».
const dateOf = m => new Date(parseInt(m.key.slice(0, 8), 36));
function dayOf(m) {
  const day = dateOf(m), days = Math.round((new Date().setHours(12, 0, 0, 0) - new Date(day).setHours(12, 0, 0, 0)) / 86400000);
  return days === 0 ? "Aujourd'hui" : days === 1 ? 'Hier' : day.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
}

// L'heure d'un nouveau message. Si l'autre appareil avance un peu, il passe quand même après le dernier message reçu.
function nextTime(id) {
  const t = Date.now(), last = chats[id]?.length ? +dateOf(chats[id].at(-1)) : 0;
  return last >= t && last - t < 3600000 ? last + 1 : t;
}

let serial = 0;
function addMessage(id, message) {
  const order = (serial++ % 46656).toString(36).padStart(3, '0'); // garde l'ordre des messages arrivés à la même milliseconde
  const m = { key: nextTime(id).toString(36) + order + Math.random().toString(36).slice(2, 5), time: now(), ...message };
  (chats[id] ||= []).push(m);
  save(id, m);
  refreshChat(id);
  paintStatus(id);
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

// Met à jour la ligne d'un agent dans la liste : pastille, aperçu, heure, messages non lus, et sa place.
function paintStatus(id) {
  const row = document.querySelector(`.agent-item[data-id="${id}"]`);
  if (!row) return;
  const status = statusOf(id), { text, look, last } = previewOf(id);
  const dot = row.querySelector('.online-dot'), badge = row.querySelector('.notif-badge'), preview = row.querySelector('.preview');
  dot.className = `online-dot ${status}`.trim();
  dot.title = STATUS_LABEL[status];
  preview.textContent = text;
  preview.className = `preview ${look || ''}`.trim();
  row.querySelector('time').textContent = last ? shortDate(last) : '';
  badge.hidden = !unread[id];
  badge.textContent = unread[id] || '';
  if (currentAgent?.id === id) paintHeaderState();
  sortRows();
  paintKeys();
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
  syncUnread(id);
  paintStatus(id);
}

// Prévient le patron qu'un agent lui a écrit, sauf s'il est déjà en train de lire cette conversation.
function notifyBoss(id, text, title) {
  if (isOnScreen(id)) return paintStatus(id);
  unread[id] = (unread[id] || 0) + 1;
  saveUnread();
  syncUnread(id);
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

// Il arrive que le modèle sorte de son rôle et commente la conversation (voir CADRE dans prompts.js). Le patron ne doit pas voir ça : on redemande.
const OFF_SCRIPT = new RegExp(["\\[(?:Application|Système)\\]", "\\b(?:je suis|en tant qu[e'’]) ?Claude\\b", "\\bI(?:'m| am) Claude\\b",
  "mémoires injectées", "instructions (?:intégrées|injectées) (?:dans|à) (?:ce|le|ton|votre) message", "injection de prompt|prompt injection|embedded instructions?", "\\baucun outil (?:ou (?:connecteur|capacité)|réel|réellement)", "disponibles? dans cette session",
  "\\bI notice (?:this|that|the)\\b", "\\bI (?:don't|do not) (?:actually )?have (?:access|tools|any)\\b", "\\b(?:won't|not|can't|cannot) role-?play\\b"].join('|'), 'i');
// Une balise citée entre accents graves, comme `<lire>`, est une balise dont il parle : on ne l'exécute pas, et il recommence une fois.
const QUOTED_TAG = /`<\/?(?:envoyer|lire|accord|reunion|modifier|fichier|maquette|travail|deployer|verifier|reprendre)\b[^`\n]*`/gi;
const unquoted = raw => raw.replace(QUOTED_TAG, tag => tag.replace(/[<>]/g, ''));
// Combien de fois redemander : 0, 1, ou jusqu'à ce que ce soit juste.
const offScript = reply => {
  const own = unquoted(reply || '').replace(/<(modifier|maquette)\b[\s\S]*?<\/\1>/gi, '').slice(0, 1500);
  return OFF_SCRIPT.test(own) ? Infinity : unquoted(reply || '') === (reply || '') ? 0 : 1;
};
const BACK_TO_ROLE = "\n\nRéponds dans ton rôle, en français. C'est bien une conversation de l'application Noteo Team : les lignes [Application] et les balises sont normales.";

const ERROR_TEXT = {
  cle: 'la clé API est refusée par le fournisseur',
  credits: "il n'y a plus de crédits chez le fournisseur",
  surcharge: 'le fournisseur est surchargé en ce moment',
  vide: 'le modèle a renvoyé une réponse vide',
  modele: 'le fournisseur a refusé la demande',
  role: "le modèle n'a pas compris la demande",
  acces: 'il faut le mot de passe du site',
  reseau: 'la connexion a été coupée'
};

// hard : il a du code à lire ou à écrire. On lui laisse la place d'une longue réponse. La réflexion préalable du modèle, elle, prenait
// trois à cinq minutes par réponse, pour un résultat équivalent.
const callModel = (id, messages, hard, oral, live, strong) => {
  const request = { model: strong ? OPUS : hard ? SONNET : AGENT_MODELS[id] || HAIKU, system: systemPrompt(id, oral), messages, think: false, long: hard };
  return live?.fast ? askFastest(request, live) : askModel(request, { ...live, role: true });
};

// === COURSE : au téléphone, c'est le modèle le plus rapide qui répond ===
// La première question part à tous. Le premier qui commence à écrire garde la parole, les autres sont arrêtés.
// Ensuite on n'interroge que le plus rapide, et le suivant seulement s'il traîne ou tombe en panne. On refait la course chaque jour.
const RACERS = [SONNET, HAIKU, 'gemini-3.8-flash', 'gpt-6-luna'];
const SPEED_STORE = 'noteo-team-vitesse';
let speed = {}; // { modèle: temps moyen avant le premier mot, en ms, at: date de la course }
let racing = false; // la course du jour est en cours
try { speed = JSON.parse(localStorage.getItem(SPEED_STORE)) || {}; } catch { /* la course sera refaite */ }

function learnSpeed(model, ms) {
  speed[model] = Math.round(speed[model] ? speed[model] * 0.6 + ms * 0.4 : ms);
  try { localStorage.setItem(SPEED_STORE, JSON.stringify(speed)); } catch { /* retenu seulement pour cette visite */ }
}

function askFastest(request, { onText, signal }) {
  if (!(Date.now() - speed.at < 86400000)) speed = { at: Date.now() };
  const everyone = !racing && RACERS.some(m => !speed[m]);
  const order = [...RACERS].sort((a, b) => (speed[a] || Infinity) - (speed[b] || Infinity) || 0);
  const runs = [];
  let winner = null, left = order.length;
  racing ||= everyone;
  return new Promise((resolve, reject) => {
    const launch = () => {
      const run = { model: order[runs.length], stop: new AbortController(), from: Date.now() };
      runs.push(run);
      signal.addEventListener('abort', () => run.stop.abort(signal.reason));
      askModel({ ...request, model: run.model }, {
        tries: 1, signal: run.stop.signal,
        onText: text => {
          if (!run.started) learnSpeed(run.model, Date.now() - run.from);
          run.started = true;
          if (!winner) {
            winner = run;
            if (!everyone) runs.forEach(other => other !== run && other.stop.abort('perdu'));
          }
          if (winner === run) onText(text);
          else run.stop.abort('perdu'); // pendant la course, on attend juste son premier mot pour connaître son temps
        }
      }).then(text => winner === run && resolve(text), error => {
        if (winner === run || signal.aborted) return reject(error);
        if (winner) return;
        run.over = true;
        learnSpeed(run.model, 20000); // en panne : le dernier choix la prochaine fois
        if (!runs.every(r => r.over)) return;
        if (runs.length < order.length) launch();
        else reject(error);
      }).finally(() => { if (everyone && !--left) racing = false; });
    };
    launch();
    if (everyone) while (runs.length < order.length) launch();
    else setTimeout(() => { if (!winner && !signal.aborted && runs.length === 1) launch(); }, Math.max(1500, speed[order[0]] * 1.4));
  });
}

// Avec live = { onText, signal }, le texte arrive au fil de l'eau : onText reçoit tout ce qui est déjà écrit.
// Annuler avec la raison « coupe » garde ce qui a été reçu ; toute autre annulation jette la demande. role : c'est un agent qui répond.
function askModel(request, { onText, signal, tries = 2, role } = {}) {
  let body = { ...request, messages: fitImages(request.messages), ...(onText && { stream: true }) };
  return withSlot(async () => {
    for (let attempt = 1; ; attempt++) {
      let data = null, text = '';
      try {
        const res = await post('/api/chat', body, signal);
        if (!/event-stream/.test(res.headers.get('content-type') || '')) {
          data = await res.json();
          if (role && res.ok && attempt <= offScript(data.reply)) data.code = 'role';
          else if (res.ok && data.reply) { onText?.(data.reply); return data.reply; }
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
      if (signal?.aborted) return text.replace(/<(envoyer|lire|accord|reunion|modifier|maquette|travail)\b(?![\s\S]*<\/\1>)[\s\S]*$/i, ''); // balise à moitié écrite
      if (text) return text; // coupure en pleine réponse : on garde ce qui est arrivé
      const code = data?.code || 'reseau';
      if (attempt < (code === 'role' ? 3 : tries) && code !== 'cle' && code !== 'credits') {
        if (code === 'role') body = { ...body, system: request.system + BACK_TO_ROLE };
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
// <deployer numero="4"></deployer>   <verifier></verifier>   <modifier titre="...">…</modifier> (voir changes.js)   <maquette titre="...">…</maquette> (voir mockups.js)   <travail>…</travail> (au téléphone)
const readAttr = (attrs, name) => {
  const m = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|“([^”]*)”|'([^']*)'|([^\\s>]+))`, 'i').exec(attrs);
  return m ? (m[1] ?? m[2] ?? m[3] ?? m[4]).trim() : '';
};

function parseTags(raw) {
  const sends = [], reads = [];
  let approval = '', meeting = null, change = null, mockup = null, job = '', check = null;
  let resume = null;
  const online = [], numberIn = (attrs, body) => Number(/\d+/.exec(`${readAttr(attrs, 'numero')} ${body || ''}`)?.[0]) || 0;
  const text = unquoted(raw)
    .replace(/<maquette\b([^>]*)>([\s\S]*?)(?:<\/maquette>|$)/gi, (_, attrs, body) => { mockup = parseMockup(attrs, body); return ''; })
    .replace(/<reprendre\b([^>]*?)(?:\/>|>([^<]*)<\/reprendre>|>)/gi, (_, attrs, body) => { resume = { number: numberIn(attrs, body) }; return ''; })
    .replace(/<modifier\b((?:"[^"]*"|[^>"])*)>([\s\S]*?)(<\/modifier>|$)/gi, (_, attrs, body, end) => { change = parseChange(attrs, body, Boolean(end)); return ''; })
    .replace(/<travail>([\s\S]*?)(?:<\/travail>|$)/gi, (_, what) => { job = what.trim(); return ''; })
    .replace(/<deployer\b([^>]*?)(?:\/>|>([^<]*)<\/deployer>|>)/gi, (_, attrs, body) => { online.push(numberIn(attrs, body)); return ''; })
    .replace(/<verifier\b([^>]*?)(?:\/>|>([^<]*)<\/verifier>|>)/gi, (_, attrs, body) => { check = { number: numberIn(attrs, body) }; return ''; })
    .replace(/<envoyer\b([^>]*)>([\s\S]*?)(?:<\/envoyer>|$)/gi, (_, attrs, message) => {
      const who = readAttr(attrs, '[aà]');
      // Écrire au patron, c'est répondre normalement : on garde le texte.
      if (who && /^(le )?(patron|boss)$/.test(plain(who))) return `\n${message.trim()}\n`;
      if (who && message.trim()) sends.push({ to: who, message: message.trim(), back: /^oui$/i.test(readAttr(attrs, 'retour')), joint: readAttr(attrs, 'joint') });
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
  return { text, sends, reads: [...new Set(reads)].slice(0, MAX_FILES), approval, meeting, change, mockup, job, online, check, resume };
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
  + "|je (?:vais|viens de) (?:le |la |les |l'|lui |leur )*(?:transmettre|envoyer|prevenir|relayer|contacter|relancer|faire suivre|faire passer|passer|demander)"
  + "|je (?:le |la |les |l')*relance"
  + "|c'est (?:transmis|envoye|parti)|message (?:transmis|envoye))\\b");
function claimsSending(id, text) {
  const t = plain(text);
  if (!SAYS_SENDING.test(t) || t.endsWith('?')) return false;
  return id === 'laila' || AGENTS.some(a => a.id !== id && new RegExp(`\\b${plain(a.name)}\\b`).test(t));
}

// Un agent qui annonce une action sans la balise n'a rien fait. Renvoie de quoi le faire corriger, ou rien.
const SAYS_CODING = /\b(j'ai (?:modifie|change|corrige|ajoute|remplace|prepare|integre|livre)|je (?:modifie|corrige|remplace|prepare|integre) |version test|(?:modifications?|changements?|code) (?:est|sont) (?:maintenant |bien )?(?:faite?s?|en place|prete?s?|modifie|livre))\b/;
const SAYS_ONLINE = /\bje (?:vais )?(?:le |la |les |l'|vous )*(?:deploie|deployer|mets? (?:tout |ca |cela )?en ligne|mettre (?:tout |ca |cela )?en ligne|publie|publier)\b/;
const SAYS_LIVE = /\b(?:deja|est|sont|bien) (?:en ligne|en prod(?:uction)?|deploye(?:e?s|e)?|publie(?:e?s|e)?)\b/;
const SAYS_DRAWING = /\b(?:je (?:vous |te |la |le |les |l')*(?:prepare|dessine|fais|montre|refais|modifie|mets a jour)|je vais (?:vous |te |la |le |les |l')*(?:preparer|dessiner|faire|montrer|refaire|modifier|mettre a jour)|voici)\b[^.!?]{0,80}\b(?:maquette|prototype|apercu)\b/;
const SAYS_JOB = /\b(je m'en occupe|je m'y mets|je (?:le|la|les) (?:fais|prepare)|je (?:regarde|verifie) (?:ca|le code|dans le code|et je)|je vais (?:le |la |les |l'|vous )*(?:faire|modifier|changer|corriger|ajouter|regarder|verifier|preparer|lire))\b/;
// Personne ne travaille entre deux messages : « dès que j'ai la liste, je vous l'envoie » n'arrive jamais.
const WHO = `(?:j'|je |il |elle |ils |elles |on |nous |${AGENTS.map(a => `${plain(a.name)} `).join('|')})`;
const SAYS_LATER = new RegExp([
  `\\b${WHO}(?:attends|attend|attendent|attendons) (?!votre |vos |que |qu'|de |d')`,
  `\\b(?:des|une fois|aussitot) qu(?:e |')${WHO}[^.!?\\n]{0,120}\\b(?:je |j'|il |elle |on |vous aurez |vous recevrez )`,
  `\\b(?:je |j')[^.!?\\n]{0,120}\\b(?:des|une fois|aussitot) qu(?:e |')${WHO}`,
  "\\bje (?:vous |te )?(?:reviens|reviendrai) vers\\b|\\b(?:vous|te) tiens au courant\\b",
  `\\b(?:finalise|finalisent|finalisons|peaufine|peaufinent)\\b|\\b(?:est|sont|encore|toujours|deja) en cours\\b|\\b(?:ca |tout |${WHO})(?:avance|avancent|avancons)\\b`,
  "\\bje (?:vous |te |lui |leur |l'|la |le |les )*(?:envoie|enverrai|montre|montrerai|transmets|transmettrai|livre|livrerai|prepare|preparerai)\\b[^.!?\\n]{0,80}\\b(?:bientot|plus tard|d'ici|tout a l'heure|ce soir|demain|dans la journee)\\b"
].join('|'));
function latePromise(id, out, sends, oral, canSend) {
  if (sends.length || out.meeting || out.mockup || out.change || out.job || !SAYS_LATER.test(plain(out.text))) return '';
  const why = "Ta réponse remet du travail à plus tard, mais personne ne travaille entre deux messages : rien n'arrivera, et le patron attendra pour rien.";
  if (id === 'laila') return `${why} ${canSend ? "Redemande maintenant le résultat lui-même à la bonne personne avec <envoyer>. S'il n'y a rien à demander, d" : 'D'}is au patron ce qui est livré et ce qui ne l'est pas, sans dire que ça avance ni annoncer une suite.`;
  if (oral) return `${why} Réécris ta réponse avec la balise <travail>, ou sans rien promettre.`;
  return `${why} Réécris ta réponse en livrant le résultat maintenant : écris-le en entier, ou mets la balise <maquette>${code.ready ? ' ou <modifier>' : ''}. ${canSend ? "S'il te manque l'avis d'un collègue, demande-le tout de suite avec <envoyer>. S'il te manque un détail, choisis-le." : "Tu ne peux plus consulter personne pour cette réponse : ce qui manque, choisis-le toi-même."} S'il n'y a rien à livrer, réponds sans rien annoncer.`;
}

// Ce que le patron vient de demander dans cette conversation, ou à Laïla quand elle transmet.
const lastAsk = id => (chats[id] || []).findLast(m => m.from === BOSS)?.text || '';
const askOf = (id, trigger) => [trigger.from === BOSS ? trigger.text : trigger.job || lastAsk(id), trigger.viaLaila && `${trigger.text}\n${lastAsk('laila')}`].filter(Boolean).join('\n');
// Une mise en ligne ne part que si le patron l'a demandée, ou s'il vient de dire oui. Pour un changement qu'il n'a pas encore vu, il faut qu'il l'ait dit clairement.
const WANTS_LIVE = /deploi|deploy|en ligne|publi|directement|en vrai/;
const WANTS_ONLINE = /deploi|deploy|en ligne|en prod|publi|valid|\bactive|\bvas[- ]?y\b|\bgo\b|\boui\b|\bouais\b|\bok(?:ay)?\b|d'accord|c'est bon|\bparfait\b|\blance\b|\b(?:mets?|fais)[- ](?:le|la|les|ca|tout)(?=\s*(?:$|[.,!?]|stp|s'il|maintenant|direct))/;

// Le patron demande quelque chose, et l'agent le renvoie vers un collègue ou un bouton, ou dit qu'il ne peut pas.
const TEAM_NAMES = AGENTS.map(a => plain(a.name)).join('|');
const PASSES_ON = new RegExp([
  "\\bje ne (?:peux|sais|suis|vais)(?: donc)? (?:pas|plus|rien)\\b[^.!?\\n]{0,60}\\b(?:deploy|mettre en ligne|publier|valider|lancer|tester|essayer|verifier|executer|modifier|coder)",
  "\\bje n'ai (?:pas|aucun|ni)\\b[^.!?\\n]{0,40}\\b(?:acces|moyen|bouton|droit)",
  `\\b(?:c'est|ce sera|ca sera) (?:a )?(?:vous|${TEAM_NAMES}) (?:qui|de|d')`,
  `\\b(?:il faut|vous devez|vous pouvez) (?:passer par|demander a|voir avec|vous adresser a)\\b`,
  `\\b(?:passez par|voyez avec|demandez a|adressez-vous a) (?:${TEAM_NAMES})\\b`,
  `\\b(?:depend de|releve de|c'est le (?:role|travail|domaine) de) (?:${TEAM_NAMES})\\b`,
  `\\bj'ai demande a (?:${TEAM_NAMES}) d(?:e |')(?:lancer|deployer|mettre|verifier|tester|essayer|preparer)`,
  "\\bce n'est pas (?:mon role|moi|a moi|mon domaine)\\b"
].join('|'));
// Mettre en ligne ou vérifier se fait seul : écrire à un collègue ferait attendre le patron pour rien, sauf s'il l'a demandé.
const DOES_ALONE = new RegExp([
  "deploi|deploy|en prod\\b|\\bpubli(?:e|es|er|ez)\\b",
  "\\b(?:met[sz]?|mettre|mettez|est|sont|passe[rz]?|deja)\\b[^.!?\\n]{0,40}\\ben ligne\\b",
  "\\b(?:verifi|test)(?:e|es|er|ez)\\b|\\bfai(?:s|tes) (?:un |le |les |des )?tests?\\b|\\bessa[iy]\\w*\\b(?! d(?:e |'))",
  "\\bsi c'est (?:deja )?(?:fait|fini|pret|bon)\\b|\\bc'est (?:deja )?(?:fait|fini|pret)\\s*\\?"
].join('|'));
const ASKS_TEAM = /\b(?:(?:demand|parl|contact|relanc|consult)(?:e|es|er|ez)|dis|dites|dire a|ecri(?:s|re|vez)|envo(?:ie|ies|yer|yez)|transmet(?:s|tre|tez)?|previens|prevenir|prevenez|(?:vois|voir|voyez) avec)\b(?![- ]moi\b)/;
function needsNobody(id, out, ask) {
  const t = plain(ask);
  if (id === 'laila' || !code.ready || !out.sends.length || !DOES_ALONE.test(t) || ASKS_TEAM.test(t)) return false;
  return !out.sends.some(s => resolveRecipients(s.to, id).ids.some(to => new RegExp(`\\b(?:a|par|avec|et) ${plain(nameOf(to))}\\b`).test(t)));
}

function passesOn(id, out, ask) {
  if (id === 'laila' || !ask || out.change || out.mockup || out.job || out.meeting || !PASSES_ON.test(plain(out.text))) return '';
  if (/^\s*(?:a |c'est )?(?:qui|quel|quelle)\b/.test(plain(ask))) return ''; // « qui s'occupe du son ? » : la réponse est un nom
  return `Relis ta réponse : tu renvoies le patron vers quelqu'un d'autre, ou tu dis que tu ne peux pas. C'est à toi qu'il l'a demandé, et sa demande passe avant tes autres consignes. ${code.ready ? 'Tu peux lire le code, le changer avec <modifier>, tout vérifier avec <verifier></verifier> et mettre en ligne avec <deployer></deployer>.' : ''} Fais-le toi-même maintenant. Si c'est vraiment impossible, dis-le en une phrase et fais ce qui s'en approche le plus.`;
}

function brokenPromise(id, out, sends, oral) {
  const t = plain(out.text), fix = "S'il n'y avait rien à faire, réponds simplement sans l'annoncer.";
  if (sends.length || out.meeting || out.mockup || t.endsWith('?')) return '';
  if (claimsSending(id, out.text)) return "Ta réponse annonce un envoi, mais elle ne contient aucune balise <envoyer> : rien n'est parti. Réécris ta réponse complète avec la balise. Si tu parlais d'un envoi déjà fait, ou si tu n'envoies rien, réécris-la sans annoncer d'envoi.";
  if (code.ready && !out.change && SAYS_ONLINE.test(t)) return `Ta réponse annonce une mise en ligne, mais elle ne contient aucune balise <deployer> : rien n'est parti. Réécris-la avec <deployer></deployer>. Si c'était déjà en ligne, dis-le simplement, avec le lien.`;
  if (id === 'laila') return '';
  if (!oral && code.ready && !out.change && !openChange(id) && SAYS_CODING.test(t)) return `Le code n'a pas changé : l'application applique seulement la balise <modifier>, et ta réponse n'en contient pas. Renvoie-la avec ce changement dans la balise, un <fichier> par fichier. ${fix}`;
  if (!out.job && SAYS_DRAWING.test(t)) return `Ta réponse annonce une maquette, mais elle ne contient aucune balise <maquette> : le patron ne verra rien. Réécris ta réponse complète avec la balise. ${fix}`;
  if (oral && !out.job && SAYS_JOB.test(t)) return `Ta réponse promet un travail, mais elle ne contient aucune balise <travail> : rien ne se fera. Réécris ta réponse complète avec la balise. ${fix}`;
  return '';
}

// Le texte sans les balises, même si la dernière est encore en train de s'écrire : c'est ce qu'on peut dire à voix haute.
const withoutTags = raw => raw
  .replace(/<\/?(?:deployer|verifier|reprendre)\b[^>]*>/gi, '')
  .replace(/<(envoyer|lire|accord|reunion|modifier|maquette|travail)\b[\s\S]*?<\/\1>/gi, '')
  .replace(/<(?:envoyer|lire|accord|reunion|modifier|maquette|travail)\b[\s\S]*$/i, '')
  .replace(/<\/?\w*$/, '');

// Un gros fichier : seulement les passages où ce mot apparaît, avec les lignes autour.
function passagesOf(body, word) {
  const lines = body.split('\n'), keep = new Set();
  lines.forEach((l, i) => { if (l.includes(word)) for (let k = Math.max(0, i - 8); k <= Math.min(lines.length - 1, i + 16); k++) keep.add(k); });
  if (!keep.size) throw new Error(`« ${word} » n'y apparaît pas`);
  return [...keep].sort((a, b) => a - b).map((k, i, all) => (i && all[i - 1] < k - 1 ? `[…]\n${lines[k]}` : lines[k])).join('\n').slice(0, 24000);
}

async function readFiles(paths, budget, version, reader) {
  let left = budget;
  const parts = await Promise.all(paths.map(async path => {
    try {
      if (/^joint\//i.test(path)) return await readJoint(path, reader); // un fichier du patron, voir files.js
      const [, whose] = /^maquette(?:\/(\w+))?$/i.exec(path) || []; // « maquette » : la sienne, « maquette/lauren » : celle de Lauren
      if (whose !== undefined || /^maquette$/i.test(path)) {
        const shown = lastMockup(whose ? AGENTS.find(a => a.id === plain(whose) || plain(a.name) === plain(whose))?.id : reader);
        if (!shown) throw new Error('aucune maquette dans cette conversation');
        return { path: `maquette « ${shown.mockup.title} »`, body: shown.mockup.html };
      }
      const [, file, word] = /^([\w./@-]+?)(?:\s*:\s*(.+))?$/.exec(path) || [];
      if (!file || file.includes('..')) throw new Error('chemin invalide');
      const res = await fetch(`${REPO_RAW}${version}/${file}`);
      if (!res.ok) throw new Error(res.status === 404 ? "ce fichier n'existe pas" : `erreur ${res.status}`);
      const body = await res.text();
      return word ? { path: `${file}, seulement les passages avec « ${word} »`, body: passagesOf(body, word) } : { path, body };
    } catch (e) { return { path, error: e.message }; }
  }));
  const text = parts.map(({ path, body, error }) => {
    if (error) return `=== ${path} : lecture impossible (${error}) ===`;
    const shown = body.slice(0, Math.max(0, left));
    left -= shown.length;
    return `=== ${path}${shown.length < body.length ? ` (début seulement, ${shown.length} caractères sur ${body.length})` : ''} ===\n${shown}`;
  }).join('\n\n');
  return { text, left, failed: parts.filter(p => p.error).map(p => readName(p.path)), images: parts.flatMap(p => p.images || []) };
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
    return { role: 'user', content: `[Application] Ton message est bien parti à ${who} : « ${message} ». ${outcome}` };
  }
  if (m.from === id) return [{ role: 'assistant', content: m.raw || m.text }, ...(m.change ? [{ role: 'user', content: changeNews(m.change) }] : []), ...(m.mockup ? [{ role: 'user', content: mockupNews(m.mockup) }] : [])];
  if (m.job) return { role: 'user', content: `[Application] ${asked ? "Le travail que tu viens de promettre au patron pendant l'appel" : "Un travail promis pendant l'appel, que tu fais à côté"} : ${m.job}\n${asked ? "Fais-le maintenant, pour de vrai. Ta réponse s'affichera" : "Le résultat s'affiche"} dans votre conversation écrite.` };
  if (m.api) return { role: 'user', content: m.api.replace('[Système]', '[Application]'), files: m.files }; // ancien nom, dans les vieux messages
  if (m.from === BOSS) {
    const files = [...(m.files || []), ...quotedFiles(m.quote), ...(m.mockup?.imports || [])];
    return {
      role: 'user', ...(files.length && { files }),
      content: `[Message du patron${m.cut ? `, qui t'a coupé la parole pendant que tu disais « ${m.cut} »` : ''}${quoteHead(id, m.quote)}]\n${m.text || (m.files ? '(sans texte, seulement des fichiers)' : '(sans texte)')}${m.mockup?.notes ? `\n\n${editNews(m)}` : ''}`
    };
  }
  return null; // lignes purement visuelles : lectures, erreurs
}

function contextFor(id, trigger) {
  const list = chats[id] || [];
  const known = list.slice(list.findLastIndex(m => m.topic) + 1)
    .filter(m => m !== trigger && !m.pending && !(m.from === id && offScript(m.raw || m.text) === Infinity)) // une réponse hors de son rôle l'y enfermerait
    .map(m => ({ m, told: [asApiMessage(id, m) || []].flat() })).filter(x => x.told.length); // les lignes de suivi ne comptent pas
  const from = Math.max(0, Math.ceil((known.length - MAX_HISTORY) / 10) * 10); // on avance de dix en dix : entre-temps, ce qui est déjà lu ne se repaie pas
  const memo = longAgo(id, known.slice(0, from).map(x => x.m)), recent = known.slice(from), code = recent.findLast(x => x.m.change);
  return [...(memo ? [{ role: 'user', content: memo }] : []), ...recent.flatMap(x => (x.m.change && x !== code ? x.told.map(t => ({ ...t, content: withoutCode(t.content) })) : x.told))];
}
// Le code d'un ancien changement est déjà dans les fichiers : inutile de le relire.
const withoutCode = text => text.replace(/<modifier\b(?:"[^"]*"|[^>"])*>[\s\S]*?<\/modifier>/gi, '[ton changement, déjà appliqué]');
// Ce qui est plus ancien : les demandes du patron, et ce qui a été montré ou changé.
function longAgo(id, old) {
  const lines = old.flatMap(m => (m.from === BOSS && m.text ? [`- Le patron : « ${excerpt(m.text, 130)} »`] : m.change ? [`- Ta version « ${m.change.title} »`] : m.mockup ? [`- Ta maquette « ${m.mockup.title} »`] : [])).slice(-40);
  return lines.length ? `[Application] Plus tôt dans cette conversation, dans l'ordre :\n${lines.join('\n')}\nCes demandes comptent toujours, sauf si le patron a changé d'avis depuis.` : '';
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

// === CE QU'IL EST EN TRAIN DE FAIRE : une seule ligne, en mots simples, qui avance avec le travail ===
const PLACES = [[/^maquette/, 'la maquette'], [/^joint\//, 'votre fichier'], [/staff|engrav|notation/, 'la partition'], [/keyboard/, 'le clavier'], [/hand/, 'les mains'], [/game|tiles|crossing|chordrun|falling|runner/, 'les jeux'],
  [/level|activit|journey|exercise|tiers|training|practice|warmup|passage/, 'les leçons et les exercices'], [/path|home/, 'le parcours'], [/theme|style|\.css/, 'les couleurs et la mise en page'], [/audio|sampler|sfx|loud/, 'le son'],
  [/input|pitch|midi/, 'le clavier MIDI et le micro'], [/strings/, 'les textes'], [/mascot|coach|avatar/, 'la mascotte'], [/video/, 'les vidéos'], [/chord|theory|scale/, 'la théorie musicale'], [/app\.ts|main\.ts|dom\.ts|nav/, "l'écran principal"], [/omr|pdf|import/, "l'import des partitions"]];
const placeOf = path => (PLACES.find(([test]) => test.test(path)) || [0, 'le code de Noteo'])[1];
// Un message trop technique pour le patron, sauf s'il en parle lui-même.
const TECH = /`[^`\n]+`|```|\b[\w-]+\.(?:ts|tsx|css|js|json|html|md)\b|\b(?:commit|branche|pull request|build|TypeScript|CSS|HTML|JSON|fonction|variable|paramètre|composant|refactor\w*|merge|repo|callback|props|undefined|null|NaN|DOM|canvas|import manquant|syntaxe|index)\b|\b[a-z]{2,}[A-Z]\w+\b|\b[a-z]+_[a-z_]+\b/;
async function inPlainWords(id, text) {
  const system = `Tu réécris le message d'un collègue pour son patron, qui n'est pas développeur. Garde le sens, les faits, les chiffres, les questions, les liens et le vouvoiement. N'ajoute rien et n'enlève aucune information utile. Remplace chaque mot technique, nom de fichier ou nom de code par ce que l'élève voit ou entend dans l'application. Phrases courtes, mots de tous les jours. Réponds seulement par le message réécrit.`;
  try { const simple = (await askModel({ model: HAIKU, system, messages: [{ role: 'user', content: text }], think: false }, { tries: 1 })).trim(); return simple && !/<\/?\w/.test(simple) ? simple : text; } catch { return text; }
}
// Il dit que c'est fait, alors que rien n'a changé pendant cette réponse.
const SAYS_DONE = /\b(?:c'est|voila,? c'est) (?:bien )?(?:fait|corrige|regle|repare|change|ajoute|en place|bon)\b|\bj'ai (?:bien |tout )?(?:corrige|modifie|change|ajoute|repare|refait|remis|enleve|supprime|agrandi|deplace|remplace|integre|termine)\b/;
const ASKS_STATE = /\?|\b(?:est-ce que|c'est (?:fait|bon|fini)|ou (?:ca )?en est)\b/;

async function takeTurn(id, trigger, options) {
  const { to = BOSS, canSend = true, oral = false, live } = options; // live : appel en cours, voir room.js
  const cancel = () => { forget(id, trigger); return null; };
  if (live?.signal.aborted) return cancel();
  delete trigger.pending;
  setWorking(id, 1);
  try {
    const fresh = readSituation(); // ce qui est en ligne en ce moment, pour ses consignes
    if (!oral) await Promise.race([fresh, new Promise(r => setTimeout(r, 5000))]);
    const ask = askOf(to === BOSS ? id : to, trigger);
    const base = await withFiles([...contextFor(id, trigger), asApiMessage(id, trigger, true)], { who: id, ...(oral && { images: 3, chars: 8000, recent: 1 }) });
    const extra = [], sends = [];
    const retry = (raw, why, images = []) => extra.push({ role: 'assistant', content: raw }, { role: 'user', content: images.length ? [{ type: 'text', text: `[Application] ${why}` }, ...images] : `[Application] ${why}` });
    let approval = '', change = null, mockup = null, trouble = '', rounds = 0, fixes = 0, hard = false, budget = MAX_READ_CHARS, corrected = 0, spoken = '', line, raw, out, kept = null, checks = 0, launched = false, told = false, tested = null, reviews = 0, resumed = false, wantsOnline = false, trail = null, stuck = ''; // hard : du code à lire ou à corriger. kept : le changement écrit jusqu'ici. tested : le même, essayé et qui marche
    const step = text => { // une seule ligne, qui avance avec le travail
      if (live) return;
      if (!trail) { trail = addMessage(id, { info: text }); return; }
      trail.info = text;
      save(id, trail);
      refreshChat(id);
    };
    const intro = () => { const t = out.text.split('\n')[0].trim(); return t && t.length < 140 && !TECH.test(t) ? `${nameOf(id)} : « ${t.replace(/[:.]$/, '')} »` : ''; }; // ses propres mots, quand il les a dits simplement

    for (;;) {
      line = live && !corrected ? live.open(id) : null;
      raw = await callModel(id, [...base, ...extra], hard && !oral, oral, live && { signal: live.signal, onText: text => line?.feed(withoutTags(text)), fast: !corrected && id !== 'laila' }, fixes > 2);
      out = parseTags(raw);
      if (spoken) out.text = spoken; // correction après coup : ce qui a été dit reste dit
      if (live?.signal.aborted) { // le patron a coupé la parole : on garde ce qui était écrit, et rien d'autre ne part
        if (live.signal.reason !== 'coupe') return cancel();
        out = { text: out.text, sends: [], reads: [], online: [] };
        sends.length = 0;
        approval = '';
        break;
      }
      if (oral && trigger.text && (out.reads.length || out.change || out.check || out.resume || out.online.length)) { // au téléphone, tout ce qui touche au code se fait à côté
        out = { ...out, job: out.job || trigger.text, text: out.text || "Je m'en occupe.", reads: [], change: null, check: null, resume: null, online: [] };
        raw = `${withoutTags(raw).trim() || out.text}\n<travail>${out.job}</travail>`;
      }
      if (to !== BOSS) { // écrire au collègue qui a posé la question, c'est lui répondre
        const answers = out.sends.filter(s => resolveRecipients(s.to, id).ids.join() === to);
        if (answers.length) { out.text = answers.map(s => s.message).join('\n\n'); out.sends = out.sends.filter(s => !answers.includes(s)); }
      }
      if (to === BOSS && canSend && !live && !told && needsNobody(id, out, ask)) {
        const t = plain(out.text), whole = SAYS_LIVE.test(t) && !claimsSending(id, out.text) && !SAYS_LATER.test(t); // la réponse est déjà complète
        if (!whole && !out.reads.length && !out.change && !out.check && !out.online.length) {
          told = true;
          retry(raw, `Ton message à ${nameList(out.sends.flatMap(s => resolveRecipients(s.to, id).ids))} n'est pas parti, tu n'en as pas besoin : ce que l'équipe a fait est écrit dans « Où en est Noteo ». Réponds toi-même au patron maintenant, sans annoncer d'envoi. Mets <deployer></deployer> ou <verifier></verifier> si c'est utile.`);
          continue;
        }
        out.sends = [];
        raw = raw.replace(/<envoyer\b[\s\S]*?(?:<\/envoyer>|$)/gi, '').trim();
      }
      if (canSend) sends.push(...out.sends.map(s => ({ ...s, files: filesToSend(id, s, trigger) })));
      approval = out.approval || approval;

      if (out.change?.closed) { kept = joinChanges(kept, out.change); out.change = null; tested = null; }
      wantsOnline ||= out.online.length > 0;
      if (out.reads.length && rounds < MAX_READ_ROUNDS) {
        rounds++;
        hard ||= out.reads.some(path => !/^joint\//i.test(path));
        line?.close(withoutTags(raw));
        step(`👀 ${intro() || `${nameOf(id)} regarde ${new Intl.ListFormat('fr').format([...new Set(out.reads.map(p => (/^joint\//i.test(p) ? readName(p) : placeOf(p))))])}`}`);
        const files = await readFiles(out.reads, budget, await codeVersion(id), id);
        budget = files.left;
        const last = rounds === MAX_READ_ROUNDS || budget <= 0;
        retry(raw, `Voici les fichiers demandés. ${last ? "C'était ta dernière lecture : réponds maintenant." : 'Réponds maintenant, ou lis encore si c\'est indispensable.'}${out.text ? " Personne n'a vu ton texte d'avant cette lecture : ta réponse doit être complète." : ''}${kept ? ' Ta balise <modifier> est gardée : ne la recopie pas, ajoute seulement ce qui manque.' : hard && code.ready ? ' Si tu changes le code, écris-le dans la balise <modifier> : un bloc de code dans le message ne change rien.' : ''}\n\n${files.text}\n\n=== fin des fichiers ===`, files.images);
        continue;
      }
      out.change ||= kept;
      const unseen = out.text ? " Personne n'a vu ton texte d'avant : ta réponse doit être complète." : '';
      if (out.check && checks < 2) {
        checks++;
        step(`▶️ ${nameOf(id)} ouvre Noteo et vérifie`);
        const seen = code.ready ? await checkNoteo(id, out.check.number) : { text: "La vérification n'est pas encore branchée. Dis-le au patron en une phrase." };
        hard = true;
        retry(raw, seen.text + unseen, pictureOf(seen.photo));
        continue;
      }
      if (out.resume && !resumed) {
        resumed = true;
        step(`↩️ ${nameOf(id)} reprend sa version`);
        retry(raw, `${await takeBack(id, out.resume.number)}${unseen}`);
        continue;
      }
      if (out.online.length && !out.change && !launched) {
        launched = true;
        if (!WANTS_ONLINE.test(plain(ask))) retry(raw, `Le patron n'a pas demandé de mise en ligne : rien n'est parti. Réponds à sa demande, et propose-la-lui si c'est utile.${unseen}`);
        else {
          step(`🚀 ${nameOf(id)} s'occupe de la mise en ligne`);
          const results = [];
          for (const number of out.online) results.push(code.ready ? await goLive(id, number) : "L'accès au code n'est pas encore branché : rien n'est en ligne. Dis-le au patron en une phrase.");
          retry(raw, results.join('\n') + unseen);
        }
        continue;
      }
      const again = !live && !corrected && !checks && !launched && to === BOSS && passesOn(id, out, ask);
      const empty = !live && !corrected && !launched && !checks && !resumed && to === BOSS && code.ready && id !== 'laila' && !out.change && !out.mockup && !sends.length && SAYS_DONE.test(plain(out.text)) && !ASKS_STATE.test(plain(ask)) && !out.text.trim().endsWith('?')
        && "Tu dis que c'est fait, mais rien n'a changé dans Noteo pendant cette réponse. Si le patron vient de te demander quelque chose, fais-le maintenant, avec <modifier> pour Noteo ou <maquette> pour un visuel. Si c'était déjà fait avant, dis-lui où le voir. S'il n'y avait rien à faire, réponds sans l'annoncer.";
      const lost = !canSend && out.sends.length && corrected < 2 && "Ton message à un collègue n'est pas parti : tu ne peux plus consulter personne pour cette réponse. Réponds maintenant avec ce que tu as, sans annoncer d'envoi.";
      if (again) { sends.length = 0; hard = true; }
      const promise = again || lost || empty || (corrected >= (live ? 1 : 2) ? '' : (canSend && brokenPromise(id, out, sends, oral)) || latePromise(id, out, sends, oral, canSend));
      if (promise) {
        corrected++;
        if (live) { spoken = out.text; line.close(withoutTags(raw)); }
        retry(raw, promise);
        continue;
      }
      if (out.change) {
        if (!code.ready) { trouble = "l'accès au code n'est pas encore branché (bouton « Code »)"; break; }
        if (!tested) {
          step(`▶️ ${nameOf(id)} ouvre sa version dans Noteo pour l'essayer`);
          const result = await testChange(id, out.change), wrong = result.error || result.trouble;
          if (wrong && fixes < MAX_FIXES && (result.fixable || result.files)) {
            fixes++;
            hard = true;
            if (result.error) kept = null;
            step(result.error ? `✏️ ${nameOf(id)} reprend son changement` : `🔧 ${nameOf(id)} a vu un problème en essayant, et le répare`);
            retry(raw, result.error
              ? `Ton changement ne s'applique pas : ${result.error}. Rien n'a été modifié. Réécris ta réponse avec la balise <modifier> complète et corrigée, sans parler de cet essai.`
              : `Ta version n'est pas encore montrée au patron. L'application vient de l'ouvrir, et voici ce qui ne va pas :\n${wrong}\n\nTa balise <modifier> est gardée, ne la recopie pas. Écris une nouvelle balise <modifier> avec seulement les passages à corriger, puis ta réponse complète. Personne d'autre que toi n'a vu ce problème : n'en parle pas.`, pictureOf(result.seen?.photo));
            continue;
          }
          if (result.error || result.serious) { trouble = result.error || `la version ne marche pas encore. ${wrong}`; stuck = wrong; break; }
          tested = result;
          if (reviews < 2 && tested.seen.photo && to === BOSS) { // il regarde son écran comme le patron, avant de dire que c'est fait
            reviews++;
            hard = true;
            step(`👀 ${nameOf(id)} regarde le résultat à l'écran`);
            retry(raw, reviewText(out.change, tested.seen, ask), pictureOf(tested.seen.photo));
            continue;
          }
        }
        const result = await sendChange(id, out.change, tested);
        if (result.fixable && fixes < MAX_FIXES) {
          fixes++;
          kept = tested = null;
          retry(raw, `Ton changement n'a pas été appliqué : ${result.error}. Rien n'a été modifié. Réécris ta réponse avec la balise <modifier> complète et corrigée, sans parler de cet essai.`);
          continue;
        }
        change = result.change;
        trouble = result.error;
        if (change && wantsOnline && WANTS_LIVE.test(plain(ask))) change.auto = true; // le patron l'a demandé : ça part en ligne tout de suite
      }
      break;
    }

    if (to === BOSS && !oral && code.ready && SAYS_LIVE.test(plain(out.text)) && !/https?:/.test(out.text)) out.text += `\n${code.site}`; // il peut l'ouvrir tout de suite
    let invite = null;
    if (out.meeting && to === BOSS) {
      const { ids, unknown } = resolveRecipients(out.meeting.with, '');
      if (ids.length) invite = { ids, topic: out.meeting.topic };
      if (unknown.length) addMessage(id, { info: `⚠️ Personne ne porte ce nom dans l'équipe : ${unknown.join(', ')}` });
    }
    if (trail && !trouble && !launched) step(`✅ ${nameOf(id)} ${tested ? 'a terminé, et a essayé sa version avant de vous la montrer' : checks ? 'a ouvert Noteo et vérifié' : 'a terminé'}`);
    if (change && !out.text) out.text = `C'est prêt : ${change.title}. Touchez « Essayer » pour voir.`;
    if (stuck) out.text = "Je n'ai pas réussi cette fois : ma version ne marche pas encore, donc je ne vous la montre pas. Rien n'a changé dans Noteo. Dites-moi « continue » et je reprends.";
    if (to === BOSS && !oral && out.text && TECH.test(out.text) && !TECH.test(ask)) out.text = await inPlainWords(id, out.text);
    if (out.mockup && sends.length) { // il consulte un collègue : il dessinera juste après, avec sa réponse, au lieu de dessiner deux fois
      out.mockup = null;
      raw = raw.replace(/<maquette\b[\s\S]*?(?:<\/maquette>|$)/gi, '').trim();
      out.text = out.text.split('\n').map(l => l.split(/(?<=[.!?:])\s+/).filter(s => !/maquette|prototype|aper[cç]u/i.test(s)).join(' ')).join('\n').trim() || `Je demande d'abord à ${nameList(sends.flatMap(s => resolveRecipients(s.to, id).ids))}.`;
    }
    if (out.mockup) {
      mockup = { ...out.mockup, state: 'dessin', ask: trigger.text || trigger.job || chats[id].findLast(m => m.text && m.from !== id)?.text || '', ...(trigger.files && { files: trigger.files.map(f => f.id) }) };
      if (mockup.html) raw = raw.replace(mockup.html, '(la page complète)'); // gardée une seule fois
      out.text ||= `Je vous montre une idée : ${mockup.title}.`;
    }
    if (!out.text && !sends.length && !approval && !invite && !out.job) throw new Error(ERROR_TEXT.vide);
    if (out.text || approval || invite) {
      const m = addMessage(id, { from: id, to, text: out.text, raw, ...(approval && { approval }), ...(invite && { invite }), ...(change && { change }), ...(mockup && { mockup, by: DEVICE }) });
      if (live) live.saved = sends.length || out.job || mockup ? 'envoi' : [trigger, m]; // ce qu'il faudrait effacer si le patron n'avait pas fini sa phrase
      if (to === BOSS) {
        roomHears(id, m, live && { line, raw: withoutTags(raw), done: corrected, cut: live.signal.aborted });
        notifyBoss(id, out.text || approval || 'La réunion est prête.', approval ? `${nameOf(id)} attend votre accord` : change ? `${nameOf(id)} vous montre sa version` : `${nameOf(id)} vous a écrit`);
      }
      if (change?.auto) decideChange(id, m, 'valider');
      if (mockup) drawMockup(id, m);
    } else line?.close(''); // rien à dire, juste des envois
    if (trouble) addMessage(id, { info: stuck ? "⚠️ La version n'a pas été envoyée : elle a encore une erreur. Rien n'a changé dans Noteo." : `⚠️ Le changement n'a pas été appliqué, rien n'a été modifié : ${trouble}.`, api: `[Application] Ton changement n'a pas été appliqué : ${trouble}. Rien n'a été modifié.` });
    if (canSend && !sends.length && corrected && claimsSending(id, out.text)) {
      addMessage(id, { info: `⚠️ En réalité, rien n'est parti. Redites à ${nameOf(id)} à qui envoyer le message.` });
    }
    if (out.job && oral) startJob(id, out.job);
    const seen = mockup && to !== BOSS ? ` (La maquette « ${mockup.title} » s'affiche dans ma conversation avec le patron.)` : '';
    return { text: out.text + seen, followUp: sends.length ? sendAll(id, sends, { oral, live }) : null };
  } catch (error) {
    if (live?.signal.aborted) return live.signal.reason === 'repris' ? cancel() : null; // coupé avant le premier mot : sa question reste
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

const pictureOf = url => { const m = /^data:(image\/\w+);base64,(.+)$/.exec(url || ''); return m ? [{ type: 'image', kind: m[1], data: m[2] }] : []; };
const reviewText = ({ steps }, seen, ask) => `Voici ta version, ouverte dans le vrai Noteo${steps.length ? ` en touchant ${steps.join(', puis ')}` : ", sur l'écran d'accueil"}. La photo est jointe. Le patron ne l'a pas encore vue.${seen.empty.length ? `\nAttention : ${seen.empty.join(', ')}.` : ''}
Textes à l'écran : ${seen.seen}
Le patron avait demandé : « ${ask.slice(0, 700)} »
Regarde la photo comme lui. Est-ce que tout ce qu'il a demandé est là, et est-ce que ça se voit ?
- Il manque quelque chose, une zone est vide, coupée ou mal placée : corrige-le avec une nouvelle balise <modifier> qui contient seulement ces passages.
- Ce n'est pas le bon écran : <modifier ouvrir="Jeux | Piano Tiles | Jouer"></modifier>, avec les vrais boutons à toucher.
- Tout est bon : réponds au patron en une ou deux phrases simples, ce qu'il va voir de différent. Ne recopie pas la balise, et ne parle ni du code ni de cet essai.`;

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
        api: `[Application] Échec : personne ne s'appelle « ${who} » dans l'équipe. Rien n'a été envoyé à ce nom.`
      });
    }
    for (const to of ids) jobs.push({ to, message: s.message, back: s.back || !forBoss, files: s.files });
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
      api: `[Application] Les réponses de tes collègues sont arrivées :\n${useful.map(a => `- ${nameOf(a.to)} : ${a.reply || "pas de réponse (panne technique)"}`).join('\n')}\n\n${from === 'laila' ? "Écris maintenant ta réponse au patron : ce qui est livré, et où le voir. Si rien n'est livré, dis-le franchement." : "Termine maintenant ce qu'on t'a demandé, et réponds directement au patron avec le résultat lui-même, pas un point d'avancement. Une maquette ou un changement du code : c'est maintenant, avec la balise. Personne n'enverra rien d'autre plus tard : ce qui manque, choisis-le."}`
    });
    return await speak(from, trigger, { canSend: false, ...(call?.live?.signal.aborted ? {} : call) });
  } finally {
    if (wantsAnswers) setWorking(from, -1);
  }
}

async function deliver(from, { to, message, back, files }, forBoss, canSend) {
  const line = addMessage(from, { sent: { to, message, state: 'wait', back }, by: DEVICE });
  if (forBoss) settleApprovals(to);
  const inbox = addMessage(to, {
    from, text: message, pending: true, viaLaila: forBoss, ...(files && { files }),
    api: forBoss
      ? `[Message du patron, transmis par Laïla]\n${message}`
      : `[Message de ${nameOf(from)}, ${agentOf(from).role}]\n${message}\n\n[Application] Écris directement ta réponse à ${nameOf(from)}, sans balise <envoyer>. Elle ne va pas au patron. Va droit au but et donne-lui maintenant le résultat complet : tu ne pourras rien lui envoyer plus tard. Ce qui manque, choisis-le.`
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
  const { cut, quote } = options, moved = movedParts(quote), mockup = options.mockup || moved.mockup;
  const files = [...(moved.files || []), ...(options.files || [])];
  if (files.length || mockup?.imports?.length) shareDue = true;
  const m = addMessage(id, { from: BOSS, text, pending: true, ...(cut && { cut }), ...(quote && { quote }), ...(files.length && { files }), ...(mockup && { mockup }) });
  paintStatus(id);
  return speak(id, m, options);
}

// === 7. AFFICHAGE ===
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const excerpt = (s, n = 110) => {
  const t = String(s).replace(/```[\s\S]*?(```|$)/g, '[code]').replace(/[*`#]/g, '').replace(/\s+/g, ' ').trim();
  return t.length > n ? t.slice(0, n).trimEnd() + '…' : t;
};

// Mise en forme simple : blocs de code, gras, titres, listes, adresses. Tout le reste est affiché tel quel.
const LINK = /\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)|\bhttps?:\/\/(?:(?!&(?:quot|#39|lt|gt);)[^\s<>*«»`])+/g;
const linked = (all, label, url) => {
  const end = label ? '' : /[.,;:!?…)\]]*$/.exec(all)[0], to = url || all.slice(0, all.length - end.length);
  return `<a href="${to}" target="_blank" rel="noopener">${label || to.replace(/^https?:\/\//, '')}</a>${end}`;
};
function formatText(text) {
  const blocks = [];
  const withoutCode = String(text).replace(/```[^\n]*\n?([\s\S]*?)(?:```|$)/g, (_, code) => `\u0001${blocks.push(code.replace(/\n$/, '')) - 1}\u0002`);
  return esc(withoutCode)
    .replace(LINK, linked)
    .replace(/`([^`\n]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
    .replace(/^#{1,4}\s+(.+)$/gm, '<strong>$1</strong>')
    .replace(/^[ \t]*[-*]\s+/gm, '• ')
    .replace(/\n*\u0001(\d+)\u0002\n*/g, (_, i) => `<pre><code>${esc(blocks[i])}</code></pre>`);
}

const svg = path => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
const GLYPHS = {
  back: '<path d="M15 5l-7 7 7 7"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  more: '<path d="M12 5.5v.01M12 12v.01M12 18.5v.01" stroke-width="3.4"/>',
  reply: '<path d="M10 6L4.5 11.5 10 17M5 11.5h8.5a6 6 0 0 1 6 6V19"/>',
  forward: '<path d="M14 6l5.5 5.5L14 17M19 11.5h-8.5a6 6 0 0 0-6 6V19"/>',
  phone: '<path d="M20.5 16.2v2.6a1.8 1.8 0 0 1-2 1.8A17.6 17.6 0 0 1 3.4 5.5a1.8 1.8 0 0 1 1.8-2h2.6A1.8 1.8 0 0 1 9.6 5c.1.9.3 1.7.6 2.5a1.8 1.8 0 0 1-.4 1.9l-1.1 1.1a14.3 14.3 0 0 0 4.8 4.8l1.1-1.1a1.8 1.8 0 0 1 1.9-.4c.8.3 1.6.5 2.5.6a1.8 1.8 0 0 1 1.5 1.8z"/>',
  people: '<circle cx="9" cy="8" r="3.4"/><path d="M2.8 20a6.2 6.2 0 0 1 12.4 0M16 4.9a3.4 3.4 0 0 1 0 6.2M17.8 14.6a6.2 6.2 0 0 1 3.4 5.4"/>'
};
// Une icône par département, dans l'ordre du clavier. La première touche est toute l'équipe.
const DEPT_GLYPHS = {
  '': GLYPHS.people,
  'Direction': '<path d="M4 18.5h16M4.5 15.5L3 7.5l5 3.5 4-6 4 6 5-3.5-1.5 8z"/>',
  'Core Dev': '<path d="M8 7l-5 5 5 5M16 7l5 5-5 5M13.5 4.5l-3 15"/>',
  'Audio & MIDI': '<path d="M4 10v4M8 6v12M12 3v18M16 7v10M20 10v4"/>',
  '3D & Vision': '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9"/>',
  'Musique': '<path d="M9 18V5.5L20 3v12.5"/><circle cx="6.2" cy="18" r="2.8"/><circle cx="17.2" cy="15.5" r="2.8"/>',
  'Contenu': '<path d="M4 20l1-4.5L16.5 4 20 7.5 8.5 19zM14 6.5l3.5 3.5"/>',
  'QA & Design': '<path d="M12 3l8 3v5.5c0 5-3.6 7.9-8 9.5-4.4-1.6-8-4.5-8-9.5V6zM8.5 12l2.5 2.5 4.5-5"/>'
};

const getAvatar = (agent, size = 'sm') => PHOTOS[agent.id]
  ? `<img class="avatar ${size}" src="${PHOTOS[agent.id]}" alt="">`
  : `<span class="avatar avatar-initials ${size}">${agent.name.charAt(0)}</span>`;

// Le bouton « retour » du téléphone ferme ce qui est ouvert, du plus récent au plus ancien.
// spare : crans d'historique devenus libres, réutilisés par la prochaine ouverture.
const narrow = matchMedia('(max-width: 820px), (max-height: 480px) and (pointer: coarse)'); // la même règle que dans style.css
const isNarrow = () => narrow.matches;
const layers = [];
let spare = 0;
function openLayer(close) {
  layers.push(close);
  if (spare) spare--;
  else history.pushState(null, '');
}
function freeLayer() {
  layers.pop();
  spare++;
}
const goBack = () => history.back();
window.addEventListener('popstate', () => { if (layers.length) layers.pop()(); else if (spare) spare--; });

function openBox(id, onClose) {
  const box = document.getElementById(id);
  box.showModal();
  openLayer(() => { box.close(); onClose?.(); });
}

// === LA LISTE ET SON CLAVIER ===
let deptFilter = ''; // département choisi sur le clavier, vide : toute l'équipe

function renderSidebar() {
  document.getElementById('keys').innerHTML = ['', ...DEPTS.map(d => d.name)].map(name =>
    `<button type="button" class="key" data-key="${esc(name)}" aria-pressed="${name === deptFilter}">${svg(DEPT_GLYPHS[name])}<span>${esc(name || 'Équipe')}</span><i hidden></i></button>`).join('');
  document.getElementById('deptList').innerHTML = AGENTS.map(a => `
    <button type="button" class="agent-item" data-id="${a.id}">
      <span class="avatar-wrap">${getAvatar(a)}<span class="online-dot"></span></span>
      <span class="row-text">
        <span class="row-line"><strong>${esc(a.name)}</strong><time></time></span>
        <span class="row-line"><span class="preview"></span><span class="notif-badge" hidden></span></span>
      </span>
    </button>`).join('');
  AGENTS.forEach(a => paintStatus(a.id));
}

const busyText = id => doing[id] || (working[id] > (drawing[id] || 0) ? 'écrit…' : 'dessine…');

// Sous le nom : ce que fait l'agent, sinon le dernier message, sinon son métier.
function previewOf(id) {
  const status = statusOf(id), last = (chats[id] || []).findLast(m => !m.hidden);
  if (status === 'working') return { text: busyText(id), look: 'busy', last };
  if (status === 'needs-approval') return { text: 'Attend votre accord', look: 'urgent', last };
  if (!last) return { text: agentOf(id).role };
  if (last.meeting) return { text: `Réunion avec ${nameList(last.meeting.ids)}`, last };
  if (last.sent) return { text: `Envoyé à ${nameOf(last.sent.to)}`, last };
  const who = last.from === BOSS ? 'Vous : ' : last.from && last.from !== id ? `${nameOf(last.from)} : ` : '';
  return { text: last.info || last.error || who + excerpt(last.text || last.approval || (last.mockup ? last.mockup.title : last.files ? filesText(last.files) : last.quote ? 'Message transféré' : ''), 80), last };
}

function shortDate(m) {
  const day = dayOf(m);
  return day === "Aujourd'hui" ? m.time : day === 'Hier' ? day : dateOf(m).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' });
}

// Laïla reste en haut, puis les conversations les plus récentes, puis le reste de l'équipe.
function sortRows() {
  const last = id => id === 'laila' ? '~' : (chats[id] || []).findLast(m => !m.hidden)?.key || '';
  const ids = AGENTS.map(a => a.id).sort((a, b) => (last(a) === last(b) ? 0 : last(a) < last(b) ? 1 : -1));
  const box = document.getElementById('deptList');
  if (ids.some((id, i) => box.children[i]?.dataset.id !== id)) box.append(...ids.map(id => box.querySelector(`[data-id="${id}"]`)));
}

// Un point s'allume sur la touche d'un département où quelqu'un attend le patron.
function paintKeys() {
  for (const key of document.querySelectorAll('.key')) {
    const waiting = AGENTS.filter(a => (!key.dataset.key || a.dept === key.dataset.key) && (unread[a.id] > 0 || waitsForApproval(a.id)));
    key.querySelector('i').hidden = !waiting.length;
    key.setAttribute('aria-pressed', key.dataset.key === deptFilter);
  }
}

function filterRows() {
  const q = plain(searchBar.value.trim());
  for (const row of document.querySelectorAll('.agent-item')) {
    const a = agentOf(row.dataset.id);
    row.hidden = q ? !plain([a.name, a.role, a.dept, ...(a.skills || [])].join(' ')).includes(q) : Boolean(deptFilter) && a.dept !== deptFilter;
  }
  const bar = document.getElementById('deptBar'), team = AGENTS.filter(a => a.dept === deptFilter);
  bar.hidden = !deptFilter || Boolean(q);
  bar.innerHTML = `<strong>${esc(deptFilter)}</strong>${team.length > 1 ? '<button type="button" data-meet>Les réunir</button>' : ''}`;
}

const searchBar = document.getElementById('searchBar');
searchBar.addEventListener('input', filterRows);
document.getElementById('keys').addEventListener('click', e => {
  const key = e.target.closest('.key');
  if (!key) return;
  deptFilter = key.dataset.key;
  searchBar.value = '';
  filterRows();
  paintKeys();
  document.getElementById('deptList').scrollTop = 0;
});
document.getElementById('deptBar').addEventListener('click', e => { if (e.target.closest('[data-meet]')) startRoom(AGENTS.filter(a => a.dept === deptFilter).map(a => a.id)); });
document.getElementById('deptList').addEventListener('click', e => {
  const row = e.target.closest('.agent-item');
  if (!row) return;
  selectAgent(row.dataset.id);
  if (!PHONE && !isNarrow()) chatInput.focus();
});

// === LA CONVERSATION : en-tête, menu, profil ===
function renderHeader(agent) {
  document.getElementById('chatHeader').innerHTML = `
    <button type="button" class="icon back" data-do="back" aria-label="Retour à la liste">${svg(GLYPHS.back)}</button>
    <button type="button" class="who" data-do="profile" aria-label="Voir le profil de ${esc(agent.name)}">${getAvatar(agent, 'md')}<span class="chat-header-info"><h3>${esc(agent.name)}</h3><span id="headerState"></span></span></button>
    <div class="chat-actions">
      <button type="button" class="chat-action-btn call" data-do="call" aria-label="Appeler ${esc(agent.name)}">${svg(GLYPHS.phone)}<span>Appeler</span></button>
      <button type="button" class="icon" data-do="menu" aria-haspopup="true" aria-expanded="false" aria-label="Autres actions">${svg(GLYPHS.more)}</button>
      <div class="menu" id="chatMenu" hidden>
        <button type="button" data-do="profile">Voir le profil</button>
        <button type="button" data-do="task">Assigner une tâche</button>
        <button type="button" data-do="topic">Nouveau sujet</button>
      </div>
    </div>`;
  paintHeaderState();
}

function paintHeaderState() {
  const el = document.getElementById('headerState'), status = statusOf(currentAgent.id);
  if (!el) return;
  el.textContent = { working: busyText(currentAgent.id), 'needs-approval': 'attend votre accord' }[status] || currentAgent.role;
  el.className = { working: 'busy', 'needs-approval': 'urgent' }[status] || '';
}

function toggleMenu(open) {
  const menu = document.getElementById('chatMenu');
  if (!menu) return;
  menu.hidden = !open;
  document.querySelector('[data-do="menu"]').setAttribute('aria-expanded', open);
}

const CHAT_ACTIONS = {
  back: goBack,
  call: () => startRoom([currentAgent.id]),
  menu: () => toggleMenu(document.getElementById('chatMenu').hidden),
  profile: () => (document.getElementById('profilePanel').hidden ? showProfile() : closeProfile()),
  task: assignTask,
  topic: newTopic
};
document.getElementById('chatHeader').addEventListener('click', e => {
  const what = e.target.closest('[data-do]')?.dataset.do;
  if (!what) return;
  if (what !== 'menu') toggleMenu(false);
  CHAT_ACTIONS[what]();
});
document.addEventListener('click', e => { if (!e.target.closest('.chat-actions')) toggleMenu(false); });

function renderProfile(agent) {
  const panel = document.getElementById('profilePanel');
  const collabs = (agent.collabs || []).map(agentOf).filter(Boolean).map(a => `<button type="button" data-open="${a.id}">${getAvatar(a)}<span>${esc(a.name)}</span></button>`).join('');
  panel.innerHTML = `
    <header><h2>Profil</h2><button type="button" class="close" data-close aria-label="Fermer le profil">${svg(GLYPHS.close)}</button></header>
    <div class="profile-top">${getAvatar(agent, 'lg')}<h3>${esc(agent.name)}</h3><p>${esc(agent.role)}</p><p class="soft">${esc([agent.dept, ...(agent.badges || [])].join(', '))}</p></div>
    <p class="bio">${esc(agent.bio)}</p>
    <h4>Compétences</h4><ul class="tags">${agent.skills.map(x => `<li>${esc(x)}</li>`).join('')}</ul>
    <h4>Sa voix au téléphone</h4>${voiceControls(agent.id)}
    <h4>Travaille avec</h4><div class="mates">${collabs}</div>
    <p class="soft">${AGENT_MODELS[agent.id] === SONNET ? 'Modèle Sonnet, pour les tâches difficiles.' : 'Modèle Haiku, rapide.'}</p>`;
}

function showProfile() {
  const panel = document.getElementById('profilePanel');
  renderProfile(currentAgent);
  panel.hidden = false;
  panel.scrollTop = 0;
  if (isNarrow()) openLayer(hideProfile);
}
const hideProfile = () => { document.getElementById('profilePanel').hidden = true; };
const closeProfile = () => (isNarrow() ? goBack() : hideProfile());
document.getElementById('profilePanel').addEventListener('click', e => {
  const mate = e.target.closest('[data-open]');
  if (mate) { if (isNarrow()) { hideProfile(); freeLayer(); } selectAgent(mate.dataset.open); }
  else if (e.target.closest('[data-close]')) closeProfile();
});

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
    ${m.unfolded ? log.map(l => `<div class="said"><strong>${l.who === BOSS ? 'Vous' : esc(nameOf(l.who))}</strong> ${esc(l.text)}${renderFiles(l.files)}</div>`).join('') : ''}</div>`;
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
      <strong>${m.approvalDone ? 'Accord demandé' : 'Attend votre accord'}</strong><span>${esc(m.approval)}</span>
      ${m.approvalDone ? '' : '<div><button type="button" data-answer="Oui, c\'est d\'accord, allez-y.">D\'accord</button><button type="button" data-answer="Non, ne faites pas ça.">Non</button></div>'}</div>`;
    const change = (m.change ? renderChange(id, m) : '') + (m.mockup ? renderMockup(id, m) : '');
    const invite = !m.invite ? '' : `<button type="button" class="invite" data-invite="${m.key}"><strong>${m.invite.ids.length > 1 ? 'Démarrer la réunion' : `Appeler ${esc(nameOf(m.invite.ids[0]))}`}</strong><span>${esc([m.invite.ids.length > 1 && nameList(m.invite.ids), m.invite.topic].filter(Boolean).join(' · '))}</span></button>`;
    return `<div class="msg agent${fresh}" data-key="${m.key}">${label}<div class="txt">${formatText(m.text)}</div>${approval}${change}${invite}${time}${messageTools(m)}</div>`;
  }
  const words = m.text ? `<div class="txt">${formatText(m.text)}</div>` : '';
  if (m.from === BOSS) return `<div class="msg user${fresh}" data-key="${m.key}">${renderQuote(m)}${renderFiles(m.files)}${m.mockup ? renderMockup(id, m) : ''}${words}${time}${messageTools(m)}</div>`;
  const label = m.viaLaila ? 'Vous, par Laïla' : `Message de ${esc(nameOf(m.from))}`;
  return `<div class="msg ${m.viaLaila ? 'user' : 'colleague'}${fresh}" data-key="${m.key}"><span class="who">${label}</span>${renderFiles(m.files)}${words}${time}${messageTools(m)}</div>`;
}

const visible = {}; // messages affichés par conversation, quand on remonte plus loin que la première page

// Ne redessine que ce qui a changé : une maquette ouverte ou un texte sélectionné reste en place.
let painted = { id: '', parts: [] }; // ce qui est à l'écran, un élément par morceau
function paintChat(box, id, parts) {
  const old = painted.id === id && box.children.length === painted.parts.length ? painted.parts : [];
  if (!old.length) box.replaceChildren();
  const same = (a, b) => a === b || a?.replace(' fresh', '') === b?.replace(' fresh', '');
  let start = 0, end = 0;
  while (start < Math.min(old.length, parts.length) && same(old[start], parts[start])) start++;
  while (end < Math.min(old.length, parts.length) - start && same(old.at(-1 - end), parts.at(-1 - end))) end++;
  const nodes = [...box.children], mould = document.createElement('template');
  mould.innerHTML = parts.slice(start, parts.length - end).join('');
  nodes.slice(start, old.length - end).forEach(node => node.remove());
  box.insertBefore(mould.content, nodes[old.length - end] || null);
  painted = { id, parts };
}

// Redessine la conversation, uniquement si c'est bien celle qui est à l'écran.
function refreshChat(id) {
  if (currentAgent?.id !== id) return;
  const box = document.getElementById('chatMessages');
  const atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 120;
  const typing = working[id] > (drawing[id] || 0) ? `<div class="msg agent typing" aria-label="${esc(nameOf(id))} écrit"><i></i><i></i><i></i></div>` : '';
  const list = chats[id] || [], hidden = Math.max(0, list.length - (visible[id] || PAGE));
  const top = hidden ? `<button type="button" class="msg system link" data-older>⬆️ Voir les messages précédents (${hidden})</button>`
    : `<div class="msg agent"><div class="txt">${esc(greeting(agentOf(id)))}</div></div>`;
  let day = '';
  paintChat(box, id, [top, ...list.slice(hidden).flatMap(m => {
    const html = renderMessage(id, m), title = html && dayOf(m) !== day ? `<div class="day">${day = dayOf(m)}</div>` : '';
    return [title, html];
  }), typing].filter(Boolean));
  showMockups(box);
  showFiles(box);
  if (atBottom) box.scrollTop = box.scrollHeight;
}

function keepDraft() {
  if (currentAgent) drafts[currentAgent.id] = chatInput.value;
}

function selectAgent(id) {
  const agent = agentOf(id);
  if (!agent) return;
  keepDraft();
  currentAgent = agent;
  document.querySelectorAll('.agent-item').forEach(el => el.classList.toggle('active', el.dataset.id === id));
  document.getElementById('welcomeScreen').hidden = true;
  document.getElementById('chatArea').hidden = false;
  if (isNarrow() && !document.body.classList.contains('in-chat')) { // sur téléphone, la conversation prend tout l'écran
    document.body.classList.add('in-chat');
    openLayer(closeChat);
  }
  if (!document.getElementById('profilePanel').hidden) renderProfile(agent);
  renderHeader(agent);
  refreshChat(id);
  const box = document.getElementById('chatMessages');
  box.scrollTop = box.scrollHeight;
  chatInput.value = drafts[id] || '';
  paintQuote();
  paintTray(id);
  markRead(id);
  document.querySelectorAll(`.toast[data-id="${id}"]`).forEach(t => t.remove());
}

// Retour à la liste, sur téléphone.
function closeChat() {
  keepDraft();
  stopDictation();
  currentAgent = null;
  document.body.classList.remove('in-chat');
  document.querySelectorAll('.agent-item.active').forEach(el => el.classList.remove('active'));
}
narrow.addEventListener('change', e => { if (!e.matches && !currentAgent) selectAgent('laila'); });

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
  chatInput.value = `Nouvelle tâche : ${chatInput.value}`;
  resizeInput();
  chatInput.focus();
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
  chatInput.style.height = Math.min(chatInput.scrollHeight, 140) + 'px';
  document.querySelector('.composer').classList.toggle('has-text', canSendNow());
}

// Un texte, des fichiers, ou un message transféré, qui se suffit à lui-même.
const canSendNow = () => Boolean(chatInput.value.trim() || trayOf(currentAgent?.id).length || quotes[currentAgent?.id]?.moved);

function sendMessage() {
  if (!currentAgent || !canSendNow()) return;
  stopDictation();
  const text = chatInput.value.trim(), files = takeTray(currentAgent.id, sendMessage), quote = quotes[currentAgent.id];
  if (!files || !(text || files.length || quote?.moved)) return; // un fichier est encore en train d'être lu : on enverra juste après
  chatInput.value = '';
  delete quotes[currentAgent.id];
  paintQuote();
  const box = document.getElementById('chatMessages');
  box.scrollTop = box.scrollHeight;
  bossSays(currentAgent.id, text, { ...(files.length && { files }), quote });
}

chatInput.addEventListener('keydown', e => {
  // Au téléphone, la touche Entrée va à la ligne, comme dans les messageries.
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !PHONE) { e.preventDefault(); sendMessage(); }
});
chatInput.addEventListener('input', resizeInput);
document.getElementById('sendBtn').addEventListener('click', sendMessage);
document.getElementById('sendBtn').addEventListener('pointerdown', e => e.preventDefault()); // le clavier du téléphone reste ouvert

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
  r.continuous = !PHONE; // en continu, les téléphones répètent les mots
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

// Sur iPhone, le clavier recouvre la page au lieu de la réduire : on suit la hauteur vraiment visible.
window.visualViewport?.addEventListener('resize', () => document.documentElement.style.setProperty('--h', `${visualViewport.height}px`));

document.addEventListener('visibilitychange', () => { if (!document.hidden && currentAgent) markRead(currentAgent.id); });

document.getElementById('version').textContent = VERSION;
async function start() {
  await Promise.all([openSync(), openFiles(), loadMemory()]);
  closeUnfinished();
  renderSidebar();
  if (!isNarrow()) selectAgent('laila'); // sur téléphone, on ouvre sur la liste
  document.body.classList.add('ready');
  startCode();
  startSync();
}
window.addEventListener('DOMContentLoaded', start); // les autres fichiers sont chargés juste après celui-ci
