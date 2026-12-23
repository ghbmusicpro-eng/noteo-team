// ============================================================
// LES VOIX : faire parler les agents, écouter le patron.
// Par défaut tout passe par le navigateur : gratuit, sans compte et sans clé (les plus naturelles sont dans Edge).
// Si une clé Google est installée sur Vercel, les voix « Chirp 3 HD » s'ajoutent et marchent partout (api/voice.js).
// ============================================================

// Voix par défaut de chacun : [prénom de la voix Microsoft, vitesse, hauteur]
const DEFAULT_VOICES = {
  laila: ['Vivienne', 1.05, 1], emily: ['Denise', 0.95, 1], megan: ['Ariane', 1.05, 1], lauren: ['Charline', 1, 1],
  sophie: ['Sylvie', 1, 1], jessica: ['Denise', 1.06, 0.93], nina: ['Vivienne', 0.97, 0.92], chloe: ['Ariane', 0.96, 1.07],
  zoe: ['Charline', 1.1, 1.08], carmen: ['Sylvie', 1.05, 0.93],
  daniel: ['Remy', 0.98, 1], adam: ['Henri', 1.02, 1], victor: ['Gerard', 0.92, 0.95], tyler: ['Antoine', 1.05, 1],
  arjun: ['Fabrice', 1.04, 1], kevin: ['Thierry', 1, 1], mark: ['Jean', 0.97, 1], sam: ['Henri', 0.95, 0.9],
  tom: ['Remy', 1.05, 1.07], ethan: ['Fabrice', 0.97, 0.92], jake: ['Antoine', 1.1, 0.93]
};
const MEN = ['daniel', 'adam', 'victor', 'tyler', 'arjun', 'kevin', 'mark', 'sam', 'tom', 'ethan', 'jake'];
const WOMEN = Object.keys(DEFAULT_VOICES).filter(id => !MEN.includes(id));

// Ce que chacun fait, en quelques mots : sert au message d'accueil et à l'essai de voix.
const JOBS = {
  adam: 'des priorités', arjun: "de l'application Windows", megan: 'des écrans', kevin: 'de la mise en ligne',
  tyler: "de l'audio et du clavier MIDI", daniel: 'du son', jessica: 'des mains en 3D', tom: 'des animations',
  nina: 'de la lecture des partitions en PDF', mark: 'des doigtés', emily: 'de la méthode de piano',
  victor: 'de la théorie musicale', chloe: "de l'affichage des partitions", sophie: "du parcours d'apprentissage",
  zoe: 'des jeux', ethan: 'des vidéos', carmen: 'des traductions', lauren: 'du design', jake: 'des tests', sam: 'de la sécurité'
};
const greeting = a => a.secretary
  ? `Bonjour patron, c'est ${a.name}. Dites-moi ce dont vous avez besoin, je préviens la bonne personne.`
  : `Bonjour patron, c'est ${a.name}. Je m'occupe ${JOBS[a.id]} sur Noteo. Si vous avez besoin de moi, n'hésitez pas.`;

const synth = window.speechSynthesis;
const IS_EDGE = /\bEdg\//.test(navigator.userAgent);
const noAccents = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// === CHOIX DES VOIX ===
const GOOGLE = {
  women: ['Aoede', 'Kore', 'Leda', 'Zephyr', 'Despina', 'Callirrhoe', 'Autonoe', 'Sulafat', 'Laomedeia', 'Vindemiatrix', 'Achernar', 'Erinome', 'Gacrux', 'Pulcherrima'],
  men: ['Charon', 'Orus', 'Iapetus', 'Puck', 'Enceladus', 'Umbriel', 'Algieba', 'Schedar', 'Fenrir', 'Achird', 'Sadaltager', 'Algenib', 'Alnilam', 'Rasalgethi', 'Sadachbia', 'Zubenelgenubi']
};
const googleVoices = Object.entries(GOOGLE).flatMap(([group, names]) => names.map(n => ({ name: `fr-FR-Chirp3-HD-${n}`, lang: 'fr-FR', google: n, man: group === 'men' })));
let googleReady = false; // vrai quand le serveur a une clé Google

const isNatural = v => Boolean(v.google) || /natural/i.test(v.name);
const isMan = v => (v.google ? v.man : /remy|henri|gerard|fabrice|antoine|\bjean\b|thierry|\bpaul\b|claude|thomas|nicolas|jacques|francais [35] /.test(noAccents(v.name) + ' '));
const quality = v => (v.google ? 3 : isNatural(v) ? 2 : /google/i.test(v.name) ? 1 : 0);
const frenchVoices = () => [...(googleReady ? googleVoices : []), ...(synth ? synth.getVoices() : [])]
  .filter(v => /^fr/i.test(v.lang || ''))
  .sort((a, b) => quality(b) - quality(a) || !/fr$/i.test(a.lang) - !/fr$/i.test(b.lang)); // les plus naturelles, puis celles de France
const hasNaturalVoices = () => frenchVoices().some(isNatural);

const VOICE_STORE = 'noteo-team-voix';
let chosen = {}; // choix du patron : { idAgent: { name, rate, pitch } }
try { chosen = JSON.parse(localStorage.getItem(VOICE_STORE)) || {}; } catch { /* pas de mémoire : voix par défaut */ }
function chooseVoice(id, change) {
  chosen[id] = { ...chosen[id], ...change };
  try { localStorage.setItem(VOICE_STORE, JSON.stringify(chosen)); } catch { /* le choix vaut jusqu'à la fermeture */ }
}

function voiceFor(id) {
  const [first, rate, pitch] = DEFAULT_VOICES[id] || ['Vivienne', 1, 1];
  const mine = chosen[id] || {}, list = frenchVoices();
  const people = MEN.includes(id) ? MEN : WOMEN, cloud = GOOGLE[people === MEN ? 'men' : 'women'][people.indexOf(id)];
  let voice = list.find(v => v.name === mine.name)
    || list.find(v => v.google && v.google === cloud)
    || list.find(v => !v.google && isNatural(v) && noAccents(v.name).includes(first.toLowerCase()));
  let tone = pitch;
  if (!voice && list.length) {
    // Autre navigateur : on répartit les voix disponibles, et on joue sur la hauteur quand il en manque.
    const man = MEN.includes(id), rank = (man ? MEN : WOMEN).indexOf(id);
    const same = list.filter(v => isMan(v) === man), best = same.filter(v => quality(v) === quality(same[0]));
    voice = best[rank % best.length] || list[0];
    tone = isMan(voice) === man ? pitch * (1 + ((rank % 5) - 2) * 0.05) : man ? 0.7 : 1.3;
  }
  return { voice, rate: mine.rate || rate, pitch: mine.pitch || tone };
}

const COUNTRY = { 'fr-fr': 'France', 'fr-ca': 'Québec', 'fr-be': 'Belgique', 'fr-ch': 'Suisse' };
const PRETTY = { Remy: 'Rémy', Gerard: 'Gérard', Eloise: 'Éloïse (enfant)' };
function voiceLabel(v) {
  if (v.google) return `${v.google}, Google`;
  const name = v.name.replace(/^Microsoft\s+/, '').replace(/Multilingual/, '').replace(/\s+(Online|\(Natural\)|-\s).*$/, '').trim();
  return `${PRETTY[name] || name}, ${COUNTRY[v.lang.toLowerCase().replace('_', '-')] || v.lang}${quality(v) ? '' : ' (robotique)'}`;
}

// === PARLER ===
// Ce qui s'écrit ne se dit pas toujours : on retire le code, les symboles et les emojis.
function forSpeech(text) {
  return String(text)
    .replace(/```[\s\S]*?(```|$)/g, '\nLe code est écrit dans la conversation.\n')
    .replace(/https?:\/\/\S+/g, 'le lien')
    .replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, '')
    .replace(/^[ \t]*[-•]\s+/gm, '').replace(/[*`#_~|<>]/g, ' ')
    .replace(/([^.!?:…\s])\s*\n+/g, '$1. ').replace(/\s+/g, ' ').trim();
}

// Certaines voix se coupent au bout de 15 secondes : on parle par morceaux, en coupant entre deux phrases.
function speechParts(text, max) {
  const parts = [];
  for (const sentence of text.split(/(?<=[.!?…])\s+/)) {
    for (const piece of sentence.length > max ? sentence.match(new RegExp(`.{1,${max}}(?:\\s|$)|.{1,${max}}`, 'g')) : [sentence]) {
      const last = parts.length - 1;
      if (last >= 0 && parts[last].length + piece.length < max) parts[last] += ' ' + piece.trim();
      else if (piece.trim()) parts.push(piece.trim());
    }
  }
  return parts;
}

let speechRun = 0, endUtterance = null, utterance = null;

// Dit le texte avec la voix de l'agent. Renvoie true si tout a été dit, false si on l'a coupé.
async function sayAloud(id, text) {
  stopSpeaking();
  const run = speechRun, words = forSpeech(text);
  let setting = voiceFor(id);
  if (setting.voice?.google) {
    try { return await sayWithGoogle(words, setting, run); }
    catch (e) {
      if (run !== speechRun) return false;
      console.warn('Voix Google indisponible, on continue avec celle du navigateur :', e.message);
      googleReady = false;
      redrawVoices();
      setting = voiceFor(id);
    }
  }
  if (!synth) return true;
  for (const part of speechParts(words, setting.voice && isNatural(setting.voice) ? 450 : 170)) {
    await utter(part, setting);
    if (run !== speechRun) return false;
  }
  return true;
}

async function sayWithGoogle(words, { voice, rate }, run) {
  const parts = speechParts(words, 450);
  const load = part => {
    const sound = fetch('/api/voice', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: part, voice: voice.name, rate }) })
      .then(async r => { if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `erreur ${r.status}`); return URL.createObjectURL(await r.blob()); });
    sound.catch(() => {}); // l'erreur est traitée au moment de jouer ce morceau
    return sound;
  };
  let next = parts.length ? load(parts[0]) : null;
  for (let i = 0; i < parts.length; i++) {
    const url = await next;
    if (run !== speechRun) return false;
    next = parts[i + 1] ? load(parts[i + 1]) : null; // on prépare la suite pendant la lecture : pas de blanc
    await playSound(url);
    if (run !== speechRun) return false;
  }
  return true;
}

function playSound(url) {
  return new Promise((resolve, reject) => {
    const audio = new Audio(url);
    const end = () => { endUtterance = null; audio.pause(); URL.revokeObjectURL(url); resolve(); };
    endUtterance = end;
    audio.onended = end;
    audio.onerror = () => { endUtterance = null; reject(new Error('son illisible')); };
    audio.play().catch(e => { if (endUtterance === end) { endUtterance = null; reject(e); } });
  });
}

function utter(text, { voice, rate, pitch }) {
  return new Promise(resolve => {
    const u = new SpeechSynthesisUtterance(text);
    if (voice) u.voice = voice;
    u.lang = voice?.lang || 'fr-FR';
    u.rate = rate;
    u.pitch = pitch;
    const end = () => { clearTimeout(timer); endUtterance = utterance = null; resolve(); };
    const timer = setTimeout(end, 4000 + text.length * 130); // si le navigateur oublie d'annoncer la fin
    u.onend = u.onerror = () => { if (utterance === u) end(); };
    utterance = u; // gardé en mémoire : sinon l'annonce de fin peut se perdre
    endUtterance = end;
    synth.speak(u);
  });
}

function stopSpeaking() {
  speechRun++;
  const end = endUtterance;
  if (synth) synth.cancel();
  if (end) end();
}

// === ÉCOUTER ===
const Listener = window.SpeechRecognition || window.webkitSpeechRecognition;
const PAUSE = 1500; // silence qui veut dire « j'ai fini de parler »
let ear = null;

function stopListening() {
  if (!ear) return;
  const { r, timer } = ear;
  clearTimeout(timer);
  ear = null;
  r.onresult = r.onend = r.onerror = null;
  try { r.abort(); } catch { /* déjà arrêté */ }
}

// Écoute une prise de parole : onPartial au fil des mots, onText à la fin, onFail(raison) si c'est impossible.
function startListening({ onPartial, onText, onFail }, quickEnds = 0) {
  stopListening();
  if (!Listener) return onFail('absent');
  const r = new Listener(), me = ear = { r, timer: 0 }, started = Date.now();
  let text = '', problem = '';
  r.lang = 'fr-FR';
  r.continuous = true;
  r.interimResults = true;
  const done = () => { stopListening(); onText(text.trim()); };
  r.onresult = event => {
    text = Array.from(event.results, x => x[0].transcript).join('');
    onPartial(text);
    clearTimeout(me.timer);
    if (text.trim()) me.timer = setTimeout(done, PAUSE);
  };
  r.onerror = event => { problem = event.error; };
  r.onend = () => {
    if (ear !== me) return;
    if (text.trim()) return done();
    stopListening();
    if (/not-allowed|service-not-allowed/.test(problem)) return onFail('refus');
    if (problem === 'audio-capture') return onFail('micro');
    // Le navigateur s'arrête tout seul après un silence : on relance, sauf s'il échoue aussitôt plusieurs fois.
    const quick = Date.now() - started < 1000 ? quickEnds + 1 : 0;
    if (quick >= 3 || problem === 'language-not-supported') return onFail('panne');
    ear = { r, timer: setTimeout(() => startListening({ onPartial, onText, onFail }, quick), 250) };
  };
  try { r.start(); } catch { stopListening(); onFail('panne'); }
}

// === RÉGLAGE DES VOIX : une ligne par agent (profil, fenêtre « Voix », page d'essai) ===
const attr = s => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
function voiceControls(id) {
  const { voice, rate, pitch } = voiceFor(id), list = frenchVoices();
  const group = (title, men) => {
    const voices = list.filter(v => isMan(v) === men);
    return voices.length ? `<optgroup label="${title}">${voices.map(v => `<option value="${attr(v.name)}"${v === voice ? ' selected' : ''}>${voiceLabel(v)}</option>`).join('')}</optgroup>` : '';
  };
  const name = AGENTS.find(a => a.id === id).name;
  return `<div class="voice" data-voice="${id}">
    <div class="voice-top">
      <select aria-label="Voix de ${name}"${list.length ? '' : ' disabled'}>${list.length ? group('Femmes', false) + group('Hommes', true) : '<option>Aucune voix française ici</option>'}</select>
      <button type="button" class="voice-play">▶ Écouter</button>
    </div>
    <div class="voice-sliders">
      <label>Vitesse <input type="range" data-set="rate" min="0.75" max="1.35" step="0.01" value="${rate}"></label>
      <label>Hauteur <input type="range" data-set="pitch" min="0.6" max="1.4" step="0.01" value="${pitch}"></label>
    </div>
  </div>`;
}

async function tryVoice(id) {
  const buttons = () => document.querySelectorAll(`[data-voice="${id}"] .voice-play`);
  const run = sayAloud(id, greeting(AGENTS.find(a => a.id === id)));
  const mine = speechRun;
  document.querySelectorAll('.voice-play').forEach(b => { b.textContent = '▶ Écouter'; });
  buttons().forEach(b => { b.textContent = '■ Arrêter'; });
  await run;
  if (mine === speechRun) buttons().forEach(b => { b.textContent = '▶ Écouter'; });
}

document.addEventListener('click', e => {
  const button = e.target.closest('.voice-play');
  if (!button) return;
  if (button.textContent.includes('Arrêter')) { stopSpeaking(); button.textContent = '▶ Écouter'; }
  else tryVoice(button.closest('[data-voice]').dataset.voice);
});
document.addEventListener('change', e => {
  const box = e.target.closest('[data-voice]');
  if (!box) return;
  const id = box.dataset.voice;
  chooseVoice(id, e.target.matches('select') ? { name: e.target.value } : { [e.target.dataset.set]: Number(e.target.value) });
  tryVoice(id);
});

// Les voix arrivent parfois après le chargement de la page : on redessine les réglages à ce moment-là.
function redrawVoices() {
  document.querySelectorAll('[data-voice]').forEach(box => { if (!box.contains(document.activeElement)) box.outerHTML = voiceControls(box.dataset.voice); });
  document.querySelectorAll('[data-edge-hint]').forEach(h => { h.hidden = hasNaturalVoices(); });
}
if (synth) synth.addEventListener?.('voiceschanged', redrawVoices);
if (location.protocol.startsWith('http')) {
  fetch('/api/voice').then(r => r.json()).then(d => { googleReady = d.ready === true; if (googleReady) redrawVoices(); }).catch(() => { /* pas de serveur : voix du navigateur */ });
}
