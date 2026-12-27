// ============================================================
// MAQUETTES : un agent dessine un écran, le patron le voit dans leur conversation et peut l'essayer.
// 1. L'agent répond tout de suite, avec une balise <maquette> qui décrit ce qu'il va montrer.
// 2. Un deuxième appel au modèle dessine la page, avec le vrai thème et les vraies images de Noteo.
// La page tourne dans un cadre fermé : elle ne peut ni lire le site, ni envoyer quoi que ce soit.
// Le patron peut la retoucher lui-même : voir edit.js.
// ============================================================

const NOTEO_SITE = 'https://project-noteo.vercel.app/'; // les images de Noteo
const SCREENS = { telephone: { w: 390, h: 844 }, ordinateur: { w: 1280, h: 800 } };

// === CE QUE L'AGENT ÉCRIT : <maquette titre="…" format="telephone">ce qu'elle montre</maquette> ===
function parseMockup(attrs, body) {
  const html = pageIn(body); // il a dessiné la page tout de suite : pas besoin d'un deuxième appel
  return { title: readAttr(attrs, 'titre') || 'Maquette', format: /t[eé]l|phone|mobile/i.test(readAttr(attrs, 'format')) ? 'telephone' : 'ordinateur', brief: html ? '' : body.trim(), html };
}
const pageIn = text => /<!doctype html[\s\S]*<\/html>|<html\b[\s\S]*<\/html>/i.exec(text)?.[0] || '';

// La dernière maquette de cette conversation, avant le message donné : dessinée par l'agent, retouchée ou transférée par le patron,
// ou celle que le patron vient de citer. Un nouveau sujet repart de zéro.
function lastMockup(id, before) {
  const list = chats[id] || [], end = before ? list.indexOf(before) : list.length;
  const part = list.slice(0, end), last = part.slice(part.findLastIndex(m => m.topic) + 1).findLast(m => m.mockup?.html || quotedMockup(m));
  return last?.mockup?.html ? last : last && quotedMockup(last);
}
const titleOf = m => (m.from === BOSS && m.mockup.notes ? `Votre version : ${m.mockup.title}` : m.mockup.title);

let theme = null; // le vrai fichier theme.css de Noteo, lu une fois par visite
const noteoTheme = () => theme ||= fetch(`${REPO_RAW}HEAD/src/ui/theme.css`).then(res => (res.ok ? res.text() : '')).catch(() => '').then(css => { if (!css) theme = null; return css; });

// === DESSINER ===
const drawing = {}; // dessins en cours par agent
async function drawMockup(id, m) {
  const k = m.mockup, old = lastMockup(id, m)?.mockup;
  Object.assign(k, { state: 'dessin', why: '' });
  m.by = DEVICE;
  save(id, m);
  drawing[id] = (drawing[id] || 0) + 1;
  setWorking(id, 1);
  try {
    const css = await noteoTheme(); // rangé à la fin, avec le dessin : avant, la synchro pourrait l'effacer
    let request = null;
    if (!k.html) {
      const files = (k.files || []).map(id => everyFile().get(id)).filter(f => f && ['image', 'pdf', 'video'].includes(f.kind)); // l'image dont le patron veut s'inspirer
      const messages = await withFiles([{ role: 'user', content: mockupRequest(k, old), files }], { images: 6 });
      request = { model: SONNET, system: mockupPrompt(id, css, Boolean(old)), messages, think: false, long: true };
      for (let attempt = 1; !k.html; attempt++) {
        const raw = await askModel(request, { onText: () => {} });
        const { html, why } = readMockup(raw, old);
        if (!html && attempt > 1) throw new Error(why);
        if (html) k.html = html;
        else messages.push({ role: 'assistant', content: raw.slice(0, 2000) }, { role: 'user', content: `[Application] Ta réponse n'est pas utilisable : ${why}. Écris la page complète, plus courte, de <!DOCTYPE html> à </html>.` });
      }
    }
    const trouble = await mockupTrouble(k, css);
    if (trouble && request) { // elle a une erreur : il la répare avant de la montrer
      const { html } = readMockup(await askModel({ ...request, messages: [...request.messages, { role: 'assistant', content: k.html }, { role: 'user', content: `[Application] J'ai ouvert ta page : elle a une erreur, « ${trouble} ». Corrige-la sans rien changer d'autre. N'écris que les passages à remplacer, avec <avant> et <apres>, ou la page complète.` }] }, { onText: () => {} }), { html: k.html });
      if (html && !await mockupTrouble({ ...k, html }, css)) k.html = html;
    }
    Object.assign(k, { state: 'prete', css });
  } catch (e) { Object.assign(k, { state: 'ratee', why: e.message }); }
  if (chats[id].includes(m)) save(id, m); // effacée entre-temps ? alors elle ne revient pas
  drawing[id]--;
  setWorking(id, -1);
  if (!chats[id].includes(m)) return;
  const text = k.state === 'prete' ? `La maquette est prête : ${k.title}.` : `La maquette n'a pas pu être dessinée : ${k.title}.`;
  roomHears(id, { text: k.state === 'prete' ? 'La maquette est prête, vous pouvez la voir dans notre conversation.' : text });
  notifyBoss(id, text, k.state === 'prete' ? `${nameOf(id)} vous montre une maquette` : 'Problème technique');
}

// Ouvre la maquette dans un cadre invisible, le temps de voir si son script s'arrête. Renvoie l'erreur, ou rien.
const mockupTrouble = (k, css) => new Promise(resolve => {
  const frame = mockupFrame({ key: 'essai', mockup: { ...k, css } }), { w, h } = SCREENS[k.format];
  const end = trouble => { removeEventListener('message', hear); clearTimeout(late); frame.remove(); resolve(trouble); };
  const hear = e => { if (e.source === frame.contentWindow && typeof e.data?.maquette === 'string') end(e.data.maquette); };
  const late = setTimeout(() => end(''), 2500);
  frame.tabIndex = -1;
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = `position:fixed;left:0;top:0;width:${w}px;height:${h}px;opacity:0;pointer-events:none;z-index:-1;border:0`;
  addEventListener('message', hear);
  document.body.append(frame);
});

function mockupRequest(k, old) {
  const { w, h } = SCREENS[k.format];
  return [
    k.ask && `LA DEMANDE DU PATRON\n« ${k.ask} »`,
    `CE QUE TU VAS MONTRER\n${k.title}\n${k.brief}`,
    `L'ÉCRAN\n${k.format === 'telephone' ? 'Un téléphone' : 'Un ordinateur'}, ${w} sur ${h} pixels.`,
    old && `${old.notes ? 'LA MAQUETTE ACTUELLE, RETOUCHÉE PAR LE PATRON' : 'TA MAQUETTE ACTUELLE'} : « ${old.title} »${old.trouble ? `\nElle a une erreur : ${old.trouble}` : ''}${old.notes ? `\nCe qu'il a placé ou changé lui-même :\n${old.notes}\nGarde ces choix exactement, sauf s'il te demande autre chose. Dans la page, ils sont dans les styles après --retouche:1${/data-retouches/.test(old.html) ? ', et dans le script data-retouches pour ce que ton script crée : garde-le aussi' : ''}.` : ''}\n${old.html}`,
    `Réponds maintenant par la page elle-même, de <!DOCTYPE html> à </html>${old ? ', ou par les seuls passages qui changent' : ''}. Pas de phrase avant, pas d'annonce : tu n'auras pas d'autre tour pour l'écrire.`
  ].filter(Boolean).join('\n\n');
}

// Ce que l'agent sait de sa maquette, à sa prochaine réponse.
const mockupNews = k => `[Application] Ta maquette « ${k.title} » ${k.state === 'prete' ? 'est affichée dans la conversation, le patron peut la voir et l\'essayer.' : k.state === 'dessin' ? 'se dessine en ce moment.' : "n'a pas pu être dessinée : le patron ne l'a pas vue."}`;

// La page complète, ou seulement les passages qui changent dans la maquette actuelle.
function readMockup(raw, old) {
  let html = pageIn(raw);
  if (html) return { html };
  const pairs = old ? [...raw.matchAll(/<avant>([\s\S]*?)<\/avant>\s*<apr[eè]s>([\s\S]*?)<\/apr[eè]s>/gi)] : [];
  if (!pairs.length) return { why: /<html|<!doctype/i.test(raw) ? 'la page est coupée avant la fin, elle est trop longue' : "il n'y a pas de page HTML" };
  html = old.html;
  for (const [, before, after] of pairs) {
    const parts = html.split(inner(before));
    if (!inner(before) || parts.length !== 2) return { why: `ce passage n'existe pas une seule fois dans ta maquette : ${inner(before).slice(0, 120)}` };
    html = parts.join(inner(after));
  }
  return { html };
}

// === LE CADRE FERMÉ ===
// Sans « allow-same-origin », la page n'a accès à rien du site : ni messages, ni mot de passe, ni code de synchro.
// Aucun appel au réseau. Les liens ne mènent nulle part, sauf à l'intérieur de la page. Une erreur est signalée au site.
const FRAME_RULES = `default-src 'none'; img-src data: blob: ${NOTEO_SITE}; media-src data: blob: ${NOTEO_SITE}; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src data: https://fonts.gstatic.com; script-src 'unsafe-inline' https://cdn.jsdelivr.net; form-action 'none'`;
const FRAME_SCRIPT = `addEventListener('error',e=>{if(e.target!==window&&e.target.tagName==='IMG')e.target.style.visibility='hidden';else if(e.message)parent.postMessage({maquette:String(e.message).slice(0,200)},'*')},true);
addEventListener('click',e=>{const a=e.target.closest&&e.target.closest('a');if(!a)return;e.preventDefault();const to=a.getAttribute('href')||'';if(to[0]==='#'&&to[1]){const el=document.getElementById(to.slice(1));if(el)el.scrollIntoView({behavior:'smooth'})}},true);
addEventListener('keydown',e=>{if(e.key==='Escape')parent.postMessage({fermer:true},'*')})`;

// Un vrai piano, prêt pour toutes les maquettes : <div data-piano="C4-C5"></div> (mode d'emploi dans mockupPrompt).
// Cette fonction n'est pas appelée ici : son texte est recopié dans la page de la maquette.
const PIANO_CSS = `:where([data-piano]){display:block;height:160px}[data-piano]{position:relative;touch-action:none;user-select:none;-webkit-user-select:none}
[data-piano] i{position:absolute;top:0;bottom:0;box-sizing:border-box;background:#fff;border:1px solid #cfcbe3;border-radius:0 0 8px 8px;cursor:pointer}
[data-piano] i.black{bottom:38%;background:#211c3a;border-color:#211c3a;border-radius:0 0 6px 6px;z-index:1}
[data-piano] i.on{background:var(--orange,#FF9A1F);border-color:var(--orange,#FF9A1F)}
[data-piano] b{position:absolute;left:0;right:0;bottom:7px;text-align:center;font:600 11px/1 system-ui,sans-serif;color:#8d89a8}[data-piano] i.black b,[data-piano] i.on b{color:#fff}`;
function pianoKit() {
  // data-lettres : rien par défaut, « do » (Do Ré Mi), « c » (C D E) ou « clavier » (les touches de l'ordinateur).
  const LETTERS = 'awsedftgyhujkolp', NAMES = { do: ['Do', '', 'Ré', '', 'Mi', 'Fa', '', 'Sol', '', 'La', '', 'Si'], c: ['C', '', 'D', '', 'E', 'F', '', 'G', '', 'A', '', 'B'] }, ROOTS = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }, isBlack = n => [1, 3, 6, 8, 10].includes(n % 12);
  const toMidi = name => { const m = /([A-G])(#?)(\d)/.exec(name) || ['', 'C', '', '4']; return ROOTS[m[1]] + (m[2] ? 1 : 0) + 12 * (Number(m[3]) + 1); };
  const held = new Set(), touches = new Map();
  let shown = [], recent = [], sound;
  const paint = () => { for (const key of document.querySelectorAll('[data-piano] i')) key.classList.toggle('on', held.has(+key.dataset.midi) || shown.includes(+key.dataset.midi)); };
  const ring = n => {
    try {
      sound ||= new AudioContext();
      const t = sound.currentTime, out = sound.createGain(), f = 440 * 2 ** ((n - 69) / 12);
      out.gain.setValueAtTime(0.0001, t); out.gain.exponentialRampToValueAtTime(0.22, t + 0.008); out.gain.exponentialRampToValueAtTime(0.0001, t + 1.6);
      out.connect(sound.destination);
      for (const [k, level] of [[1, 1], [2, 0.35], [3, 0.15]]) { const o = sound.createOscillator(), g = sound.createGain(); o.frequency.value = f * k; g.gain.value = level; o.connect(g).connect(out); o.start(t); o.stop(t + 1.7); }
    } catch { /* pas de son : le clavier marche quand même */ }
  };
  const press = n => {
    if (held.has(n)) return;
    held.add(n);
    const t = performance.now();
    recent = [...recent.filter(r => r.n !== n && t - r.t < 2000), { n, t }];
    ring(n); paint();
    document.dispatchEvent(new CustomEvent('note', { detail: { midi: n, notes: recent.map(r => r.n).sort((a, b) => a - b) } }));
  };
  const release = n => { if (held.delete(n)) paint(); };
  const draw = el => {
    const [a, b] = (el.dataset.piano || 'C4-C5').split('-').map(toMidi), notes = Array.from({ length: Math.max(1, (b || a + 12) - a + 1) }, (_, i) => a + i), w = 100 / notes.filter(n => !isBlack(n)).length;
    let white = 0;
    el.replaceChildren(...notes.map(n => {
      const key = document.createElement('i'), black = isBlack(n);
      key.dataset.midi = n;
      key.className = black ? 'black' : '';
      key.style.left = `${black ? white * w - w * 0.31 : white * w}%`;
      key.style.width = `${black ? w * 0.62 : w}%`;
      if (!black) white++;
      const kind = el.dataset.lettres, word = NAMES[kind]?.[n % 12] || (kind === 'clavier' && matchMedia('(hover: hover)').matches && LETTERS[n - 60]?.toUpperCase());
      if (word) key.append(Object.assign(document.createElement('b'), { textContent: word }));
      return key;
    }));
    el.drawn = `${el.dataset.piano}|${el.dataset.lettres}`;
  };
  const look = () => { for (const el of document.querySelectorAll('[data-piano]')) if (el.drawn !== `${el.dataset.piano}|${el.dataset.lettres}` || !el.querySelector('i')) draw(el); };
  new MutationObserver(look).observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-piano', 'data-lettres'] });
  const keyAt = e => document.elementFromPoint(e.clientX, e.clientY)?.closest?.('[data-piano] i');
  const move = e => {
    if (!touches.has(e.pointerId)) return;
    const key = keyAt(e), n = key ? +key.dataset.midi : null, before = touches.get(e.pointerId);
    if (n === before) return;
    release(before); touches.set(e.pointerId, n);
    if (n !== null) press(n);
  };
  document.addEventListener('pointerdown', e => { if (e.target.closest?.('[data-piano]')) { e.preventDefault(); touches.set(e.pointerId, null); move(e); } });
  document.addEventListener('pointermove', move);
  for (const end of ['pointerup', 'pointercancel']) document.addEventListener(end, e => { release(touches.get(e.pointerId)); touches.delete(e.pointerId); });
  const noteOf = e => (document.querySelector('[data-piano]') && !e.ctrlKey && !e.metaKey && !e.altKey && !/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) ? 60 + LETTERS.indexOf(e.key.toLowerCase()) : 59);
  document.addEventListener('keydown', e => { const n = noteOf(e); if (n >= 60 && e.key.length === 1 && !e.repeat) press(n); });
  document.addEventListener('keyup', e => release(noteOf(e)));
  window.piano = { show: list => { shown = [...(list || [])]; paint(); }, play: press, release };
}

// Une image du patron (src="joint/abc-logo.png") est mise dans la page au moment de l'afficher.
async function withJointImages(html) {
  for (const name of new Set(html.match(/joint\/[\w.-]+\w/g))) {
    try {
      const { f } = parseJoint(name), url = await (await readers()).dataUrl(new Blob([await bytesOf(f)], { type: f.type }), 1200);
      html = html.replaceAll(name, url);
    } catch { /* image absente : elle reste cachée */ }
  }
  return html;
}

// live : ouverte en grand, prête à être retouchée. editKit sert aussi aux pages déjà retouchées, pour ce que leur script crée.
function mockupFrame(m, live) {
  const frame = document.createElement('iframe'), { title } = m.mockup, html = live ? numbered(m.mockup.html) : m.mockup.html;
  const show = (page, css) => {
    let saved = [];
    try { saved = JSON.parse(/<script[^>]*data-retouches[^>]*>([\s\S]*?)<\/script>/.exec(page)?.[1] || '[]'); } catch { /* illisible : la page s'affiche sans les retouches de ce que son script crée */ }
    const kit = live || saved.length ? `<script>(${editKit})(${drawKit},${Boolean(live)},${JSON.stringify(saved).replace(/</g, '\\u003c')})</script>` : '';
    frame.srcdoc = `<!DOCTYPE html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${FRAME_RULES}"><meta name="viewport" content="width=device-width,initial-scale=1"><base href="${NOTEO_SITE}">${kit}<script>${FRAME_SCRIPT}</script><style>${css || ''}${PIANO_CSS}</style><script>(${pianoKit})()</script>${page.replace(/<!doctype[^>]*>/i, '')}`;
  };
  frame.setAttribute('sandbox', 'allow-scripts');
  frame.title = title;
  frame.dataset.frameOf = m.key;
  if (m.mockup.css && !/joint\/\w/.test(html)) show(html, m.mockup.css);
  else Promise.all([withJointImages(html), m.mockup.css || noteoTheme()]).then(([page, css]) => show(page, css));
  return frame;
}

window.addEventListener('message', e => {
  const frame = [...document.querySelectorAll('iframe[data-frame-of]')].find(f => f.contentWindow === e.source);
  if (frame && e.data?.fermer === true && frame.parentElement === byId('mockStage')) goBack(); // Échap, même quand on est dans la maquette
  if (!frame || typeof e.data?.maquette !== 'string' || (edit?.on && edit.frame === frame)) return; // pendant une retouche, son script est arrêté
  for (const [id, list] of Object.entries(chats)) {
    const m = list.find(x => x.key === frame.dataset.frameOf);
    if (!m || m.mockup.trouble) continue;
    m.mockup.trouble = e.data.maquette;
    save(id, m);
    refreshChat(id);
  }
});

// === DANS LA CONVERSATION ===
function renderMockup(id, m) {
  const k = m.mockup, title = `<strong>${esc(titleOf(m))}</strong>`, draft = draftSize(m);
  if (k.state === 'dessin') return `<div class="mockup drawing ${k.format}"><div class="mock-view"><span class="dots"><i></i><i></i><i></i></span></div><div class="mock-foot">${title}<span>${esc(nameOf(id))} dessine. Comptez une à deux minutes.</span></div></div>`;
  if (k.state !== 'prete') {
    return `<div class="mockup"><div class="mock-foot">${title}<span class="wrong">${k.state === 'coupee' ? 'Dessin interrompu par la fermeture de la page.' : `La maquette n'a pas pu être dessinée : ${esc(k.why)}.`}</span></div>
      <button type="button" data-mock-again="${m.key}">Réessayer</button></div>`;
  }
  return `<div class="mockup ${k.format}"><div class="mock-top"><div class="mock-foot">${title}<span>${draft ? 'Vos retouches ne sont pas encore envoyées.' : "Ouvrez-la en grand pour l'essayer."}</span></div>
    <button type="button" class="mock-edit" data-mock-edit="${m.key}">${svg(ICON.pencil)}${draft ? 'Continuer' : 'Modifier'}</button></div>
    <div class="mock-screen"><div class="mock-view" data-mock="${m.key}" data-of="${id}" aria-hidden="true"></div>
    <button type="button" class="mock-open" data-mock-open="${m.key}" aria-label="Ouvrir la maquette en grand : ${esc(k.title)}"></button></div>
    ${k.trouble ? `<span class="wrong">Une partie de cette maquette ne fonctionne pas.</span><button type="button" data-mock-fix="${m.key}">Demander à ${esc(nameOf(id))} de corriger</button>` : ''}</div>`;
}

// L'aperçu n'est chargé que lorsqu'il arrive à l'écran, puis il suit la largeur de la conversation.
const fitMockup = new ResizeObserver(list => {
  for (const { target } of list) target.style.setProperty('--z', target.clientWidth / SCREENS[target.dataset.format].w);
});
const seeMockup = new IntersectionObserver(list => {
  for (const { target, isIntersecting } of list) {
    if (!isIntersecting) continue;
    seeMockup.unobserve(target);
    const m = (chats[target.dataset.of] || []).find(x => x.key === target.dataset.mock);
    if (!m) continue;
    target.dataset.format = m.mockup.format;
    const frame = mockupFrame(m);
    frame.tabIndex = -1;
    target.append(frame);
    fitMockup.observe(target);
  }
}, { rootMargin: '300px' });
function showMockups(box) {
  for (const view of box.querySelectorAll('.mock-view[data-mock]:empty')) seeMockup.observe(view);
}

document.getElementById('chatMessages').addEventListener('click', e => {
  const el = e.target.closest('[data-mock-open],[data-mock-edit],[data-mock-again],[data-mock-fix]');
  if (!el) return;
  const id = currentAgent.id, { mockOpen, mockEdit, mockAgain, mockFix } = el.dataset, m = chats[id].find(x => x.key === (mockOpen || mockEdit || mockAgain || mockFix));
  if (mockOpen || mockEdit) openMockup(m, Boolean(mockEdit));
  else if (mockAgain) drawMockup(id, m);
  else bossSays(id, `Une partie de la maquette « ${m.mockup.title} » ne fonctionne pas. Corrigez-la, s'il vous plaît.`);
});

// === EN GRAND ===
let mockSize = 'ordinateur';
// Au téléphone, une maquette de téléphone prend tout l'écran. Sinon, elle garde ses proportions.
function fitStage() {
  const stage = byId('mockStage'), frame = stage.querySelector('iframe');
  if (!frame) return;
  const { w, h } = SCREENS[mockSize], sw = stage.clientWidth, sh = stage.clientHeight, on = Boolean(edit?.on);
  // Le menu de retouche prend de la place : la page garde la taille qu'elle a sans lui, en plus petit. Sinon tout s'y tasserait.
  const box = byId('mock'), typing = byId('editPanel').contains(document.activeElement) && document.activeElement.matches('input,textarea'); // le clavier du téléphone non plus ne la change pas
  if (edit && (!on || !typing)) edit.room = on && edit.room ? { ...edit.room, w: edit.room.w + box.clientWidth - edit.room.bw, h: edit.room.h + box.clientHeight - edit.room.bh, bw: box.clientWidth, bh: box.clientHeight } : { w: sw, h: sh, bw: box.clientWidth, bh: box.clientHeight };
  const full = on ? edit.room : { w: sw, h: sh };
  const fill = mockSize === 'telephone' ? full.w < 600 : full.w >= 1000, pw = fill ? full.w : w, ph = fill ? full.h : h;
  const z = fill && !on ? 1 : Math.min(1, sw / pw, sh / ph);
  Object.assign(frame.style, { width: `${pw}px`, height: `${ph}px`, transform: `translate(-50%,-50%) scale(${z})` });
  frame.classList.toggle('framed', !fill || z < 1);
  if (edit?.on) order('zoom', { k: 1 / z });
  for (const b of byId('mock').querySelectorAll('[data-size]')) b.setAttribute('aria-pressed', b.dataset.size === mockSize);
}
new ResizeObserver(fitStage).observe(byId('mockStage'));
byId('mock').addEventListener('click', e => {
  const size = e.target.closest('[data-size]')?.dataset.size;
  if (size) { mockSize = size; fitStage(); }
});
byId('mockClose').addEventListener('click', goBack);
byId('mock').addEventListener('cancel', e => { e.preventDefault(); goBack(); });
