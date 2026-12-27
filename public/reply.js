// ============================================================
// RÉPONDRE À UN MESSAGE PRÉCIS, comme sur WhatsApp : le patron choisit un message, un visuel ou une version,
// et il réapparaît au-dessus de ce qu'il écrit. L'agent sait de quoi il parle, et pour une maquette,
// il repart de celle-là, même s'il en a dessiné d'autres après (voir lastMockup dans mockups.js).
// Transférer : la même chose, vers un autre agent, avec le visuel et les fichiers.
// Dans le message du patron : quote: { key, of, from, time, text, what, title, number, moved }
//   of : la conversation où est l'original, what : 'maquette' ou 'version', moved : transféré d'une autre conversation
// ============================================================

const quotes = {}; // { idAgent : ce que le patron va citer dans son prochain message }
const canQuote = m => Boolean(m.from && !m.hidden && !m.pending);
const originalOf = q => (chats[q.of] || []).find(m => m.key === q.key);
const authorOf = q => (q.from === BOSS ? 'Vous' : nameOf(q.from));

function quoteOf(of, m, moved) {
  const text = m.text || (m.files ? filesText(m.files) : '');
  return {
    key: m.key, of, from: m.from, time: m.time, text: text.slice(0, moved ? 6000 : 400),
    ...(m.mockup && { what: 'maquette', title: m.mockup.title }),
    ...(m.change && { what: 'version', title: m.change.title, number: m.change.number }),
    ...(moved && { moved: true })
  };
}

// === LE MONTRER ===
function quoteBody(q) {
  const m = originalOf(q), photo = m?.files?.find(f => f.thumb);
  const seen = q.what === 'maquette' && m?.mockup?.state === 'prete' ? `<span class="mock-view ${m.mockup.format}" data-mock="${m.key}" data-of="${q.of}" aria-hidden="true"></span>`
    : photo ? `<img src="${photo.thumb}" alt="">` : '';
  const line = { maquette: `Visuel : ${q.title}`, version: `Version : ${q.title}` }[q.what] || excerpt(q.text, 160) || 'Message';
  return `<span class="quote-text"><strong>${esc(authorOf(q))}</strong><span>${esc(line)}</span></span>${seen}`;
}

const renderQuote = m => (!m.quote ? '' : `${m.quote.moved ? '<span class="who">Transféré</span>' : ''}<button type="button" class="quote" data-quote="${m.key}">${quoteBody(m.quote)}</button>`);

const messageTools = m => (!canQuote(m) ? '' : `<span class="msg-tools"><button type="button" data-reply="${m.key}" aria-label="Répondre à ce message" title="Répondre">${svg(GLYPHS.reply)}<span>Répondre</span></button><button type="button" data-forward="${m.key}" aria-label="Transférer ce message" title="Transférer">${svg(GLYPHS.forward)}<span>Transférer</span></button></span>`);

function paintQuote() {
  const box = byId('quoting'), q = quotes[currentAgent?.id];
  box.hidden = !q;
  box.innerHTML = q ? `<div class="quote">${quoteBody(q)}</div><button type="button" class="close" id="quoteDrop" aria-label="Ne plus citer ce message">${svg(GLYPHS.close)}</button>` : '';
  showMockups(box);
  resizeInput();
}
byId('quoting').addEventListener('click', e => {
  if (!e.target.closest('#quoteDrop')) return;
  delete quotes[currentAgent.id];
  paintQuote();
  chatInput.focus();
});

// === LE CHOISIR ===
function startReply(id, m) {
  quotes[id] = quoteOf(id, m);
  unpick();
  paintQuote();
  chatInput.focus();
}

function startForward(id, m) {
  unpick();
  byId('forwardPeople').innerHTML = AGENTS.filter(a => a.id !== id).map(a => `<button type="button" data-to="${a.id}">${getAvatar(a)}<span>${esc(a.name)}</span></button>`).join('');
  byId('forward').dataset.from = id;
  byId('forward').dataset.key = m.key;
  openBox('forward');
}
byId('forwardPeople').addEventListener('click', e => {
  const to = e.target.closest('[data-to]')?.dataset.to, { from, key } = byId('forward').dataset, m = (chats[from] || []).find(x => x.key === key);
  if (!to) return;
  byId('forward').close();
  freeLayer();
  if (!m) return;
  quotes[to] = quoteOf(from, m, true);
  selectAgent(to);
  chatInput.focus();
});
byId('forwardClose').addEventListener('click', goBack);
byId('forward').addEventListener('cancel', e => { e.preventDefault(); goBack(); });

// Ce qui part avec un message transféré : le visuel et les fichiers eux-mêmes, l'autre agent ne les a pas.
function movedParts(q) {
  const m = q?.moved && originalOf(q);
  if (!m) return {};
  const { title, format, html, css, state, by, files } = m.mockup || {};
  return {
    ...(m.files?.length && { files: m.files }),
    ...(state === 'prete' && { mockup: { title, format, html, css, state, ...(by && { by }), ...(files && { files }) } })
  };
}

const chatBox = byId('chatMessages');
const unpick = () => chatBox.querySelectorAll('.picked').forEach(el => el.classList.remove('picked'));
chatBox.addEventListener('click', e => {
  const el = e.target.closest('[data-reply],[data-forward],[data-quote]');
  if (el) {
    const { reply, forward, quote } = el.dataset, m = chats[currentAgent.id].find(x => x.key === (reply || forward || quote));
    if (quote) showOriginal(m.quote);
    else (reply ? startReply : startForward)(currentAgent.id, m);
    return;
  }
  // Au doigt, toucher un message montre « Répondre » et « Transférer ». À la souris, il suffit de passer dessus.
  const msg = e.target.closest('.msg'), again = msg?.classList.contains('picked');
  unpick();
  if (msg?.querySelector('.msg-tools') && !again && !e.target.closest('button,a,audio,video') && getSelection().isCollapsed) {
    msg.classList.add('picked');
    if (isNarrow()) msg.querySelector('.msg-tools').scrollIntoView({ block: 'nearest' });
  }
});

// Toucher la citation ramène au message d'origine.
function showOriginal(q) {
  if (q.of !== currentAgent.id) selectAgent(q.of);
  const list = chats[q.of] || [], at = list.findIndex(m => m.key === q.key);
  if (at < 0) return;
  if (list.length - at > (visible[q.of] || PAGE)) { visible[q.of] = list.length - at + 5; refreshChat(q.of); }
  const el = chatBox.querySelector(`[data-key="${q.key}"]`);
  if (!el) return;
  el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  el.classList.add('shown');
  setTimeout(() => el.classList.remove('shown'), 1600);
}

// Au doigt : glisser le message vers la droite pour y répondre.
let swipe = null;
chatBox.addEventListener('pointerdown', e => {
  const msg = e.pointerType === 'touch' && e.isPrimary && e.target.closest('.msg');
  swipe = msg && msg.querySelector('.msg-tools') ? { msg, x: e.clientX, y: e.clientY, by: 0, on: false } : null;
});
chatBox.addEventListener('pointermove', e => {
  if (!swipe) return;
  const dx = e.clientX - swipe.x, dy = Math.abs(e.clientY - swipe.y);
  if (!swipe.on) {
    if (dy > 14 || dx < -14) { swipe = null; return; }
    if (dx < 14 || dx < dy * 1.6) return;
    swipe.on = true;
    swipe.msg.classList.add('swiped');
  }
  const before = swipe.by;
  swipe.by = Math.max(0, Math.min(84, (dx - 14) * 0.8));
  swipe.msg.style.setProperty('--glisse', `${swipe.by}px`);
  if (before < 52 && swipe.by >= 52) navigator.vibrate?.(12);
});
for (const end of ['pointerup', 'pointercancel']) {
  chatBox.addEventListener(end, () => {
    const s = swipe;
    swipe = null;
    if (!s?.on) return;
    s.msg.classList.remove('swiped');
    s.msg.style.removeProperty('--glisse');
    chatBox.addEventListener('click', stopClick, { capture: true, once: true }); // glisser n'est pas toucher
    setTimeout(() => chatBox.removeEventListener('click', stopClick, { capture: true }), 80);
    const m = end === 'pointerup' && s.by >= 52 && chats[currentAgent.id].find(x => x.key === s.msg.dataset.key);
    if (m) startReply(currentAgent.id, m);
  });
}
const stopClick = e => { e.stopPropagation(); e.preventDefault(); };

// === CE QUE L'AGENT REÇOIT ===
// « [Message du patron, en réponse à ta maquette « Accueil » de 14:05] »
function aboutQuote(id, q) {
  const m = originalOf(q), at = q.time ? ` de ${q.time}` : '', mine = q.of === id && q.from === id;
  const whose = mine ? 'ta' : q.from === BOSS ? 'sa propre' : `la`, by = mine || q.from === BOSS ? '' : ` de ${nameOf(q.from)}`;
  const words = (m?.text || q.text || '').slice(0, q.moved ? 6000 : 1500);
  if (q.what === 'maquette') return `${whose} maquette « ${q.title} »${by}${at}. C'est cette maquette-là qu'il faut regarder et reprendre, pas une plus récente. Pour la relire : <lire>maquette</lire>`;
  if (q.what === 'version') return `${whose} version « ${q.title} »${q.number ? ` (n° ${q.number})` : ''}${by}${at}`;
  return `${mine ? 'ton message' : q.from === BOSS ? 'son propre message' : `un message de ${nameOf(q.from)}`}${at}${words ? ` : « ${words} »` : ''}`;
}
const quoteHead = (id, q) => (!q ? '' : q.moved ? `, qui te transfère ${aboutQuote(id, q)}` : `, en réponse à ${aboutQuote(id, q)}`);
// Un message cité avec une photo ou un fichier : l'agent le revoit.
const quotedFiles = q => (q && !q.moved && originalOf(q)?.files) || [];
// La maquette que ce message désigne, si c'en est une.
const quotedMockup = m => { const o = m.quote?.what === 'maquette' && originalOf(m.quote); return o?.mockup?.html ? o : null; };
