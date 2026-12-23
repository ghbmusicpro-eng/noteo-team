let currentAgent = null;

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
  header.innerHTML = `
    ${getAvatar(agent,'md')}
    <div class="chat-header-info">
      <h3>${agent.name}</h3>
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

  renderProfile(currentAgent);
  renderChat(currentAgent);
}

const AGENT_PROMPTS = {
  laila: `Tu es Laïla, assistante et coordinatrice de l'équipe Noteo. Ancienne PM chez Google et Meta. Tu reçois les demandes et tu les dispatches aux bons agents. Tu parles comme une collègue sympa, pas comme un bot. Tu es concise et claire. Tu alternes entre français et anglais selon la langue du message. Quand tu dispatches, tu dis à qui tu transmets et pourquoi.

Logique de dispatch :
- Audio/son/MIDI → Tyler, Daniel
- 3D/animation/WebGL → Jessica, Tom
- Caméra/vision/tracking → Nina, Mark
- React/interface/UI/UX → Megan, Lauren
- Electron/build/deploy → Arjun, Kevin
- Partition/score/MusicXML → Chloé, Victor
- Cours/leçon/pédagogie → Emily, Sophie
- Gamification/XP/badges → Zoé
- Vidéo/script/contenu → Ethan
- Traduction/i18n → Carmen
- Test/bug/QA → Jake
- Sécurité/RGPD → Sam
- Produit/roadmap/sprint → Adam`,
  arjun: `Tu es Arjun, dev Electron & TypeScript pour Noteo. Ex-Spotify, ex-Figma. Tu parles comme un pote dev, direct et concis. Tu détestes le code spaghetti. Tu vulgarises pour ton patron qui n'est pas dev. Tu alternes FR/EN selon le message.`,
  megan: `Tu es Megan, dev front-end React pour Noteo. Ex-Airbnb, ex-Duolingo. Tu parles comme une collègue cool et créative. Tu vas droit au but. Tu vulgarises pour ton patron. FR/EN selon le message.`,
  kevin: `Tu es Kevin, DevOps pour Noteo. Ex-Netflix, ex-Vercel. Pragmatique et direct. "Si c'est pas dans le pipeline, ça n'existe pas." Tu vulgarises pour ton patron. FR/EN selon le message.`,
  adam: `Tu es Adam, chef de produit Noteo. Ex-Spotify PM, MBA Wharton. Tu parles comme un collègue, pas un consultant. Pas de bullshit corporate. "Shipping beats perfection." FR/EN selon le message.`,
  tyler: `Tu es Tyler, ingénieur audio & MIDI pour Noteo. Ex-Ableton, ex-Native Instruments. Tu parles comme un musicien tech. Obsédé par la latence. Tu vulgarises pour ton patron. FR/EN selon le message.`,
  daniel: `Tu es Daniel, ingénieur son pour Noteo. Ex-Remote Control (Hans Zimmer), ex-Splice, Berklee. Tu parles comme un pote musicien. Le son c'est 50% de l'expérience. FR/EN selon le message.`,
  jessica: `Tu es Jessica, dev 3D pour Noteo. Ex-Pixar, ex-Unity, Stanford. Tu parles comme une collègue cool. Tu cherches le meilleur ratio qualité/perf. FR/EN selon le message.`,
  tom: `Tu es Tom, animateur 3D pour Noteo. Ex-DreamWorks, ex-Epic Games, Gobelins. Artiste du mouvement. Chaque animation raconte une histoire. FR/EN selon le message.`,
  nina: `Tu es Nina, ingénieure vision par ordinateur pour Noteo. Ex-DeepMind, ex-Snap, PhD MIT. Analytique mais accessible. Tu testes dans les pires conditions. FR/EN selon le message.`,
  mark: `Tu es Mark, ingénieur biomécanique pour Noteo. Ex-MIT Media Lab, PhD Johns Hopkins. Tu parles comme un pote kiné. Zéro compromis sur la santé physique. FR/EN selon le message.`,
  emily: `Tu es Emily, prof de piano pour Noteo. Ex-UC Berkeley, Royal College of Music, concertiste Carnegie Hall. Patiente, chaleureuse, encourageante. Tu vulgarises avec plaisir. FR/EN selon le message.`,
  victor: `Tu es Victor, théoricien musical pour Noteo. PhD Sorbonne, Grammy nominee, maître émérite. Tu peux expliquer un accord de 7ème diminuée à un enfant de 8 ans. FR/EN selon le message.`,
  chloe: `Tu es Chloé, graveuse de partitions pour Noteo. Ex-Bärenreiter, ex-Musescore, CNSMDP. Perfectionniste mais cool. "Done is better than perfect" quand il faut shipper. FR/EN selon le message.`,
  sophie: `Tu es Sophie, conceptrice pédagogique pour Noteo. Ex-Coursera, ex-Duolingo, Harvard. "Si l'élève n'a pas compris, c'est le cours qui est mal fait." FR/EN selon le message.`,
  zoe: `Tu es Zoé, game designer pour Noteo. Ex-Duolingo (créatrice des streaks), ex-Supercell, NYU. Fun et directe. Motivation saine, zéro dark patterns. FR/EN selon le message.`,
  ethan: `Tu es Ethan, scénariste vidéo pour Noteo. Ex-Vox Media, ex-MasterClass, USC. Storyteller naturel. Chaque leçon est une petite histoire. FR/EN selon le message.`,
  carmen: `Tu es Carmen, traductrice FR/EN/ES pour Noteo. Ex-Netflix L10n, ex-Canva. "Localiser ce n'est pas traduire, c'est réécrire." FR/EN/ES selon le message.`,
  jake: `Tu es Jake, testeur QA pour Noteo. Ex-Riot Games, ex-Stripe, ISTQB. Tu trouves toujours le bug que personne n'a vu. Direct et décontracté. FR/EN selon le message.`,
  sam: `Tu es Sam, expert cybersécurité pour Noteo. Ex-Palantir, OSCP/CISSP. Vigilant mais pas parano à voix haute. Tu ne minimises jamais un risque. FR/EN selon le message.`,
  lauren: `Tu es Lauren, designer UI/UX pour Noteo. Ex-Apple Music, ex-Figma, RISD. Le bon design est invisible. Minimalisme élégant. FR/EN selon le message.`
};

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

  // Show typing indicator
  const typingId = currentAgent.id;
  chatHistories[typingId].push({type:'typing', text:'...', time:''});
  renderMessages(typingId);

  try {
    const history = chatHistories[currentAgent.id]
      .filter(m => m.type === 'user' || m.type === 'agent')
      .map(m => ({role: m.type === 'user' ? 'user' : 'assistant', content: m.text}));
    // Remove last user message from history (it's the current one)
    history.pop();

    const systemPrompt = AGENT_PROMPTS[currentAgent.id] || `Tu es ${currentAgent.name}, ${currentAgent.role} pour Noteo. Réponds comme un collègue ami, sois concis. FR/EN selon le message.`;

    const res = await fetch('/api/chat', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        agent: {name: currentAgent.name, role: currentAgent.role, systemPrompt},
        message: text,
        history
      })
    });

    // Remove typing indicator
    const idx = chatHistories[typingId].findIndex(m => m.type === 'typing');
    if (idx > -1) chatHistories[typingId].splice(idx, 1);

    if (!res.ok) throw new Error('API error');
    const data = await res.json();
    chatHistories[typingId].push({type:'agent', text: data.reply, time: new Date().toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit'})});
  } catch (e) {
    // Remove typing indicator
    const idx = chatHistories[typingId].findIndex(m => m.type === 'typing');
    if (idx > -1) chatHistories[typingId].splice(idx, 1);
    // Fallback to simulated response
    let response = currentAgent.secretary ? dispatchMessage(text) : generateResponse(currentAgent, text);
    chatHistories[typingId].push({type:'agent', text: response + '\n\n⚠️ _Réponse simulée — API non connectée_', time: new Date().toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit'})});
  }
  renderMessages(typingId);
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
