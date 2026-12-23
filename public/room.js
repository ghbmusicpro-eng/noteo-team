// ============================================================
// APPELS ET RÉUNIONS
// Appel : une personne. Ses réponses passent par sa conversation habituelle, donc elle s'en souvient.
// Réunion : plusieurs personnes. Un seul appel au modèle fait parler tout le monde, c'est plus rapide et moins cher.
// ============================================================

let room = null; // l'appel ou la réunion en cours
const byId = id => document.getElementById(id);
const nameList = ids => new Intl.ListFormat('fr').format(ids.map(nameOf));
const clock = ms => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;

const MIC_TROUBLE = {
  refus: "Le micro est bloqué. Autorisez-le avec l'icône à gauche de l'adresse du site, ou écrivez votre message.",
  micro: 'Aucun micro trouvé. Branchez-en un, ou écrivez votre message.',
  absent: 'Ce navigateur ne sait pas écouter. Ouvrez le site dans Chrome ou Edge, ou écrivez votre message.',
  panne: "Ce navigateur n'arrive pas à vous écouter. Essayez dans Chrome, ou cliquez dans la case et appuyez sur Windows + H pour dicter."
};

// === DÉMARRER ===
function startRoom(ids, topic = '') {
  if (room || !ids.length) return;
  stopDictation();
  const meeting = ids.length > 1;
  room = { ids, topic, meeting, log: [], turn: 0, state: '', speaker: '', note: '', mic: true, sound: true, voice: Promise.resolve(), started: Date.now() };
  if (!meeting) selectAgent(ids[0]);
  byId('roomTitle').textContent = meeting ? topic || 'Réunion' : `Appel avec ${nameOf(ids[0])}`;
  byId('roomTime').textContent = '0:00';
  byId('roomPeople').innerHTML = ids.map(id => `<div class="seat" data-seat="${id}">${getAvatar(agentOf(id), 'md')}<span>${esc(nameOf(id))}</span></div>`).join('');
  byId('roomLog').innerHTML = '';
  byId('roomInput').value = '';
  byId('roomEnd').textContent = meeting ? 'Terminer la réunion' : 'Raccrocher';
  byId('room').classList.toggle('call', !meeting);
  byId('room').showModal();
  room.timer = setInterval(() => { if (room) byId('roomTime').textContent = clock(Date.now() - room.started); }, 1000);
  if (meeting && topic) cueTeam('La réunion commence. Ouvrez la discussion sur le sujet.');
  else yourTurn();
}

// === À QUI DE PARLER ===
function setRoomState(state) {
  const log = byId('roomLog'), atBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 80;
  room.state = state;
  paintRoom();
  if (atBottom) log.scrollTop = log.scrollHeight; // les boutons qui apparaissent ne cachent pas la dernière phrase
}

function paintRoom() {
  const r = room, busy = r.state === 'thinking' || r.state === 'speaking';
  byId('room').dataset.state = r.state;
  document.querySelectorAll('.seat').forEach(s => s.classList.toggle('talking', r.state === 'speaking' && s.dataset.seat === r.speaker));
  byId('roomState').textContent = {
    listening: 'À vous, je vous écoute…',
    waiting: 'À vous. Le micro est coupé, écrivez votre message.',
    thinking: r.meeting ? "L'équipe réfléchit…" : `${nameOf(r.ids[0])} réfléchit…`,
    speaking: `${nameOf(r.speaker)} parle`
  }[r.state] || '';
  byId('roomNote').textContent = r.note;
  byId('roomNote').hidden = !r.note;
  byId('roomCut').hidden = r.state !== 'speaking';
  byId('roomGo').hidden = !r.meeting;
  byId('roomGo').disabled = busy;
  byId('roomSend').disabled = r.state === 'thinking';
  for (const [id, on, label] of [['roomMic', r.mic, r.mic ? '🎤 Micro allumé' : '🎤 Micro coupé'], ['roomSound', r.sound, r.sound ? '🔊 Voix allumées' : '🔇 Voix coupées']]) {
    byId(id).textContent = label;
    byId(id).setAttribute('aria-pressed', on);
  }
}

function yourTurn(note = '') {
  const r = room;
  r.note = note;
  r.speaker = '';
  byId('roomHeard').textContent = '';
  setRoomState(r.mic ? 'listening' : 'waiting');
  if (!r.mic) return;
  startListening({
    onPartial: text => { byId('roomHeard').textContent = text; },
    onText: roomSay,
    onFail: why => { r.mic = false; yourTurn(MIC_TROUBLE[why]); }
  });
}

function addLine(who, text) {
  room.log.push({ who, text });
  const box = byId('roomLog');
  box.insertAdjacentHTML('beforeend', `<div class="line${who === BOSS ? ' me' : ''}"><strong>${who === BOSS ? 'Vous' : esc(nameOf(who))}</strong><div class="txt">${formatText(text)}</div></div>`);
  box.scrollTop = box.scrollHeight;
}

// === LE PATRON PARLE ===
async function roomSay(text) {
  const r = room;
  text = text.trim();
  if (!r || !text || r.state === 'thinking') return;
  stopListening();
  stopSpeaking();
  const turn = ++r.turn;
  addLine(BOSS, text);
  r.note = '';
  byId('roomHeard').textContent = '';
  setRoomState('thinking');
  if (r.meeting) return meetingRound(r, turn);
  const answer = await bossSays(r.ids[0], text, { oral: true }); // ce que l'agent dit arrive par roomHears()
  await r.voice;
  if (room === r && r.turn === turn) yourTurn(answer === null ? `${nameOf(r.ids[0])} n'a pas pu répondre. Vous pouvez répéter.` : '');
}

// Appelé par logic.js chaque fois qu'un agent s'adresse au patron.
function roomHears(id, m) {
  const r = room;
  if (!r || r.meeting || r.ids[0] !== id) return;
  const text = [m.text, m.approval && `${m.approval.replace(/[.\s]+$/, '')}. Êtes-vous d'accord ?`].filter(Boolean).join(' ');
  const late = r.state === 'listening' || r.state === 'waiting'; // réponse arrivée alors que c'était au patron
  addLine(id, text);
  r.voice = r.voice.then(() => talk(r, id, text)).then(() => { if (late && room === r) yourTurn(r.note); });
}

// Fait entendre une prise de parole, puis revient à l'état d'avant.
async function talk(r, who, text) {
  if (room !== r) return;
  const before = r.state;
  stopListening();
  r.speaker = who;
  setRoomState('speaking');
  if (r.sound) await sayAloud(who, text);
  else await new Promise(done => setTimeout(done, 300));
  if (room === r && r.state === 'speaking') setRoomState(before === 'speaking' ? 'thinking' : before);
}

// === RÉUNION ===
const asScript = ({ who, text }) => who === 'system' ? { role: 'user', content: `[Système] ${text}` }
  : who === BOSS ? { role: 'user', content: `[Message du patron]\n${text}` }
  : { role: 'assistant', content: `<parle qui="${who}">${text}</parle>` };

function parseScript(raw, ids) {
  const lines = [];
  for (const [, attrs, text] of raw.matchAll(/<parle\b([^>]*)>([\s\S]*?)(?=<\/parle>|<parle\b|$)/gi)) {
    const name = plain(readAttr(attrs, 'qui'));
    const who = ids.find(id => id === name || plain(nameOf(id)) === name);
    if (who && text.trim()) lines.push({ who, text: text.trim() });
  }
  // Réponse sans aucune balise : on l'attribue au premier participant plutôt que de la perdre.
  if (!lines.length && !/<parle/i.test(raw) && raw.trim()) lines.push({ who: ids[0], text: raw.trim() });
  return lines;
}

async function meetingRound(r, turn) {
  const mine = () => room === r && r.turn === turn;
  try {
    const raw = await askModel({ model: SONNET, system: meetingPrompt(r.ids, r.topic), messages: r.log.slice(-60).map(asScript), think: false });
    const lines = parseScript(raw, r.ids);
    if (!lines.length) throw new Error(ERROR_TEXT.vide);
    for (const { who, text } of lines) {
      if (!mine()) return; // le patron a coupé la parole : le reste n'est ni dit ni gardé
      addLine(who, text);
      await talk(r, who, text);
    }
    if (mine()) yourTurn();
  } catch (e) {
    if (mine()) yourTurn(`Panne : ${e.message}. Vous pouvez répéter.`);
  }
}

// Fait avancer la réunion sans que le patron parle.
function cueTeam(text) {
  const r = room;
  stopListening();
  stopSpeaking();
  r.log.push({ who: 'system', text });
  r.note = '';
  setRoomState('thinking');
  meetingRound(r, ++r.turn);
}

function interrupt() {
  const r = room;
  if (!r) return;
  if (r.meeting) { r.turn++; stopSpeaking(); yourTurn(); }
  else stopSpeaking(); // roomSay() rend ensuite la parole au patron
}

// === TERMINER ===
function endRoom() {
  const r = room;
  if (!r) return;
  room = null;
  r.turn++;
  clearInterval(r.timer);
  stopListening();
  stopSpeaking();
  byId('room').close();
  const length = clock(Date.now() - r.started);
  if (!r.meeting) { if (r.log.length) addMessage(r.ids[0], { info: `📞 Appel terminé, ${length}` }); }
  else if (r.log.some(l => l.who !== 'system')) writeMinutes(r, length);
}

// Laïla écrit le compte rendu, et chaque participant le garde en mémoire.
async function writeMinutes(r, length) {
  selectAgent('laila');
  setWorking('laila', 1);
  try {
    const script = r.log.filter(l => l.who !== 'system').map(l => `${l.who === BOSS ? 'Patron' : nameOf(l.who)} : ${l.text}`).join('\n');
    const minutes = await askModel({ model: SONNET, system: MINUTES, messages: [{ role: 'user', content: `Participants : ${nameList(r.ids)}\nSujet : ${r.topic || 'libre'}\n\n${script}` }], think: false });
    const text = `Compte rendu de la réunion avec ${nameList(r.ids)} (${length})${r.topic ? ` : ${r.topic}` : ''}\n\n${minutes}`;
    addMessage('laila', { from: 'laila', to: BOSS, text });
    notifyBoss('laila', minutes, 'Compte rendu de la réunion');
    for (const id of r.ids) {
      if (id === 'laila') continue;
      addMessage(id, { info: `👥 Réunion avec ${nameList(r.ids.filter(x => x !== id))}`, api: `[Système] Tu as participé à une réunion avec le patron et ${nameList(r.ids.filter(x => x !== id))}. Compte rendu :\n${minutes}` });
    }
  } catch (e) {
    const m = addMessage('laila', { error: `Le compte rendu n'a pas pu être écrit : ${e.message}.` });
    retries.set(m.key, () => { chats.laila = chats.laila.filter(x => x !== m); retries.delete(m.key); return writeMinutes(r, length); });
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
  byId('setupDepts').innerHTML = [...DEPTS.map((d, i) => [i, `${d.icon} ${d.name}`]), ['all', "Toute l'équipe"]]
    .map(([key, label]) => `<button type="button" data-dept="${key}">${esc(label)}</button>`).join('');
  byId('setupPeople').innerHTML = AGENTS.map(a => `<button type="button" data-pick="${a.id}">${getAvatar(a, 'sm')}<span>${esc(a.name)}</span></button>`).join('');
  paintSetup();
  byId('setup').showModal();
}

function paintSetup() {
  document.querySelectorAll('[data-pick]').forEach(b => b.setAttribute('aria-pressed', picked.has(b.dataset.pick)));
  document.querySelectorAll('[data-dept]').forEach(b => b.setAttribute('aria-pressed', deptMembers(b.dataset.dept).every(id => picked.has(id))));
  const go = byId('setupGo');
  go.disabled = !picked.size;
  go.textContent = !picked.size ? 'Choisissez au moins une personne' : picked.size === 1 ? `📞 Appeler ${nameOf([...picked][0])}` : `👥 Démarrer la réunion (${picked.size})`;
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
  startRoom(AGENTS.map(a => a.id).filter(id => picked.has(id)), byId('setupTopic').value.trim());
});
byId('setupClose').addEventListener('click', () => byId('setup').close());
byId('meetBtn').addEventListener('click', openSetup);

// === BOUTONS DE L'APPEL ===
byId('roomForm').addEventListener('submit', e => {
  e.preventDefault();
  if (room.state === 'thinking') return;
  const text = byId('roomInput').value;
  byId('roomInput').value = '';
  roomSay(text);
});
byId('roomCut').addEventListener('click', interrupt);
byId('roomGo').addEventListener('click', () => cueTeam('Le patron vous écoute. Continuez la discussion entre vous.'));
byId('roomEnd').addEventListener('click', endRoom);
byId('roomMic').addEventListener('click', () => {
  const r = room, idle = r.state === 'listening' || r.state === 'waiting';
  r.mic = !r.mic;
  if (!idle) return paintRoom();
  stopListening();
  yourTurn();
});
byId('roomSound').addEventListener('click', () => {
  room.sound = !room.sound;
  if (!room.sound) stopSpeaking();
  paintRoom();
});
document.addEventListener('keydown', e => { if (room && e.key === 'Escape') e.preventDefault(); }); // Échap ne raccroche pas par accident
byId('room').addEventListener('cancel', e => e.preventDefault());
byId('room').addEventListener('close', endRoom);

// === FENÊTRE « VOIX » ===
byId('voicesBtn').addEventListener('click', () => {
  byId('voiceList').innerHTML = AGENTS.map(a => `<div class="voice-card"><div class="voice-who">${getAvatar(a, 'md')}<div><strong>${esc(a.name)}</strong><span>${esc(a.role)}</span></div></div>${voiceControls(a.id)}</div>`).join('');
  redrawVoices();
  byId('voices').showModal();
});
byId('voicesClose').addEventListener('click', () => byId('voices').close());
byId('voices').addEventListener('close', stopSpeaking);
