// ============================================================
// APPELS ET RÉUNIONS
// Appel : une personne. Ses réponses passent par sa conversation habituelle, donc elle s'en souvient.
// Réunion : plusieurs personnes. Un seul appel au modèle fait parler tout le monde, c'est plus rapide et moins cher.
// L'agent parle dès sa première phrase, et le micro reste ouvert : le patron peut lui couper la parole à tout moment.
// ============================================================

let room = null; // l'appel ou la réunion en cours
const nameList = ids => new Intl.ListFormat('fr').format(ids.map(nameOf));
const clock = ms => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;

// Le patron n'est jamais coupé. Après un court silence, la demande part sans attendre, mais tant que l'agent n'a pas
// vraiment commencé, s'il reprend la parole, elle est annulée et sa phrase continue là où elle en était.
const PAUSE = 500;            // silence avant d'envoyer : le micro n'a pas encore confirmé la phrase
const PAUSE_SURE = 250;       // le micro l'a confirmée
const PAUSE_UNFINISHED = 2200; // elle n'est pas finie : « je voudrais changer le… »
const CALM = 1200;            // silence minimum avant qu'un agent commence à parler
const SAME_BREATH = 2500;     // s'il reprend si vite après le début de la réponse, c'est qu'il n'avait pas fini

const MIC_TROUBLE = {
  refus: "Le micro est bloqué. Autorisez-le avec l'icône à gauche de l'adresse du site, ou écrivez votre message.",
  micro: 'Aucun micro trouvé. Branchez-en un, ou écrivez votre message.',
  absent: 'Ce navigateur ne sait pas écouter. Ouvrez le site dans Chrome ou Edge, ou écrivez votre message.',
  panne: "Ce navigateur n'arrive pas à vous écouter. Essayez dans Chrome, ou cliquez dans la case et appuyez sur Windows + H pour dicter."
};

const MIC = '<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10v1a7 7 0 0 0 14 0v-1M12 18v4"/>';
const SPEAKER = '<path d="M11 5 6 9H2v6h4l5 4z"/>';
const SLASH = '<path d="M3 3l18 18"/>';
const ICONS = {
  mic: svg(MIC), micOff: svg(MIC + SLASH),
  sound: svg(SPEAKER + '<path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14"/>'), soundOff: svg(SPEAKER + '<path d="M16 9l6 6M22 9l-6 6"/>'),
  write: svg('<path d="M21 15a2 2 0 0 1-2 2H8l-5 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>'),
  cut: svg('<rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor"/>'),
  go: svg('<path d="M7 4l13 8-13 8z" fill="currentColor"/>'),
  end: svg('<path d="M10.68 13.31a16 16 0 0 0 3.41 2.6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7 2 2 0 0 1 1.72 2v3a2 2 0 0 1-2.18 2A19.79 19.79 0 0 1 2.12 4.18 2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91" transform="rotate(135 12 12)" fill="currentColor"/>')
};

// === DÉMARRER ===
function startRoom(ids, topic = '') {
  if (room || !ids.length) return;
  stopDictation();
  if (PHONE) unlockVoice();
  fetch('/api/chat').catch(() => {}); // réveille le serveur pendant que le patron commence à parler
  const meeting = ids.length > 1;
  room = {
    ids, topic, meeting, log: [], late: [], started: Date.now(), mic: true, sound: true, note: '',
    state: '', speaker: '',
    turn: null,                // la réponse en cours, voir newTurn()
    voice: Promise.resolve(),  // les prises de parole, l'une après l'autre
    words: '', sent: '',       // ce que le patron est en train de dire, et sa dernière phrase envoyée
    before: '', heardAt: 0,    // le début de sa phrase si l'agent avait commencé trop tôt, et l'heure de son dernier mot
    said: '', saying: '',      // ce que les agents viennent de dire (écho possible), et la phrase en train d'être dite
    cut: ''                    // la phrase que le patron vient de couper
  };
  if (!meeting) selectAgent(ids[0]);
  byId('roomTitle').textContent = meeting ? topic || 'Réunion' : `Appel avec ${nameOf(ids[0])}`;
  byId('roomTime').textContent = '0:00';
  byId('roomPeople').className = `tiles${ids.length > 7 ? ' many' : ids.length > 2 ? ' some' : ''}`;
  byId('roomPeople').innerHTML = ids.map(id => `<div class="tile" data-seat="${id}" title="Cliquez pour lui couper la parole"><div class="face">${getAvatar(agentOf(id), 'md')}<span class="dots"><i></i><i></i><i></i></span></div><span class="name">${esc(nameOf(id))}</span></div>`).join('')
    + `<div class="tile me" data-seat="${BOSS}"><div class="face"><span class="avatar avatar-initials">V</span><span class="muted-mark">${ICONS.micOff}</span></div><span class="name">Vous</span></div>`;
  byId('roomLog').innerHTML = '';
  byId('roomInput').value = '';
  trays.salon = [];
  paintTray('salon');
  showChat(false);
  byId('room').showModal();
  openLayer(stayInRoom);
  room.timer = setInterval(() => { byId('roomTime').textContent = clock(Date.now() - room.started); }, 1000);
  if (meeting && topic) {
    listen();
    cueTeam('La réunion commence. Ouvrez la discussion sur le sujet.');
  } else yourTurn();
}

// Le bouton « retour » du téléphone ne raccroche pas par accident.
const stayInRoom = () => openLayer(stayInRoom);

// === L'ÉCRAN ===
function setRoomState(state) {
  room.state = state;
  paintRoom();
}

function paintRoom() {
  const r = room, thinking = r.state === 'thinking';
  byId('room').dataset.state = r.state;
  for (const tile of document.querySelectorAll('.tile:not(.me)')) {
    tile.classList.toggle('talking', r.state === 'speaking' && tile.dataset.seat === r.speaker);
    tile.classList.toggle('thinking', thinking && !r.meeting);
  }
  const me = document.querySelector('.tile.me');
  me.classList.toggle('off', !r.mic);
  if (r.state !== 'listening') me.classList.remove('talking');
  byId('roomState').textContent = {
    listening: 'À vous, je vous écoute',
    waiting: 'À vous. Votre micro est coupé.',
    thinking: r.meeting ? "L'équipe réfléchit…" : `${nameOf(r.ids[0])} réfléchit…`,
    speaking: `${nameOf(r.speaker)} parle. ${r.mic && !PHONE ? 'Parlez' : 'Touchez sa photo'} pour lui couper la parole.`
  }[r.state] || '';
  byId('roomHeard').textContent = r.state === 'speaking' ? '' : r.words || r.sent;
  byId('roomNote').textContent = r.note;
  byId('roomNote').hidden = !r.note;
  const button = (id, icon, label, look = '', pressed) => {
    const b = byId(id);
    b.className = look;
    b.innerHTML = `<span class="round">${ICONS[icon]}</span>${label}`;
    if (pressed !== undefined) b.setAttribute('aria-pressed', pressed);
  };
  button('roomMic', r.mic ? 'mic' : 'micOff', r.mic ? 'Micro' : 'Micro coupé', r.mic ? '' : 'red', !r.mic);
  button('roomSound', r.sound ? 'sound' : 'soundOff', r.sound ? 'Son' : 'Son coupé', r.sound ? '' : 'red', !r.sound);
  button('roomWrite', 'write', 'Écrire', byId('roomChat').hidden ? '' : 'on', !byId('roomChat').hidden);
  button('roomCut', 'cut', 'Couper');
  button('roomGo', 'go', 'Continuer');
  button('roomEnd', 'end', 'Raccrocher', 'end');
  byId('roomCut').disabled = r.state !== 'speaking';
  byId('roomCut').hidden = r.meeting && r.state !== 'speaking'; // en réunion, « Couper » et « Continuer » partagent la même place
  byId('roomGo').hidden = !r.meeting || r.state === 'speaking';
  byId('roomGo').disabled = thinking;
  byId('roomSend').disabled = thinking;
}

function showChat(open) {
  byId('roomChat').hidden = !open;
  if (open) byId('roomLog').scrollTop = byId('roomLog').scrollHeight;
}

// Lumière verte autour du patron pendant qu'il parle.
let meTimer;
function lightMe() {
  const me = document.querySelector('.tile.me');
  me.classList.add('talking');
  clearTimeout(meTimer);
  meTimer = setTimeout(() => me.classList.remove('talking'), 900);
}

// Une ligne de la discussion écrite. Le texte peut grandir pendant que l'agent parle.
function addLine(who, text, files) {
  const line = { who, text, ...(files?.length && { files }) };
  room.log.push(line);
  if (who === 'system') return line;
  line.el = document.createElement('div');
  line.el.className = `line${who === BOSS ? ' me' : ''}`;
  line.el.innerHTML = `<strong>${who === BOSS ? 'Vous' : esc(nameOf(who))}</strong><div class="txt"></div>${renderFiles(files)}`;
  byId('roomLog').append(line.el);
  showFiles(line.el);
  setLine(line, text);
  return line;
}

function setLine(line, text) {
  const box = byId('roomLog'), atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 120;
  line.text = text;
  if (line.el) line.el.querySelector('.txt').innerHTML = formatText(text);
  if (atBottom) box.scrollTop = box.scrollHeight;
}

function dropLine(line) {
  room.log = room.log.filter(l => l !== line);
  line?.el?.remove();
}

// Une réunion s'enregistre toute seule, au fur et à mesure, dans la conversation de Laïla. Un appel, dans celle de l'agent.
function saveMeeting(r) {
  const log = r.log.filter(l => l.who !== 'system').map(({ who, text, files }) => ({ who, text, ...(files && { files }) }));
  if (!r.meeting || !log.length) return;
  r.record ||= addMessage('laila', { meeting: { ids: r.ids, topic: r.topic, log } });
  r.record.meeting.log = log;
  save('laila', r.record);
}

// === ÉCOUTER LE PATRON ===
function listen() {
  if (!room.mic) return closeEar();
  openEar({
    onWords: heard,
    onFail: why => {
      room.mic = false;
      room.note = MIC_TROUBLE[why];
      showChat(true);
      setRoomState(room.state === 'listening' ? 'waiting' : room.state);
    }
  });
}

// Page blanche : le micro oublie tout ce qu'il a entendu, le patron comme l'écho de l'agent.
function freshEar(speaking) {
  const heardSomething = room.said || ear?.text;
  room.said = room.sent = room.before = '';
  if (PHONE && speaking) closeEar(); // un téléphone ne sait pas écouter pendant qu'il parle
  else if (!ear) listen();
  else if (heardSomething) restartEar();
}

const sameWords = (a, b) => tokens(a).map(t => t.word).join(' ') === tokens(b).map(t => t.word).join(' ');

function heard(text, sure) {
  const r = room, at = r.said ? bossStart(text, r.said) : 0;
  const fresh = at < 0 ? '' : text.slice(at).trim();
  const words = `${r.before} ${fresh}`.trim();
  if (!fresh || sameWords(words, r.sent)) return; // l'écho de l'agent, ou la phrase déjà envoyée
  if (r.turn) takeFloor(fresh);
  r.words = `${r.before} ${fresh}`.trim();
  r.heardAt = Date.now();
  if (r.state !== 'listening') setRoomState('listening');
  lightMe();
  byId('roomHeard').textContent = r.words;
  clearTimeout(r.pause);
  r.pause = setTimeout(sendWords, isUnfinished(r.words) ? PAUSE_UNFINISHED : sure ? PAUSE_SURE : PAUSE);
}

// Il a fini de parler. Si le micro entend encore sa voix, on attend la suite.
function sendWords() {
  const r = room;
  if (talkingNow() && Date.now() - r.heardAt < 1700) r.pause = setTimeout(sendWords, 80);
  else roomSay(r.words);
}

// Le patron prend la parole pendant qu'un agent réfléchit ou parle.
function takeFloor(words) {
  const r = room, turn = r.turn, speaking = r.state === 'speaking';
  const soon = !turn.spokeAt || Date.now() - turn.spokeAt < SAME_BREATH;
  r.turn = null;
  stopSpeaking();
  if (soon && turn.ask?.who === BOSS && turn.saved !== 'envoi' && !STOP_WORDS.test(tokens(words)[0]?.word)) {
    // Il n'avait pas fini sa phrase : on oublie la réponse partie trop tôt.
    turn.stop('repris');
    if (Array.isArray(turn.saved)) turn.saved.forEach(m => forget(r.ids[0], m));
    r.log.slice(r.log.indexOf(turn.ask)).forEach(dropLine);
    if (turn.spokeAt) r.before = turn.ask.text; // le micro était reparti d'une page blanche
    r.cut = turn.cut;
  } else if (speaking || r.meeting) {
    r.cut = speaking ? r.saying : '';
    turn.stop('coupe');
  } // sinon l'agent attend un collègue : il termine en arrière-plan
}

// Couper la parole avec un bouton ou un clic sur la photo.
function interrupt() {
  const r = room;
  if (r?.state !== 'speaking') return;
  r.cut = r.saying;
  r.turn.stop('coupe');
  stopSpeaking();
  yourTurn();
}

// Attend que le patron ait vraiment fini : un agent ne parle jamais par-dessus lui.
async function calm(mine) {
  const r = room, start = Date.now(), need = isUnfinished(r.sent) ? PAUSE_UNFINISHED * 1.5 : CALM;
  while (mine() && (Date.now() - r.heardAt < need || (talkingNow() && Date.now() - start < 800))) await new Promise(done => setTimeout(done, 60));
}

// === UNE RÉPONSE EN COURS ===
// logic.js s'en sert pour faire parler l'agent pendant qu'il écrit : open() commence une prise de parole,
// feed() donne le texte déjà écrit, close() le texte final. Tout s'arrête quand signal est annulé.
function newTurn(ask) {
  const r = room, controller = new AbortController();
  const turn = { ask, cut: r.cut, spokeAt: 0, saved: null, lines: [], signal: controller.signal, stop: why => controller.abort(why) };
  turn.open = who => {
    const line = openLine(r, turn, who);
    turn.lines.push(line);
    return line;
  };
  r.turn = turn;
  r.cut = r.words = r.note = '';
  return turn;
}

function openLine(r, turn, who) {
  const mine = () => room === r && r.turn === turn;
  let text = '', over = false, voice = null, shown = null;
  const line = {
    mine,
    ready: () => Boolean(text.trim()),
    feed(now, end) {
      if (over) return;
      text = now;
      over = Boolean(end);
      if (shown) setLine(shown, text.trim());
      voice?.feed(text, over);
    },
    close: (last = text) => line.feed(last, true)
  };
  r.voice = r.voice.then(async () => {
    if (!mine()) return;
    voice = speakLive(who, {
      silent: () => !r.sound,
      onSay: async words => {
        if (r.state !== 'speaking') {
          await calm(mine);
          if (!mine()) return;
          freshEar(true);
        }
        turn.spokeAt ||= Date.now();
        r.said += ' ' + words;
        r.saying = words;
        r.speaker = who;
        shown ||= addLine(who, text.trim());
        setRoomState('speaking');
      }
    });
    voice.feed(text, over);
    await voice.done;
    saveMeeting(r);
    if (!mine() || turn.lines[turn.lines.indexOf(line) + 1]?.ready()) return; // le suivant enchaîne
    freshEar();
    setRoomState('thinking'); // la suite arrive, ou c'est fini et yourTurn() rend la parole
  });
  return line;
}

// === À VOUS ===
function yourTurn(note = '') {
  const r = room;
  Object.assign(r, { turn: null, note, speaker: '', words: '' });
  freshEar();
  setRoomState(r.mic ? 'listening' : 'waiting');
  sayLate();
}

async function roomSay(text, files = []) {
  const r = room;
  text = text.trim();
  if (!r || !(text || files.length) || r.state === 'thinking') return;
  clearTimeout(r.pause);
  if (r.state === 'speaking') {
    r.cut = r.saying;
    r.turn.stop('coupe');
    stopSpeaking();
  }
  r.sent = text;
  const turn = newTurn(addLine(BOSS, text, files));
  if (files.length) shareDue = true;
  saveMeeting(r);
  setRoomState('thinking');
  if (r.meeting) return meetingRound(turn);
  const answer = await bossSays(r.ids[0], text, { oral: true, live: turn, cut: turn.cut, files });
  turn.lines.forEach(l => l.close()); // en cas de panne, rien ne reste en attente
  await r.voice;
  if (room === r && r.turn === turn) yourTurn(answer === null ? `${nameOf(r.ids[0])} n'a pas pu répondre. Vous pouvez répéter.` : '');
}

// Appelé par logic.js chaque fois qu'un agent s'adresse au patron.
function roomHears(id, m, live) {
  const r = room;
  if (!r || r.meeting || r.ids[0] !== id) return;
  const ask = m.approval ? ` ${m.approval.replace(/[.\s]+$/, '')}. Êtes-vous d'accord ?` : '';
  if (live?.line?.mine()) return live.line.close(live.raw + ask);
  if (live?.cut || (live?.done && !ask)) return;
  r.late.push((live?.done ? '' : m.text) + ask); // un collègue a répondu, ou un travail est terminé
  sayLate();
}

// Ce qui arrive hors de la conversation en cours est dit au prochain silence.
async function sayLate() {
  const r = room;
  if (!r.late.length || r.turn || r.words) return;
  const turn = newTurn(null);
  turn.open(r.ids[0]).close(r.late.shift());
  await r.voice;
  if (room === r && r.turn === turn) yourTurn();
}

// === RÉUNION ===
const asScript = ({ who, text, files }) => who === 'system' ? { role: 'user', content: `[Application] ${text}` }
  : who === BOSS ? { role: 'user', content: `[Message du patron]\n${text || '(sans texte, seulement des fichiers)'}`, files }
  : { role: 'assistant', content: `<parle qui="${who}">${text}</parle>` };

// Lit le script pendant qu'il s'écrit : la dernière prise de parole peut être incomplète (over: false).
function parseScript(raw, ids, end) {
  const lines = [];
  for (const [, attrs, text, close] of raw.matchAll(/<parle\b([^>]*)>([\s\S]*?)(<\/parle>|(?=<parle\b)|$)/gi)) {
    const name = plain(readAttr(attrs, 'qui'));
    const who = ids.find(id => id === name || plain(nameOf(id)) === name);
    if (lines.length) lines.at(-1).over = true;
    if (who && text.trim()) lines.push({ who, text: text.replace(/<\/?\w*$/, ''), over: end || Boolean(close) });
  }
  // Réponse sans aucune balise : on l'attribue au premier participant plutôt que de la perdre.
  if (end && !lines.length && !/<parle/i.test(raw) && raw.trim()) lines.push({ who: ids[0], text: raw, over: true });
  return lines;
}

async function meetingRound(turn) {
  const r = room, lines = turn.lines;
  const sync = (raw, end) => parseScript(raw, r.ids, end).forEach(({ who, text, over }, i) => (lines[i] || turn.open(who)).feed(text, over));
  let note = '';
  try {
    const messages = await withFiles(r.log.slice(-60).map(asScript), { images: 6, chars: 40000 });
    const raw = await askModel({ model: SONNET, system: meetingPrompt(r.ids, r.topic), messages, think: false }, { signal: turn.signal, onText: sync });
    sync(raw, true);
    if (!lines.length) throw new Error(ERROR_TEXT.vide);
  } catch (e) { note = `Panne : ${e.message}. Vous pouvez répéter.`; }
  lines.forEach(l => l.close());
  await r.voice;
  if (room === r && r.turn === turn) yourTurn(note);
}

// Fait avancer la réunion sans que le patron parle.
function cueTeam(text) {
  const turn = newTurn(addLine('system', text));
  setRoomState('thinking');
  meetingRound(turn);
}

// === TERMINER ===
function endRoom() {
  const r = room;
  if (!r) return;
  room = null;
  clearInterval(r.timer);
  clearTimeout(r.pause);
  if (r.meeting) r.turn?.stop('coupe'); // après un appel, l'agent finit sa réponse par écrit
  closeEar();
  stopSpeaking();
  byId('room').close();
  freeLayer();
  saveMeeting(r);
  const length = clock(Date.now() - r.started);
  if (!r.meeting) { if (r.log.length) addMessage(r.ids[0], { info: `📞 Appel terminé, ${length}` }); }
  else if (r.log.some(l => l.who !== 'system')) writeMinutes(r, length);
}

// Laïla écrit le compte rendu, et chaque participant le garde en mémoire.
async function writeMinutes(r, length) {
  selectAgent('laila');
  setWorking('laila', 1);
  try {
    const script = r.log.filter(l => l.who !== 'system').map(l => `${l.who === BOSS ? 'Patron' : nameOf(l.who)} ${l.files ? ` (montre ${l.files.map(f => f.name).join(', ')})` : ''} : ${l.text}`).join('\n');
    const shown = [...new Set(r.log.flatMap(l => l.files || []))].map(f => `${nickOf(f)} (${forAgent(f)})`).join(', ');
    const minutes = await askModel({ model: SONNET, system: MINUTES, messages: [{ role: 'user', content: `Participants : ${nameList(r.ids)}\nSujet : ${r.topic || 'libre'}\n\n${script}` }], think: false });
    const text = `Compte rendu de la réunion avec ${nameList(r.ids)} (${length})${r.topic ? ` : ${r.topic}` : ''}\n\n${minutes}`;
    const approval = /qui fait quoi/i.test(minutes) ? 'Chacun fait sa part maintenant et vous livre son résultat.' : '';
    addMessage('laila', { from: 'laila', to: BOSS, text, ...(approval && { approval, raw: `${text}\n<accord>${approval}</accord>` }) });
    notifyBoss('laila', minutes, 'Compte rendu de la réunion');
    for (const id of r.ids) {
      if (id === 'laila') continue;
      addMessage(id, { info: `👥 Réunion avec ${nameList(r.ids.filter(x => x !== id))}`, api: `[Application] Tu as participé à une réunion avec le patron et ${nameList(r.ids.filter(x => x !== id))}. Compte rendu :\n${minutes}${shown ? `\nFichiers montrés : ${shown}. Pour en ouvrir un : <lire>son nom</lire>` : ''}` });
    }
  } catch (e) {
    const m = addMessage('laila', { error: `Le compte rendu n'a pas pu être écrit : ${e.message}.` });
    retries.set(m.key, () => { forget('laila', m); retries.delete(m.key); return writeMinutes(r, length); });
    refreshChat('laila');
  } finally {
    setWorking('laila', -1);
  }
}

// === CHOISIR LES PARTICIPANTS ===
const picked = new Set();
const deptMembers = key => AGENTS.filter(a => (key === 'all' ? !a.secretary : a.dept === DEPTS[key].name)).map(a => a.id);

function openSetup() {
  picked.clear();
  byId('setupTopic').value = '';
  byId('setupDepts').innerHTML = [...DEPTS.map((d, i) => [i, svg(DEPT_GLYPHS[d.name]) + esc(d.name)]), ['all', svg(DEPT_GLYPHS['']) + "Toute l'équipe"]]
    .map(([key, label]) => `<button type="button" data-dept="${key}">${label}</button>`).join('');
  byId('setupPeople').innerHTML = AGENTS.map(a => `<button type="button" data-pick="${a.id}">${getAvatar(a, 'sm')}<span>${esc(a.name)}</span></button>`).join('');
  paintSetup();
  openBox('setup');
}

function paintSetup() {
  document.querySelectorAll('[data-pick]').forEach(b => b.setAttribute('aria-pressed', picked.has(b.dataset.pick)));
  document.querySelectorAll('[data-dept]').forEach(b => b.setAttribute('aria-pressed', deptMembers(b.dataset.dept).every(id => picked.has(id))));
  const go = byId('setupGo');
  go.disabled = !picked.size;
  go.textContent = !picked.size ? 'Choisissez au moins une personne' : picked.size === 1 ? `Appeler ${nameOf([...picked][0])}` : `Démarrer la réunion (${picked.size})`;
}

byId('setup').addEventListener('click', e => {
  const pick = e.target.closest('[data-pick]'), dept = e.target.closest('[data-dept]');
  if (pick) picked.has(pick.dataset.pick) ? picked.delete(pick.dataset.pick) : picked.add(pick.dataset.pick);
  if (dept) {
    const ids = deptMembers(dept.dataset.dept), all = ids.every(id => picked.has(id));
    ids.forEach(id => (all ? picked.delete(id) : picked.add(id)));
  }
  if (pick || dept) paintSetup();
});
byId('setupForm').addEventListener('submit', e => {
  e.preventDefault();
  if (!picked.size) return;
  byId('setup').close();
  freeLayer();
  startRoom(AGENTS.map(a => a.id).filter(id => picked.has(id)), byId('setupTopic').value.trim());
});
byId('setupClose').addEventListener('click', goBack);
byId('meetBtn').addEventListener('click', openSetup);

// === BOUTONS DE L'APPEL ===
byId('roomForm').addEventListener('submit', e => {
  e.preventDefault();
  sendInRoom();
});
function sendInRoom() {
  if (!room || room.state === 'thinking') return;
  const files = takeTray('salon', sendInRoom), text = byId('roomInput').value;
  if (!files) return;
  byId('roomInput').value = '';
  roomSay(text, files);
}
byId('roomPeople').addEventListener('click', e => { if (e.target.closest('.tile.talking:not(.me)')) interrupt(); });
byId('roomCut').addEventListener('click', interrupt);
byId('roomGo').addEventListener('click', () => cueTeam('Le patron vous écoute. Continuez la discussion entre vous.'));
byId('roomEnd').addEventListener('click', endRoom);
byId('roomMic').addEventListener('click', () => {
  room.mic = !room.mic;
  room.note = '';
  listen();
  setRoomState(room.state === 'listening' || room.state === 'waiting' ? (room.mic ? 'listening' : 'waiting') : room.state);
});
byId('roomSound').addEventListener('click', () => {
  room.sound = !room.sound;
  if (!room.sound) { stopSpeaking(); showChat(true); } // sans le son, on suit par écrit
  paintRoom();
});
byId('roomWrite').addEventListener('click', () => {
  showChat(byId('roomChat').hidden);
  paintRoom();
  if (!byId('roomChat').hidden) byId('roomInput').focus();
});
document.addEventListener('keydown', e => { if (room && e.key === 'Escape') e.preventDefault(); }); // Échap ne raccroche pas par accident
byId('room').addEventListener('cancel', e => e.preventDefault());
byId('room').addEventListener('close', endRoom);

// === FENÊTRE « VOIX » ===
byId('voicesBtn').addEventListener('click', () => {
  byId('voiceList').innerHTML = AGENTS.map(a => `<div class="voice-card"><div class="voice-who">${getAvatar(a, 'md')}<div><strong>${esc(a.name)}</strong><span>${esc(a.role)}</span></div></div>${voiceControls(a.id)}</div>`).join('');
  redrawVoices();
  openBox('voices', stopSpeaking);
});
byId('voicesClose').addEventListener('click', goBack);
for (const id of ['setup', 'voices', 'codeBox']) byId(id).addEventListener('cancel', e => { e.preventDefault(); goBack(); });
byId('chatsBtn').addEventListener('click', () => { deptFilter = ''; searchBar.value = ''; filterRows(); paintKeys(); byId('deptList').scrollTop = 0; });
