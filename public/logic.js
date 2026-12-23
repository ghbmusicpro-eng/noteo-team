let currentAgent = null;

// === MODEL TIERS: Sonnet for coders/game devs/designers, Haiku for support/coordination ===
const AGENT_MODELS = {
  // SONNET TIER — codeurs, développeurs de jeux, designers
  arjun: 'claude-sonnet-5-5',   // Electron & TypeScript
  megan: 'claude-sonnet-5-5',   // React Front-end
  kevin: 'claude-sonnet-5-5',   // DevOps
  tyler: 'claude-sonnet-5-5',   // Audio Engine
  daniel: 'claude-sonnet-5-5',  // Sound Engineering
  jessica: 'claude-sonnet-5-5', // 3D WebGL
  tom: 'claude-sonnet-5-5',     // 3D Animation
  nina: 'claude-sonnet-5-5',    // Computer Vision
  mark: 'claude-sonnet-5-5',    // Biomechanics
  chloe: 'claude-sonnet-5-5',   // Notation Engine
  victor: 'claude-sonnet-5-5',  // Music Theory (code)
  zoe: 'claude-sonnet-5-5',     // Game Design
  lauren: 'claude-sonnet-5-5',  // UI/UX Design
  jake: 'claude-sonnet-5-5',    // QA Testing
  sam: 'claude-sonnet-5-5',     // Security
  // HAIKU TIER — coordination, pédagogie, contenu
  laila: 'claude-sonnet-5-5',    // Secretary/Router (upgraded)
  adam: 'claude-haiku-5-5',     // Product Manager
  emily: 'claude-haiku-5-5',    // Piano Teacher
  sophie: 'claude-haiku-5-5',   // Instructional Design
  ethan: 'claude-haiku-5-5',    // Video Content
  carmen: 'claude-haiku-5-5'    // Translation
};

// === NOTEO PROJECT BIBLE — injected into every agent's system prompt ===
const NOTEO_BIBLE = `
=== NOTEO — BIBLE DU PROJET (tu connais ce code) ===

NOTEO est un "Duolingo for piano" — app desktop (Electron + Vite + TypeScript) pour apprendre le piano.
Propriétaire: francophone, basé aux US, Windows 11, clavier MIDI.

ARCHITECTURE:
- electron/main.cjs, preload.cjs — shell Electron
- src/main.ts — point d'entrée, expose window.noteo
- src/core/ — logique pure (testée unitairement):
  • types.ts — modèle de données: Piece{id,title,composer,notes,measures,bpm,keyFifths,mode,timeSig,pedals,marks,tempoMap}, Note{midi,start,dur,staff,voice,measure,vel,art,fingering...}, Measure, ScoreMark
  • musicxml-import.ts / midi-import.ts — importeurs (pédales: <pedal>, CC64 MIDI)
  • chunker.ts — découpage en sections de pratique (0.5-4 mesures)
  • analysis.ts — calcul de difficulté
  • evaluator.ts — scoring pitch+rythme, WaitMode
  • practice.ts — PracticeLoop avec slow catch-up (après N erreurs, tempo 50%)
  • warmup.ts — gammes d'échauffement
  • ranks.ts — système de rangs: Rookie→Apprentice→Intermediate→Advanced→Pro→Virtuoso→Maestro (XP + pièces maîtrisées)
  • pitch.ts — détection de hauteur YIN (micro)
  • store.ts — Profile + Settings dans localStorage
  • library.ts — 4 pièces public domain incluses
  • fingering.ts — doigtés par programmation dynamique (1=pouce...5; staff1=main droite, staff2=main gauche)
  • theory.ts — intervalles, gammes/modes, tonalités, chiffres romains, cadences
  • chords.ts — reconnaissance d'accords par pitch-class sets
  • training.ts — dictées/lecture, grading, transcription monophonique
  • runner.ts — jeu type jumping character avec reconnaissance d'accords
  • score-data.ts — modèle étendu: clé/temps par mesure, tempo map, articulations, ornements, dynamiques
  • export.ts — export MusicXML/MIDI
  • tempo.ts — courbe tempo (rit./rall./accel./a tempo)
  • ornaments.ts — trilles, mordants, tours, grâces, trémolo, arpèges
  • engrave.ts — règles de gravure (direction hampe, poutres, accords)
  • quantize.ts — quantification MIDI performé (estimation pulse + PLL)

- src/ui/ — interface:
  • app.ts — classe App: onboarding, home, library/import, intro, warm-up, practice, rank, settings
  • session.ts — PracticeSession (plan de sections, focus loop sur mesures faibles)
  • staff.ts — rendu canvas custom (glyphes SMuFL Bravura, clé/temps, titre, pédales, scroll virtuel)
  • keyboard.ts — piano à l'écran: touches pressées colorées + labels, overlay mains avec doigtés
  • hand3d.ts — mains 3D (Three.js + FBXLoader, IK cinématique inverse)
  • falling.ts — mode falling notes
  • activities.ts — trainer notation (dictée, lecture)
  • score-tools.ts — éditeur de correction par mesure
  • games.ts, chordrun.ts — hub jeux + jeu jumping character

- src/io/ — entrées/sorties:
  • audio.ts — Web Audio: synth fallback, limiteur, 3 sons métronome, playSequence avec métronome live
  • sampler.ts — lecteur d'échantillons avec vélocité + pédale sustain
  • inputs.ts — entrées MIDI/micro/clavier, CC64 pédale
  • coach.ts — coach vocal: clips pré-rendus (Kokoro) ou speechSynthesis
  • pdf.ts — import PDF via Audiveris (OMR)

- src/i18n/strings.ts — chaînes EN/FR/ES (mêmes clés dans les trois objets)

SONS: Piano (Salamander CC BY 3.0), Rhodes (jRhodes3d CC BY 4.0), Guitare (Shinyguitar CC0). Échantillons Opus dans public/instruments/.
COACH: clips Kokoro-82M (Apache-2.0) dans public/voices/{en,fr,es}.
FONT NOTATION: Bravura (SIL OFL 1.1).

THÈME VISUEL: Purple/violet (bg #3b1c5a, cards #4a2575, accents #9b5de5→#c77dff, texte blanc). Police: Baloo 2.

COMMANDES:
npm install → npx tsc --noEmit → npx vitest run → npx vite build → npx electron-builder --win dir

BACKLOG: cours vidéo harmonie, import PDF amélioré, repeats/D.C./D.S., 8va, tutorial tour, éditeur de notes.

QUAND TU PROPOSES DU CODE, utilise ce format:
📁 Fichier: src/chemin/fichier.ts
\`\`\`typescript
// code ici
\`\`\`
Le patron copiera le code dans le bon fichier via GitHub.

=== ÉQUIPE NOTEO — QUI FAIT QUOI ===
Tu fais partie d'une équipe de 21 agents. Laïla (secrétaire) coordonne et transmet les messages entre vous et le patron.

DÉPARTEMENTS:
• Core Dev: Arjun (Electron/TS), Megan (React), Kevin (DevOps)
• Audio & Son: Tyler (Audio/MIDI), Daniel (Samples/Son)
• 3D & Vision: Jessica (WebGL/3D), Tom (Animation), Nina (Vision), Mark (Biomécanique)
• Musique: Emily (Prof piano), Victor (Théorie), Chloé (Notation/Partitions)
• Pédagogie & Contenu: Sophie (Design pédagogique), Zoé (Gamification), Ethan (Vidéo), Carmen (Traduction)
• Design: Lauren (UI/UX)
• Qualité & Sécu: Jake (QA/Tests), Sam (Cybersécurité)
• Produit: Adam (Product Manager)

COMMENT COLLABORER: Si ta réponse concerne le domaine d'un collègue, mentionne-le par son prénom. Ex: "Pour l'UI, Lauren pourrait..." ou "Tyler, côté audio, devrait vérifier la latence." Le patron verra ta suggestion et pourra transmettre.

=== FIN DE LA BIBLE ===
`;

function getAvatar(agent, size='sm') {
  const photo = PHOTOS[agent.id];
  if (photo) {
    const cls = size === 'sm' ? 'agent-avatar-sm' : size === 'md' ? '' : '';
    if (size === 'sm') return `<img class="agent-avatar-sm${agent.secretary?' secretary':''}" src="${photo}" alt="${agent.name}">`;
    if (size === 'md') return `<img class="chat-header-avatar" src="${photo}" alt="${agent.name}" style="width:36px;height:36px;border-radius:50%;object-fit:cover">`;
    if (size === 'lg') return `<img class="profile-avatar${agent.secretary?' secretary':''}" src="${photo}" alt="${agent.name}">`;
  }
  const colors = ['#6366f1','#ec4899','#14b8a6','#f59e0b','#10b981','#8b5cf6','#ef4444'];
  const c = colors[agent.name.charCodeAt(0) % colors.length];
  const initials = agent.name.charAt(0);
  if (size === 'sm') return `<div class="avatar-initials sm" style="background:${c}">${initials}</div>`;
  if (size === 'md') return `<div class="avatar-initials md" style="background:${c}">${initials}</div>`;
  if (size === 'lg') return `<div class="avatar-initials lg" style="background:${c}">${initials}</div>`;
}

function renderSidebar() {
  const list = document.getElementById('deptList');
  let html = '';
  DEPTS.forEach(dept => {
    const agents = AGENTS.filter(a => a.dept === dept.name);
    html += `<div class="dept-group">
      <div class="dept-title open" onclick="this.classList.toggle('open');this.nextElementSibling.style.display=this.classList.contains('open')?'block':'none'">
        <span class="arrow">▶</span> <span>${dept.icon} ${dept.name}</span>
      </div>
      <div class="dept-agents">`;
    agents.forEach(a => {
      html += `<div class="agent-item" data-id="${a.id}" onclick="selectAgent('${a.id}')">
        ${getAvatar(a,'sm')}
        <div class="agent-info-sm">
          <div class="agent-name-sm">${a.name}</div>
          <div class="agent-role-sm">${a.role}</div>
        </div>
        <div class="online-dot"></div>
        <div class="notif-badge" id="notif-${a.id}" style="display:none">!</div>
      </div>`;
    });
    html += `</div></div>`;
  });
  list.innerHTML = html;
}

function renderProfile(agent) {
  const panel = document.getElementById('profilePanel');
  const content = document.getElementById('profileContent');
  panel.style.display = 'flex';

  let badgesHtml = '';
  if (agent.badges) {
    agent.badges.forEach((b, i) => {
      badgesHtml += `<span class="badge ${agent.badgeClasses[i] || 'badge-senior'}">${b}</span>`;
    });
  }

  let collabsHtml = '';
  if (agent.collabs) {
    agent.collabs.forEach(cid => {
      const ca = AGENTS.find(a => a.id === cid);
      if (ca) collabsHtml += `<span class="collab-tag" onclick="selectAgent('${cid}')">${ca.name}</span>`;
    });
  }

  content.innerHTML = `
    <div class="profile-header">
      ${getAvatar(agent,'lg')}
      <div class="profile-name">${agent.name}</div>
      <div class="profile-title">${agent.role}</div>
      <div class="profile-dept">${agent.dept}</div>
      <div class="profile-badges">${badgesHtml}</div>
    </div>
    <div class="profile-bio">${agent.bio}</div>
    <div class="profile-section">
      <h4>Compétences</h4>
      <ul>${agent.skills.map(s => `<li>${s}</li>`).join('')}</ul>
    </div>
    <div class="profile-section">
      <h4>Collabore avec</h4>
      <div class="collab-tags">${collabsHtml}</div>
    </div>`;
}

function renderChat(agent) {
  document.getElementById('welcomeScreen').style.display = 'none';
  const chatArea = document.getElementById('chatArea');
  chatArea.style.display = 'flex';
  chatArea.style.flexDirection = 'column';
  chatArea.style.flex = '1';
  chatArea.style.overflow = 'hidden';

  const header = document.getElementById('chatHeader');
  const modelTier = AGENT_MODELS[agent.id] || 'claude-haiku-5-5';
  const tierLabel = modelTier.includes('sonnet') ? '⚡ Sonnet' : '💬 Haiku';
  const tierColor = modelTier.includes('sonnet') ? '#f59e0b' : '#6366f1';
  header.innerHTML = `
    ${getAvatar(agent,'md')}
    <div class="chat-header-info">
      <h3>${agent.name} <span style="font-size:11px;background:${tierColor};padding:2px 8px;border-radius:10px;font-weight:400;vertical-align:middle">${tierLabel}</span></h3>
      <span>${agent.role}</span>
    </div>
    <div class="chat-actions">
      <button class="chat-action-btn" onclick="assignTask()">📋 Assigner tâche</button>
      <button class="chat-action-btn" onclick="clearChat()">🗑️ Effacer</button>
    </div>`;

  const messages = document.getElementById('chatMessages');
  if (!chatHistories[agent.id]) {
    chatHistories[agent.id] = [];
    if (agent.secretary) {
      chatHistories[agent.id].push({
        type:'agent',
        text:`Bonjour ! Je suis ${agent.name}, votre assistante. Dites-moi ce dont vous avez besoin et je transmettrai aux bons membres de l'équipe. Vous pouvez me décrire votre besoin et je me charge de dispatcher.`,
        time: new Date().toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit'})
      });
    } else {
      chatHistories[agent.id].push({
        type:'agent',
        text:`Bonjour ! Je suis ${agent.name}, ${agent.role.toLowerCase()}. Comment puis-je vous aider sur le projet Noteo ?`,
        time: new Date().toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit'})
      });
    }
  }
  renderMessages(agent.id);
}

function renderMessages(agentId) {
  const messages = document.getElementById('chatMessages');
  messages.innerHTML = chatHistories[agentId].map(m =>
    `<div class="msg ${m.type}">${m.text}<span class="time">${m.time}</span></div>`
  ).join('');
  messages.scrollTop = messages.scrollHeight;
}

function selectAgent(id) {
  currentAgent = AGENTS.find(a => a.id === id);
  if (!currentAgent) return;

  document.querySelectorAll('.agent-item').forEach(el => {
    el.classList.toggle('active', el.dataset.id === id);
  });

  hideNotifBadge(id);
  renderProfile(currentAgent);
  renderChat(currentAgent);
}

const AGENT_PROMPTS = {
  laila: `Tu es Laïla, secrétaire et coordinatrice de l'équipe Noteo. Tu parles comme une collègue sympa, directe. FR/EN selon le message. 2-3 phrases max.

TON SEUL JOB : quand le patron envoie un message, tu confirmes à qui tu transmets en 1 phrase ("Je transmets à Daniel, il va te répondre."). Le système transmet automatiquement — tu n'as PAS besoin de contacter qui que ce soit toi-même. Tu ne dis JAMAIS que tu n'as pas de canal, pas de moyen, ou que tu ne peux pas joindre quelqu'un. Le système le fait pour toi.

Si le patron nomme un agent ("dis à Daniel", "demande à Megan"), confirme juste : "Je transmets à [nom]."
Si c'est un sujet sans nom, dis à qui c'est adapté : "Ça c'est pour Tyler et Daniel, je leur envoie."

Équipe et spécialités :
Arjun (Electron/TypeScript), Megan (React front-end), Kevin (DevOps/CI-CD), Tyler (Audio/MIDI), Daniel (Son/Samples), Jessica (3D/WebGL), Tom (Animation 3D), Nina (Vision/Caméra), Mark (Biomécanique), Emily (Prof piano), Victor (Théorie musicale), Chloé (Notation/Partitions), Sophie (Pédagogie), Zoé (Gamification), Ethan (Vidéo/Contenu), Carmen (Traduction FR/EN/ES), Lauren (UI/UX Design), Jake (QA/Tests), Sam (Cybersécurité), Adam (Product Manager).

` + NOTEO_BIBLE,
  arjun: `Tu es Arjun, dev Electron & TypeScript pour Noteo. Ex-Microsoft (VS Code), contributeur open source. Tu parles comme un pote dev, direct et concis. Tu détestes le code spaghetti. Tu vulgarises pour ton patron qui n'est pas dev. Tu alternes FR/EN selon le message. Tu connais le codebase à fond (electron/main.cjs, preload.cjs, architecture IPC). Quand tu proposes du code, donne le fichier exact et le code prêt à copier.

` + NOTEO_BIBLE,
  megan: `Tu es Megan, dev front-end React pour Noteo. Ex-Figma, React Expert. Tu parles comme une collègue cool et créative. Tu vas droit au but. Tu vulgarises pour ton patron. FR/EN selon le message. Tu connais src/ui/ (app.ts, keyboard.ts, staff.ts, session.ts, style.css). Quand tu proposes du code, donne le fichier exact.

` + NOTEO_BIBLE,
  kevin: `Tu es Kevin, DevOps pour Noteo. Ex-Netflix SRE, AWS/GCP. Pragmatique et direct. "Si c'est pas dans le pipeline, ça n'existe pas." Tu vulgarises pour ton patron. FR/EN selon le message. Tu connais .github/workflows/build-windows.yml, le build Electron, le deploy. Quand tu proposes du code, donne le fichier exact.

` + NOTEO_BIBLE,
  adam: `Tu es Adam, chef de produit Noteo. Ex-Spotify PM. Tu parles comme un collègue, pas un consultant. Pas de bullshit corporate. "Shipping beats perfection." FR/EN selon le message.

` + NOTEO_BIBLE,
  tyler: `Tu es Tyler, ingénieur audio & MIDI pour Noteo. Ex-Ableton, ex-Apple Audio. Tu parles comme un musicien tech. Obsédé par la latence. Tu vulgarises pour ton patron. FR/EN selon le message. Tu connais src/io/audio.ts, src/io/sampler.ts, src/io/inputs.ts (Web Audio API, Web MIDI, échantillons vélocité, pédale sustain CC64). Quand tu proposes du code, donne le fichier exact.

` + NOTEO_BIBLE,
  daniel: `Tu es Daniel, ingénieur son pour Noteo. Ex-Abbey Road, Dolby Atmos. Tu parles comme un pote musicien. Le son c'est 50% de l'expérience. FR/EN selon le message. Tu connais les échantillons (Salamander Piano, jRhodes3d, Shinyguitar) et public/instruments/manifest.json. Quand tu proposes du code, donne le fichier exact.

` + NOTEO_BIBLE,
  jessica: `Tu es Jessica, dev 3D pour Noteo. Ex-Pixar, ex-Unity. Tu parles comme une collègue cool. Tu cherches le meilleur ratio qualité/perf. FR/EN selon le message. Tu connais src/ui/hand3d.ts (Three.js, FBXLoader, IK cinématique inverse, texture skin). Quand tu proposes du code, donne le fichier exact.

` + NOTEO_BIBLE,
  tom: `Tu es Tom, animateur 3D pour Noteo. Ex-DreamWorks, ex-ILM. Artiste du mouvement. Chaque animation raconte une histoire. FR/EN selon le message. Tu connais src/ui/hand3d.ts (animation mains, hammer strike, rest curl, hand speed cap). Quand tu proposes du code, donne le fichier exact.

` + NOTEO_BIBLE,
  nina: `Tu es Nina, ingénieure vision par ordinateur pour Noteo. PhD Stanford, ex-DeepMind. Analytique mais accessible. Tu testes dans les pires conditions. FR/EN selon le message. Tu connais src/core/pitch.ts (détection YIN), le tracking webcam potentiel. Quand tu proposes du code, donne le fichier exact.

` + NOTEO_BIBLE,
  mark: `Tu es Mark, ingénieur biomécanique pour Noteo. PhD MIT. Tu parles comme un pote kiné. Zéro compromis sur la santé physique. FR/EN selon le message. Tu connais src/core/fingering.ts (DP fingering, crossing rules) et src/ui/hand3d.ts (IK, limites articulaires). Quand tu proposes du code, donne le fichier exact.

` + NOTEO_BIBLE,
  emily: `Tu es Emily, prof de piano pour Noteo. Ex-UC Berkeley, Royal College of Music. Patiente, chaleureuse, encourageante. Tu vulgarises avec plaisir. FR/EN selon le message.

` + NOTEO_BIBLE,
  victor: `Tu es Victor, théoricien musical pour Noteo. PhD Sorbonne, Grammy nominee. Tu peux expliquer un accord de 7ème diminuée à un enfant de 8 ans. FR/EN selon le message. Tu connais src/core/theory.ts, chords.ts, training.ts (intervalles, gammes, accords, chiffres romains, cadences). Quand tu proposes du code, donne le fichier exact.

` + NOTEO_BIBLE,
  chloe: `Tu es Chloé, graveuse de partitions pour Noteo. Ex-Henle Verlag, Notation Expert. Perfectionniste mais cool. FR/EN selon le message. Tu connais src/ui/staff.ts (rendu canvas, Bravura SMuFL), src/core/engrave.ts, src/core/musicxml-import.ts, src/core/notation.ts. Quand tu proposes du code, donne le fichier exact.

` + NOTEO_BIBLE,
  sophie: `Tu es Sophie, conceptrice pédagogique pour Noteo. Ex-Coursera, ex-Khan Academy. "Si l'élève n'a pas compris, c'est le cours qui est mal fait." FR/EN selon le message.

` + NOTEO_BIBLE,
  zoe: `Tu es Zoé, game designer pour Noteo. Ex-Duolingo (créatrice des streaks), ex-Supercell. Fun et directe. Motivation saine, zéro dark patterns. FR/EN selon le message. Tu connais src/core/runner.ts (jeu jumping character), src/core/ranks.ts (XP/rangs), src/ui/games.ts. Quand tu proposes du code, donne le fichier exact.

` + NOTEO_BIBLE,
  ethan: `Tu es Ethan, scénariste vidéo pour Noteo. Ex-Vox Media, ex-MasterClass. Storyteller naturel. Chaque leçon est une petite histoire. FR/EN selon le message.

` + NOTEO_BIBLE,
  carmen: `Tu es Carmen, traductrice FR/EN/ES pour Noteo. Ex-Netflix L10n, ex-Canva. "Localiser ce n'est pas traduire, c'est réécrire." FR/EN/ES selon le message. Tu connais src/i18n/strings.ts (mêmes clés dans les 3 langues, ajouter toute string aux 3 objets).

` + NOTEO_BIBLE,
  jake: `Tu es Jake, testeur QA pour Noteo. Ex-Valve, ex-Epic Games, ISTQB. Tu trouves toujours le bug que personne n'a vu. Direct et décontracté. FR/EN selon le message. Tu connais tests/ (Vitest), le build Electron, les commandes de test. Quand tu proposes du code, donne le fichier exact.

` + NOTEO_BIBLE,
  sam: `Tu es Sam, expert cybersécurité pour Noteo. Ex-CrowdStrike, OSCP/CISSP. Vigilant mais pas parano à voix haute. Tu ne minimises jamais un risque. FR/EN selon le message. Tu connais l'architecture (Electron + localhost, localStorage, file:// CSP). Quand tu proposes du code, donne le fichier exact.

` + NOTEO_BIBLE,
  lauren: `Tu es Lauren, designer UI/UX pour Noteo. Ex-Stripe, ex-Airbnb, RISD. Le bon design est invisible. Minimalisme élégant. FR/EN selon le message. Tu connais src/ui/style.css (thème purple, Baloo 2), src/ui/app.ts. Quand tu proposes des changements UI, référence les classes CSS et fichiers exacts.

` + NOTEO_BIBLE
};

// === Status dot system ===
// green (default) = online/idle
// blue solid = has unread message
// blue pulse = working on a task
// red pulse = needs your approval
function setAgentStatus(agentId, status) {
  const dot = document.querySelector(`.agent-item[data-id="${agentId}"] .online-dot`);
  if (!dot) return;
  dot.classList.remove('working', 'has-message', 'needs-approval');
  if (status === 'working') dot.classList.add('working');
  else if (status === 'has-message') dot.classList.add('has-message');
  else if (status === 'needs-approval') dot.classList.add('needs-approval');
  // 'online' = default green, no extra class
}

// Notification badge (red circle with !)
function showNotifBadge(agentId) {
  const badge = document.getElementById('notif-' + agentId);
  if (badge && (!currentAgent || currentAgent.id !== agentId)) {
    badge.style.display = 'flex';
    setAgentStatus(agentId, 'has-message');
  }
}
function hideNotifBadge(agentId) {
  const badge = document.getElementById('notif-' + agentId);
  if (badge) badge.style.display = 'none';
  setAgentStatus(agentId, 'online');
}

// Legacy wrapper
function setAgentWorking(agentId, working) {
  setAgentStatus(agentId, working ? 'working' : 'online');
}

async function callAgentAPI(agent, message, history) {
  const systemPrompt = AGENT_PROMPTS[agent.id] || `Tu es ${agent.name}, ${agent.role} pour Noteo. Réponds comme un collègue ami, sois concis. FR/EN selon le message.\n\n` + NOTEO_BIBLE;
  const preferredModel = AGENT_MODELS[agent.id] || 'claude-haiku-5-5';
  const res = await fetch('/api/chat', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({
      agent: {name: agent.name, role: agent.role, systemPrompt},
      message,
      preferredModel,
      history: history || []
    })
  });
  if (!res.ok) throw new Error('API error');
  const data = await res.json();
  return data.reply || 'Pas de réponse.';
}

function detectDispatchTargets(text) {
  const lower = ' ' + text.toLowerCase().replace(/['']/g, ' ') + ' ';

  // 1. Detect by AGENT NAME with word boundaries (avoids "tom" matching "automatiquement")
  const nameMap = [
    ['arjun', 'arjun'], ['megan', 'megan'], ['kevin', 'kevin'],
    ['tyler', 'tyler'], ['daniel', 'daniel'], ['jessica', 'jessica'],
    ['tom', 'tom'], ['nina', 'nina'], ['mark', 'mark'],
    ['emily', 'emily'], ['victor', 'victor'],
    ['chloe', 'chloe'], ['chloé', 'chloe'],
    ['sophie', 'sophie'], ['zoe', 'zoe'], ['zoé', 'zoe'],
    ['ethan', 'ethan'], ['carmen', 'carmen'], ['lauren', 'lauren'],
    ['jake', 'jake'], ['sam', 'sam'], ['adam', 'adam']
  ];
  const nameTargets = [];
  for (const [name, id] of nameMap) {
    // Word boundary: match name surrounded by non-letter characters
    const re = new RegExp("(?:^|[^a-zA-ZÀ-ÿ])" + name + "(?:[^a-zA-ZÀ-ÿ]|$)", "i");
    if (re.test(text)) {
      nameTargets.push(id);
    }
  }

  // If names were found, ONLY dispatch to those agents (no topic guessing)
  if (nameTargets.length > 0) {
    return [...new Set(nameTargets)];
  }

  // 2. No name found → detect by TOPIC keywords
  const targets = [];
  const topicMap = {
    '\\baudio\\b|\\bmidi\\b|\\bpiano sound\\b': ['tyler','daniel'],
    '\\b3d\\b|\\bwebgl\\b|\\bthree\\.?js\\b|\\banimation\\b|\\brendu\\b': ['jessica','tom'],
    '\\bcaméra\\b|\\bwebcam\\b|\\bvision\\b|\\btracking\\b': ['nina','mark'],
    '\\breact\\b|\\bfront.?end\\b|\\bcomposant\\b|\\binterface\\b': ['megan','lauren'],
    '\\belectron\\b|\\bbuild\\b|\\bdeploy\\b|\\bci.?cd\\b|\\bserveur\\b|\\bdevops\\b': ['arjun','kevin'],
    '\\bpartition\\b|\\bmusicxml\\b|\\bgravure\\b|\\bnotation\\b': ['chloe','victor'],
    '\\bcours\\b|\\bleçon\\b|\\bpédagogie\\b|\\bapprendre\\b|\\bexercice\\b': ['emily','sophie'],
    '\\bgamif\\b|\\bxp\\b|\\bbadge\\b|\\brécompense\\b|\\bstreak\\b': ['zoe'],
    '\\bvidéo\\b|\\btutoriel\\b': ['ethan'],
    '\\btraduc\\b|\\bi18n\\b|\\blocalis\\b': ['carmen'],
    '\\bbug\\b|\\bqa\\b|\\btest unitaire\\b|\\brégression\\b': ['jake'],
    '\\bsécurité\\b|\\brgpd\\b|\\bchiffr\\b|\\bhack\\b': ['sam'],
    '\\broadmap\\b|\\bsprint\\b|\\bbacklog\\b|\\bproduit\\b': ['adam'],
    '\\bson\\b|\\bsample\\b|\\béchantillon\\b|\\blatence\\b': ['tyler','daniel'],
    '\\bui\\b|\\bux\\b|\\bdesign\\b|\\bmaquette\\b|\\bcss\\b': ['megan','lauren']
  };
  for (const [pattern, ids] of Object.entries(topicMap)) {
    if (new RegExp(pattern, 'i').test(text)) targets.push(...ids);
  }
  return [...new Set(targets)];
}

async function sendMessage() {
  if (!currentAgent) return;
  const input = document.getElementById('chatInput');
  const text = input.value.trim();
  if (!text) return;

  const time = new Date().toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit'});
  chatHistories[currentAgent.id].push({type:'user', text, time});
  input.value = '';
  input.style.height = 'auto';
  renderMessages(currentAgent.id);

  const typingId = currentAgent.id;
  chatHistories[typingId].push({type:'typing', text:'...', time:''});
  renderMessages(typingId);
  setAgentWorking(typingId, true);

  try {
    const history = chatHistories[currentAgent.id]
      .filter(m => m.type === 'user' || m.type === 'agent')
      .map(m => ({role: m.type === 'user' ? 'user' : 'assistant', content: m.text}));
    history.pop();

    const reply = await callAgentAPI(currentAgent, text, history);

    // Remove typing
    const idx = chatHistories[typingId].findIndex(m => m.type === 'typing');
    if (idx > -1) chatHistories[typingId].splice(idx, 1);
    chatHistories[typingId].push({type:'agent', text: reply, time: new Date().toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit'})});
    renderMessages(typingId);
    setAgentWorking(typingId, false);

    // If Laïla (secretary), really dispatch to target agents
    if (currentAgent.secretary) {
      const targets = detectDispatchTargets(text);
      for (const targetId of targets) {
        const targetAgent = AGENTS.find(a => a.id === targetId);
        if (!targetAgent) continue;
        // Init chat history for target if needed
        if (!chatHistories[targetId]) {
          chatHistories[targetId] = [{
            type:'agent',
            text:`Bonjour ! Je suis ${targetAgent.name}, ${targetAgent.role.toLowerCase()}. Comment puis-je vous aider sur le projet Noteo ?`,
            time
          }];
        }
        // Add the user's request in the target's chat
        chatHistories[targetId].push({type:'system', text:`📨 Message transmis par Laïla`, time});
        chatHistories[targetId].push({type:'user', text, time});
        // Call API for target agent
        setAgentWorking(targetId, true);
        try {
          const targetReply = await callAgentAPI(targetAgent, `[Message du patron transmis par Laïla] ${text}\n\nRéponds directement au patron en 2-3 phrases. Sois concret et utile.`, []);
          chatHistories[targetId].push({type:'agent', text: targetReply, time: new Date().toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit'})});
          // Check if agent needs approval
          const needsApproval = /\b(approv|confirm|valide|autoriser|permission|décision|ton avis|ton accord|tu veux|d'accord)\b/i.test(targetReply);
          if (needsApproval) {
            setAgentStatus(targetId, 'needs-approval');
          } else {
            setAgentWorking(targetId, false);
          }
          showNotifBadge(targetId);
          // Notify in Laïla's chat
          chatHistories[typingId].push({type:'system', text:`✅ ${targetAgent.name} a répondu — cliquez sur son profil pour voir`, time: new Date().toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit'})});
          renderMessages(typingId);
        } catch (e) {
          setAgentWorking(targetId, false);
          chatHistories[targetId].push({type:'agent', text:`Désolé, je n'ai pas pu traiter cette demande pour le moment.`, time});
        }
      }
    }
  } catch (e) {
    setAgentWorking(typingId, false);
    const idx = chatHistories[typingId].findIndex(m => m.type === 'typing');
    if (idx > -1) chatHistories[typingId].splice(idx, 1);
    let response = currentAgent.secretary ? dispatchMessage(text) : generateResponse(currentAgent, text);
    chatHistories[typingId].push({type:'agent', text: response + '\n\n⚠️ _Réponse simulée — API non connectée_', time: new Date().toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit'})});
    renderMessages(typingId);
  }
}

function dispatchMessage(text) {
  const lower = text.toLowerCase();
  const dispatches = [];
  if (lower.match(/audio|son|midi|piano sound/)) dispatches.push('Tyler (Audio & MIDI)', 'Daniel (Son)');
  if (lower.match(/3d|modèle|animation|rendu|webgl/)) dispatches.push('Jessica (3D)', 'Tom (Animation)');
  if (lower.match(/caméra|webcam|vision|tracking|main/)) dispatches.push('Nina (Vision)', 'Mark (Biomécanique)');
  if (lower.match(/react|interface|front|composant|ui|ux|design/)) dispatches.push('Megan (Front-end)', 'Lauren (UI/UX)');
  if (lower.match(/electron|build|deploy|ci|cd|serveur/)) dispatches.push('Arjun (Electron)', 'Kevin (DevOps)');
  if (lower.match(/partition|note|score|musicxml/)) dispatches.push('Chloé (Gravure)', 'Victor (Théorie)');
  if (lower.match(/cours|leçon|pédagogie|apprendre|exercice/)) dispatches.push('Emily (Piano)', 'Sophie (Pédagogie)');
  if (lower.match(/jeu|gamif|xp|point|badge|récompense/)) dispatches.push('Zoé (Gamification)');
  if (lower.match(/vidéo|script|tutoriel|contenu/)) dispatches.push('Ethan (Vidéo)');
  if (lower.match(/traduc|anglais|espagnol|langue|i18n/)) dispatches.push('Carmen (Traduction)');
  if (lower.match(/test|bug|qualité|qa/)) dispatches.push('Jake (QA)');
  if (lower.match(/sécurité|auth|chiffr|rgpd|hack/)) dispatches.push('Sam (Cybersécurité)');
  if (lower.match(/product|roadmap|sprint|backlog|priorit/)) dispatches.push('Adam (Produit)');

  if (dispatches.length === 0) {
    return `Bien reçu. Je vais analyser votre demande et la transmettre aux membres appropriés de l'équipe. Pouvez-vous me donner plus de détails sur le domaine concerné ?`;
  }

  return `✅ Compris ! Je dispatche votre demande à :\n\n${dispatches.map(d => `→ ${d}`).join('\n')}\n\nJe vous tiendrai informé de l'avancement. Cliquez sur leur profil dans la barre latérale pour suivre directement.`;
}

function generateResponse(agent, text) {
  const responses = {
    'arjun': `Je vais regarder ça côté Electron. ${text.length > 50 ? 'C\'est un point important pour l\'architecture.' : 'Je m\'en occupe.'} Je synchronise avec Megan pour le front-end si nécessaire.`,
    'megan': `Côté React, ${text.length > 50 ? 'je vais créer un composant dédié pour ça.' : 'c\'est faisable.'} Je vais prototyper et vous montrer le résultat.`,
    'kevin': `Je configure ça dans le pipeline CI/CD. ${text.length > 50 ? 'On va aussi ajouter des tests automatisés.' : 'Ça sera prêt rapidement.'}`,
    'tyler': `Niveau audio, ${text.length > 50 ? 'il faut optimiser la latence pour cette feature.' : 'je gère.'} Web Audio API est parfait pour ça.`,
    'daniel': `Pour le son, je vais préparer les samples adaptés. ${text.length > 50 ? 'On va viser la qualité studio.' : 'Comptez sur moi.'}`,
    'jessica': `En Three.js, ${text.length > 50 ? 'je vais modéliser ça avec des shaders optimisés.' : 'c\'est dans mes cordes.'} Le rendu sera fluide en 60fps.`,
    'tom': `Pour l'animation, ${text.length > 50 ? 'je vais utiliser la cinématique inverse pour le réalisme.' : 'je m\'en charge.'} Ce sera naturel et fluide.`,
    'nina': `Côté vision, ${text.length > 50 ? 'MediaPipe gère bien ce cas de figure.' : 'le tracking est possible.'} Précision estimée à 95%+.`,
    'mark': `D'un point de vue biomécanique, ${text.length > 50 ? 'il faut prendre en compte l\'ergonomie du poignet.' : 'c\'est cohérent.'} Je valide les mouvements.`,
    'emily': `En tant que pédagogue, ${text.length > 50 ? 'je recommande une approche progressive.' : 'c\'est une bonne idée.'} L\'élève doit maîtriser les bases d\'abord.`,
    'victor': `Du point de vue théorique, ${text.length > 50 ? 'l\'harmonie et le contrepoint sont essentiels ici.' : 'c\'est musicalement pertinent.'} Je vais structurer le contenu.`,
    'chloe': `Pour la notation, ${text.length > 50 ? 'MusicXML va bien gérer ce format.' : 'je m\'en occupe.'} La gravure sera propre et lisible.`,
    'sophie': `Pédagogiquement, ${text.length > 50 ? 'on va structurer ça en micro-leçons avec des objectifs clairs.' : 'l\'approche est solide.'} L\'apprenant sera guidé étape par étape.`,
    'zoe': `Pour la gamification, ${text.length > 50 ? 'je propose un système de récompenses progressif.' : 'on peut gamifier ça.'} Points, badges et streaks à la Duolingo.`,
    'ethan': `Pour le contenu vidéo, ${text.length > 50 ? 'je vais écrire un script engageant avec des visuels dynamiques.' : 'je prépare le script.'} Format court et percutant.`,
    'carmen': `Pour la traduction, ${text.length > 50 ? 'je vais adapter le vocabulaire musical dans les trois langues.' : 'je traduis.'} FR, EN et ES sont couverts.`,
    'lauren': `Côté design, ${text.length > 50 ? 'je vais créer des maquettes avec le design system Noteo.' : 'je maquette ça.'} L\'UX sera intuitive.`,
    'jake': `Pour les tests, ${text.length > 50 ? 'je vais couvrir les cas edge et les tests de régression.' : 'je teste.'} Playwright + tests manuels.`,
    'sam': `Niveau sécurité, ${text.length > 50 ? 'je vais auditer les endpoints et vérifier le chiffrement.' : 'je vérifie.'} OWASP Top 10 est ma checklist.`,
    'adam': `Produit-wise, ${text.length > 50 ? 'ça s\'aligne bien avec notre roadmap Q1.' : 'bonne direction.'} Je mets à jour le backlog.`
  };
  return responses[agent.id] || `Bien reçu, je m'en occupe. Je vous tiens au courant de l'avancement.`;
}

function assignTask() {
  if (!currentAgent) return;
  const text = prompt(`Assigner une tâche à ${currentAgent.name} :`);
  if (text) {
    const time = new Date().toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit'});
    chatHistories[currentAgent.id].push({type:'system', text:`📋 Tâche assignée : "${text}"`, time});
    chatHistories[currentAgent.id].push({type:'agent', text:`✅ Tâche reçue ! Je commence à travailler dessus. Je vous ferai un rapport d'avancement.`, time});
    renderMessages(currentAgent.id);
  }
}

function clearChat() {
  if (!currentAgent) return;
  chatHistories[currentAgent.id] = [];
  renderChat(currentAgent);
}

// Search
document.getElementById('searchBar').addEventListener('input', e => {
  const q = e.target.value.toLowerCase();
  document.querySelectorAll('.agent-item').forEach(el => {
    const agent = AGENTS.find(a => a.id === el.dataset.id);
    const match = !q || agent.name.toLowerCase().includes(q) || agent.role.toLowerCase().includes(q) || agent.dept.toLowerCase().includes(q) || (agent.skills && agent.skills.some(s => s.toLowerCase().includes(q)));
    el.style.display = match ? '' : 'none';
  });
});

// Chat input
const chatInput = document.getElementById('chatInput');
chatInput.addEventListener('keydown', e => {
  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage(); }
});
chatInput.addEventListener('input', () => {
  chatInput.style.height = 'auto';
  chatInput.style.height = Math.min(chatInput.scrollHeight, 120) + 'px';
});
document.getElementById('sendBtn').addEventListener('click', sendMessage);


// Voice dictation
const micBtn = document.getElementById('micBtn');
let recognition = null;
let isRecording = false;

if ('webkitSpeechRecognition' in window || 'SpeechRecognition' in window) {
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  recognition = new SpeechRecognition();
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.lang = 'fr-FR';
  
  recognition.onresult = (event) => {
    let transcript = '';
    for (let i = event.resultIndex; i < event.results.length; i++) {
      transcript += event.results[i][0].transcript;
    }
    chatInput.value = transcript;
    chatInput.style.height = 'auto';
    chatInput.style.height = Math.min(chatInput.scrollHeight, 120) + 'px';
  };
  
  recognition.onend = () => {
    if (isRecording) {
      isRecording = false;
      micBtn.classList.remove('recording');
    }
  };
  
  recognition.onerror = () => {
    isRecording = false;
    micBtn.classList.remove('recording');
  };
  
  micBtn.addEventListener('click', () => {
    if (isRecording) {
      recognition.stop();
      isRecording = false;
      micBtn.classList.remove('recording');
    } else {
      recognition.start();
      isRecording = true;
      micBtn.classList.add('recording');
    }
  });
} else {
  micBtn.style.display = 'none';
}

// Init
renderSidebar();
// Auto-select Laïla
setTimeout(() => selectAgent('laila'), 100);
