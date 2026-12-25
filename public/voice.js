// ============================================================
// LES VOIX : faire parler les agents, écouter le patron.
// Tout passe par le navigateur : gratuit, sans compte et sans clé (les voix les plus naturelles sont dans Edge).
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
// Sur téléphone, écouter et parler en même temps ne marche pas : le micro attend que l'agent ait fini.
const PHONE = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (/Mac/.test(navigator.platform) && navigator.maxTouchPoints > 1);

const isNatural = v => /natural/i.test(v.name);
const isMan = v => /remy|henri|gerard|fabrice|antoine|\bjean\b|thierry|\bpaul\b|claude|thomas|nicolas|jacques|francais [35] /.test(noAccents(v.name) + ' ');
const quality = v => (isNatural(v) ? 2 : /google/i.test(v.name) ? 1 : 0);
const frenchVoices = () => (synth ? synth.getVoices() : [])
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
  let voice = list.find(v => v.name === mine.name)
    || list.find(v => isNatural(v) && noAccents(v.name).includes(first.toLowerCase()));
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

let speechRun = 0, endUtterance = null, utterance = null, wake = () => {};

// Dit un texte qui est peut-être encore en train de s'écrire : chaque phrase part dès qu'elle est complète.
//   feed(texte, fini) : tout ce qui est écrit pour l'instant
//   done              : true si tout a été dit, false si on l'a coupé
//   onSay(phrases)    : appelé juste avant de les dire, peut faire attendre. silent() : vrai si le patron a coupé le son
function speakLive(id, { onSay = () => {}, silent = () => false } = {}) {
  stopSpeaking();
  const run = speechRun;
  let text = '', over = false, at = 0;
  async function talk() {
    for (;;) {
      const rest = forSpeech(text).slice(at);
      const ready = over ? rest : /^[\s\S]*[.!?…]["»)]*\s/.exec(rest)?.[0] || '';
      if (ready) {
        at += ready.length;
        const words = ready.trim(), setting = voiceFor(id);
        if (!/[\p{L}\p{N}]/u.test(words)) continue; // rien à dire, juste de la ponctuation
        await onSay(words);
        if (run !== speechRun) return false;
        for (const part of speechParts(words, setting.voice && isNatural(setting.voice) ? 450 : 170)) {
          if (synth && !silent()) await utter(part, setting);
          else await new Promise(done => setTimeout(done, 300));
          if (run !== speechRun) return false;
        }
      } else if (over) return true;
      else {
        await new Promise(done => { wake = done; });
        if (run !== speechRun) return false;
      }
    }
  }
  return { done: talk(), feed(now, end) { text = now; over = over || Boolean(end); if (run === speechRun) wake(); } };
}

// Un téléphone ne laisse parler une page que si le premier son part d'un geste : on en joue un, muet, au moment du clic.
function unlockVoice() {
  if (!synth) return;
  const silent = new SpeechSynthesisUtterance(' ');
  silent.volume = 0;
  synth.speak(silent);
}

// Dit un texte déjà complet.
function sayAloud(id, text) {
  const line = speakLive(id);
  line.feed(text, true);
  return line.done;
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
  if (synth && (end || synth.speaking || synth.pending)) synth.cancel(); // annuler à vide ferait perdre la phrase suivante
  if (end) end();
  wake();
}

// === ÉCOUTER ===
// Pendant un appel, le micro reste ouvert, même quand un agent parle : c'est ce qui permet de lui couper la parole.
//   onWords(texte, fini) : ce que le micro a compris depuis le dernier restartEar()
//   onFail(raison)       : impossible d'écouter
const Listener = window.SpeechRecognition || window.webkitSpeechRecognition;
let ear = null;

function openEar(handlers) {
  closeEar();
  ear = { ...handlers, quick: 0, kept: '', text: '' };
  if (Listener) startEar(ear);
  else failEar('absent');
}

function closeEar() {
  const me = ear;
  ear = null;
  closeMeter();
  if (me) hushEar(me);
}

// Repart d'une page blanche : tout ce qui a été entendu avant est oublié.
function restartEar() {
  if (!ear) return;
  hushEar(ear);
  ear.kept = ear.text = '';
  startEar(ear);
}

function hushEar(me) {
  clearTimeout(me.wait);
  const r = me.r;
  if (!r) return;
  r.onresult = r.onend = r.onerror = r.onaudiostart = null;
  try { r.abort(); } catch { /* déjà arrêté */ }
}

function failEar(why) {
  const { onFail } = ear;
  closeEar();
  onFail(why);
}

function startEar(me) {
  const r = me.r = new Listener(), started = Date.now();
  let problem = '';
  r.lang = 'fr-FR';
  r.continuous = !PHONE; // en continu, les téléphones répètent les mots
  r.interimResults = true;
  r.onresult = event => {
    const list = Array.from(event.results);
    me.quick = 0;
    me.text = [me.kept, ...list.map(x => x[0].transcript)].join(' ').replace(/\s+/g, ' ').trim();
    me.onWords(me.text, list.at(-1)?.isFinal === true);
  };
  r.onaudiostart = openMeter; // le micro est autorisé
  r.onerror = event => { problem = event.error; };
  r.onend = () => {
    if (ear !== me || me.r !== r) return;
    if (/not-allowed|service-not-allowed/.test(problem)) return failEar('refus');
    if (problem === 'audio-capture') return failEar('micro');
    // Le navigateur s'arrête tout seul après un silence : on relance, sauf s'il échoue aussitôt plusieurs fois.
    me.quick = Date.now() - started < 1000 ? me.quick + 1 : 0;
    if (me.quick >= 4 || problem === 'language-not-supported') return failEar('panne');
    me.kept = me.text;
    me.wait = setTimeout(() => { if (ear === me) startEar(me); }, 200);
  };
  try { r.start(); } catch { failEar('panne'); }
}

// Le niveau du micro dit tout de suite si quelqu'un parle, une demi-seconde avant que les mots arrivent.
// Il sert à ne jamais laisser un agent commencer pendant que le patron parle.
let meter = null, voiceAt = 0;
const talkingNow = () => Date.now() - voiceAt < 350;

async function openMeter() {
  if (meter || PHONE) return; // un téléphone ne prête son micro qu'une fois
  const me = meter = {};
  try {
    me.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    if (meter !== me) return me.stream.getTracks().forEach(t => t.stop()); // raccroché entre-temps
    me.sound = new AudioContext();
    const probe = me.sound.createAnalyser(), wave = new Float32Array(1024), recent = [];
    probe.fftSize = wave.length;
    me.sound.createMediaStreamSource(me.stream).connect(probe);
    me.timer = setInterval(() => {
      probe.getFloatTimeDomainData(wave);
      const level = Math.sqrt(wave.reduce((sum, x) => sum + x * x, 0) / wave.length);
      recent.push(level);
      if (recent.length > 100) recent.shift(); // cinq secondes
      const noise = [...recent].sort((a, b) => a - b)[Math.floor(recent.length / 5)]; // bruit de fond de la pièce
      if (level > Math.max(0.012, noise * 3.5)) voiceAt = Date.now();
    }, 50);
  } catch { /* niveau indisponible : les mots reconnus suffisent */ }
}

function closeMeter() {
  const me = meter;
  meter = null;
  voiceAt = 0;
  if (!me) return;
  clearInterval(me.timer);
  me.stream?.getTracks().forEach(t => t.stop());
  me.sound?.close();
}

// Phrase manifestement pas finie : « je voudrais changer le… », « et donc… »
const UNFINISHED = /(^|\s)(et|ou|mais|donc|car|que|dont|quand|pour|par|avec|sans|dans|sur|sous|chez|vers|entre|de|du|des|le|les|un|une|mon|ma|mes|tes|ses|notre|votre|leur|leurs|ce|cet|cette|ces|a|au|aux|je|euh|heu|hum|genre|parce|puis)$/;
const isUnfinished = text => UNFINISHED.test(noAccents(text).replace(/[.…,\s]+$/, ''));

// Quand un agent parle, le micro entend aussi sa voix dans les haut-parleurs. En comparant avec ce qu'il vient de dire,
// on trouve où commencent les mots du patron : trois mots nouveaux presque à la suite, ou un seul s'il dit « stop », « attends »…
// Renvoie la position dans le texte entendu, ou -1 si ce n'est que l'écho de l'agent.
const STOP_WORDS = /^(stop|attends?|attendez|arretes?|arretez|pardon|excusez?|chut|taisez)$/;
const tokens = text => Array.from(text.matchAll(/[\p{L}\p{N}]+/gu), m => ({ word: noAccents(m[0]), at: m.index, end: m.index + m[0].length }));
function bossStart(heard, said) {
  const own = new Set(tokens(said).map(t => t.word));
  const roots = new Set([...own].filter(w => w.length > 4).map(w => w.slice(0, 4))); // « aigu » et « aigus »
  const isNew = word => !own.has(word) && !(word.length > 4 && roots.has(word.slice(0, 4)));
  const list = tokens(heard).filter(t => t.word.length > 2); // « je », « la », « un »… ne disent pas qui parle
  const first = list.findIndex((t, i) => isNew(t.word) && (STOP_WORDS.test(t.word) || list.slice(i, i + 4).filter(x => isNew(x.word)).length > 2));
  if (first < 0) return -1;
  return first ? list[first - 1].end : 0; // juste après le dernier mot de l'agent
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
      <button type="button" class="voice-play">Écouter</button>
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
  document.querySelectorAll('.voice-play').forEach(b => { b.textContent = 'Écouter'; });
  buttons().forEach(b => { b.textContent = 'Arrêter'; });
  await run;
  if (mine === speechRun) buttons().forEach(b => { b.textContent = 'Écouter'; });
}

document.addEventListener('click', e => {
  const button = e.target.closest('.voice-play');
  if (!button) return;
  if (button.textContent.includes('Arrêter')) { stopSpeaking(); button.textContent = 'Écouter'; }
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
