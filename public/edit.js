// ============================================================
// RETOUCHER UN VISUEL : le patron ouvre la maquette d'un agent, touche « Modifier », et déplace, agrandit, tourne,
// remplace ou enlève chaque élément. Il ajoute les icônes de Noteo, d'autres icônes, ou ses propres images.
// Puis il l'envoie : sa version arrive dans la conversation, et l'agent travaille à partir d'elle.
// Ici : le menu, l'import, l'écriture des retouches dans la page, et ce que l'agent en sait. Les gestes sont dans editkit.js.
// Tant qu'elles ne sont pas envoyées, les retouches sont gardées sur cet appareil : m.draft = { ops, page, imports }.
// ============================================================

let edit = null; // { id, m, frame, on, item, list, undo, redo, tab, open, swap, find } : la maquette ouverte en grand
const NOTEO_IMAGES = {
  'i-home': 'Accueil', 'i-learn': 'Leçons', 'i-games': 'Jeux', 'i-score': 'Partition', 'i-trophy': 'Trophée', 'i-user': 'Profil', 'i-bell': 'Cloche', 'i-back': 'Retour', 'i-x': 'Fermer',
  'i-check': 'Valider', 'i-play': 'Lecture', 'i-pause': 'Pause', 'i-volume': 'Son', 'i-mic': 'Micro', 'i-head': 'Casque', 'i-note': 'Note', 'i-midi': 'Prise MIDI', 'i-metro': 'Métronome', 'i-pedal': 'Pédale',
  'i-clock': 'Horloge', 'i-lock': 'Cadenas', 'i-plus': 'Plus', 'i-upload': 'Importer', 'i-sliders': 'Réglages', 'i-globe': 'Langue', 'i-moon': 'Lune', 'i-warm': 'Soleil', 'i-info': 'Information',
  'flame-g': 'Flamme', 'gem-g': 'Gemme', 'heart-g': 'Cœur', 'star-g': 'Étoile blanche', 'check-g': 'Coche', 'lock-g': 'Cadenas gris',
  'noto-g': 'Noto', 'mascot-happy': 'Noto content', 'mascot-think': 'Noto réfléchit', 'mascot-sleepy': 'Noto dort', 'cheer-g': 'Noto fête', 'oops-g': 'Noto gêné',
  'rank-1': 'Médaille 1', 'rank-2': 'Médaille 2', 'rank-3': 'Médaille 3', 'rank-4': 'Médaille 4', 'rank-5': 'Médaille 5', 'rank-6': 'Médaille 6', 'rank-7': 'Médaille 7',
  'g-bubbles': 'Jeu des bulles', 'g-crossing': 'Jeu de la route', 'g-memory': 'Jeu de mémoire', 'g-runner': 'Jeu de course', 'g-scale': 'Jeu des gammes'
};
const fileName = src => (/([^/]+?)(?:\.\w+)?$/.exec(src || '')?.[1] || '');
const iconName = src => NOTEO_IMAGES[fileName(src)] || (/^[a-z0-9]{3}-/.test(src || '') ? parseJoint(`joint/${src}`).f?.name : '') || '';
const order = (what, more) => edit?.frame.contentWindow?.postMessage({ retouche: what, ...more }, '*'); // le cadre fermé n'a pas d'adresse à lui
const zoomOf = frame => 1 / (Number(/scale\(([\d.]+)\)/.exec(frame.style.transform)?.[1]) || 1);

// === LA PAGE NUMÉROTÉE : chaque élément du code porte un numéro, le temps de la retouche ===
function sourceOf(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  return { doc, all: [...doc.body.querySelectorAll('*')] };
}
const pageText = doc => `<!DOCTYPE html>\n${doc.documentElement.outerHTML}`;
function numbered(html) {
  const { doc, all } = sourceOf(html);
  all.forEach((el, i) => {
    el.setAttribute('data-n', i + 1);
    const joint = el.localName === 'img' && /^joint\/(.+)/.exec(el.getAttribute('src') || '')?.[1];
    if (joint) el.setAttribute('data-nom', joint); // son vrai nom : à l'écran, l'adresse devient l'image elle-même
  });
  return pageText(doc);
}

// === ÉCRIRE LES RETOUCHES DANS LE CODE DE LA PAGE ===
const RETOUCH = '--retouche:1';
const withCss = (el, css) => {
  const all = [(el.getAttribute('style') || '').split(RETOUCH)[0].replace(/[;\s]*$/, ''), css].filter(Boolean).join(';');
  if (all) el.setAttribute('style', all); else el.removeAttribute('style');
};
function madeNode(doc, src, old) {
  const box = doc.createElement('div');
  box.innerHTML = src.svg ? `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${src.svg}</svg>` : '<img>';
  const el = box.firstElementChild;
  if (!src.svg) { el.setAttribute('src', src.src); el.setAttribute('alt', src.name || ''); }
  for (const a of ['class', 'id', 'aria-label']) if (old?.hasAttribute(a)) el.setAttribute(a, old.getAttribute(a));
  return el;
}
function bakePage(html, ops) {
  const { doc, all } = sourceOf(html), at = id => (id === 'body' ? doc.body : id[0] === 'n' ? all[id.slice(1) - 1] : null);
  const holder = doc.querySelector('script[data-retouches]');
  let rules = [];
  try { rules = JSON.parse(holder?.textContent || '[]'); } catch { /* illisible : on repart de zéro */ }
  const spots = new Map(all.map((el, i) => [`n${i + 1}`, el])); // l'élément, ou celui qui l'a remplacé
  for (const op of ops) {
    const { st, css, back, text0 } = op;
    let el = op.added ? madeNode(doc, st.src) : spots.get(op.id);
    if (!el) {
      if (op.id[0] === 'p') rules = [...rules.filter(r => r.path !== op.id.slice(1)), { path: op.id.slice(1), css, ...(st.src && { src: st.src }) }];
      continue;
    }
    if (st.src && !op.added && !back) {
      if (el.localName === 'img' && !st.src.svg) { el.setAttribute('src', st.src.src); el.removeAttribute('srcset'); if (st.src.name) el.setAttribute('alt', st.src.name); }
      else { const made = madeNode(doc, st.src, el); made.setAttribute('style', el.getAttribute('style') || ''); el.replaceWith(made); spots.set(op.id, made); el = made; }
    }
    if (st.text !== undefined && text0 !== undefined && !st.src) {
      const words = [...el.childNodes].filter(n => n.nodeType === 3 && n.data.trim());
      if (words.length === 1) words[0].data = st.text;
    }
    withCss(el, css);
    if (st.home) {
      const home = at(st.home.id) || doc.body;
      if (!op.added) { // sa place d'origine reste vide, pour que rien d'autre ne bouge
        const slot = el.cloneNode(true);
        for (const x of [slot, ...slot.querySelectorAll('*')]) x.removeAttribute('id');
        withCss(slot, 'visibility:hidden!important');
        slot.setAttribute('aria-hidden', 'true');
        el.before(slot);
      }
      if (st.home.rel && !/position\s*:/.test(home.getAttribute('style') || '')) home.setAttribute('style', [home.getAttribute('style'), 'position:relative'].filter(Boolean).join(';'));
      home.append(el);
      for (const [id, own] of st.home.kids || []) if (at(id)) withCss(at(id), `${RETOUCH};${own}`);
    }
  }
  holder?.remove();
  if (rules.length) {
    const script = doc.createElement('script');
    script.type = 'application/json';
    script.setAttribute('data-retouches', '');
    script.textContent = JSON.stringify(rules).replace(/</g, '\\u003c');
    doc.body.append(script);
  }
  return pageText(doc);
}

// === LES RACONTER À L'AGENT ===
const KINDS = { image: "l'image", bouton: 'le bouton', texte: 'le texte', bloc: 'le bloc', piano: 'le piano', dessin: 'le dessin' };
function noteOf(op, [w, h]) {
  const { kind, name, src0, st, by, at, added } = op, spot = at ? `, centre à ${Math.round(at.x / w * 100)} % de la largeur et ${Math.round(at.y / h * 100)} % de la hauteur, ${at.w} × ${at.h} px` : '';
  const pic = s => (s.svg ? `une icône SVG « ${s.name} », dessinée dans la page` : `${s.src}${/^joint\//.test(s.src) ? ' (image du patron)' : ''}`);
  const e = kind === 'image' ? 'e' : ''; // l'image, l'icône
  if (added) return `- Ajouté : ${pic(st.src)}${st.r ? `, tourné de ${Math.round(st.r)}°` : ''}${spot}`;
  const who = `${kind === 'image' && !src0 ? "l'icône" : KINDS[kind] || "l'élément"}${src0 && !src0.startsWith('data:') ? ` ${/^[a-z0-9]{3}-.+\.\w+$/.test(src0) ? 'joint/' : ''}${src0}` : ''}${name ? `${kind === 'image' && !/^\p{Extended_Pictographic}/u.test(name) ? ', près de' : ''} « ${name} »` : ''}`;
  if (st.hide) return `- Enlevé : ${who}`;
  const what = [
    st.src && `${kind === 'image' ? 'remplacée' : 'son icône est remplacée'} par ${pic(st.src)}`,
    st.text !== undefined && `texte changé en « ${st.text.trim()} »`,
    (by.x || by.y) && `déplacé${e} de ${[by.x && `${Math.abs(by.x)} px vers la ${by.x > 0 ? 'droite' : 'gauche'}`, by.y && `${Math.abs(by.y)} px vers le ${by.y > 0 ? 'bas' : 'haut'}`].filter(Boolean).join(' et ')}`,
    by.s !== 1 && `mis${e} à ${Math.round(by.s * 100)} % de sa taille`,
    by.r && `tourné${e} de ${by.r}°`
  ].filter(Boolean);
  return `- ${who.charAt(0).toUpperCase()}${who.slice(1)} : ${what.join(', ')}${by.x || by.y || by.s !== 1 ? spot : ''}`;
}
const editNews = m => `[Application] Le patron a retouché lui-même la maquette « ${m.mockup.title} ». Sa version s'affiche dans la conversation et remplace la tienne. Ce qu'il a changé, sur un écran de ${m.mockup.page.join(' × ')} px :\n${m.mockup.notes}\nGarde exactement ses choix : places, tailles, images et textes. Pour relire sa page : <lire>maquette</lire>. Cette liste est pour toi : ne lui récite ni mesures ni noms de fichiers.${m.text ? '' : " Il n'a rien écrit avec : dis-lui en une phrase que vous partez de sa version, en le vouvoyant, et demande-lui s'il la veut dans Noteo. Ne change pas le code avant sa réponse."}`;

// === LE BROUILLON ===
let draftTimer = 0;
function keepRetouches() { // sans la synchro : il ne concerne que cet appareil
  clearTimeout(draftTimer);
  const { id, m } = edit || {};
  if (m && chats[id]?.includes(m)) writeMemory(store => store.put({ ...m, agent: id }));
}
const draftSize = m => m.draft?.ops.length || 0;
const usedImports = (m, ops) => { const text = JSON.stringify(ops); return (m.draft?.imports || []).filter(f => text.includes(nickOf(f))); };

// === LE MENU ===
const ICON = {
  pencil: '<path d="M4 20l1-4.5L16.5 4 20 7.5 8.5 19zM14 6.5l3.5 3.5"/>', undo: '<path d="M9 14L4.5 9.5 9 5M5 9.5h9a5.5 5.5 0 0 1 0 11h-3"/>', redo: '<path d="M15 14l4.5-4.5L15 5M19 9.5h-9a5.5 5.5 0 0 0 0 11h3"/>',
  swap: '<path d="M7 4L3.5 7.5 7 11M4 7.5h13M17 13l3.5 3.5L17 20M20 16.5H7"/>', text: '<path d="M5 7V5h14v2M12 5v14M9 19h6"/>', less: '<path d="M5 12h14"/>', more: '<path d="M12 5v14M5 12h14"/>',
  left: '<path d="M4 12a8 8 0 1 0 2.6-5.9L4 8.5M4 4v4.5h4.5"/>', right: '<path d="M20 12a8 8 0 1 1-2.6-5.9L20 8.5M20 4v4.5h-4.5"/>', middle: '<path d="M12 3v18M6 8h12v8H6z"/>',
  around: '<path d="M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16M9 9h6v6H9z"/>', bin: '<path d="M5 7h14M10 7V4.5h4V7M7 7l1 13h8l1-13M10.5 11v5M13.5 11v5"/>',
  list: '<path d="M4 6h2M4 12h2M4 18h2M10 6h10M10 12h10M10 18h10"/>', picture: '<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><path d="M4 16l4.5-4.5L13 16l3-3 4.5 4.5"/><circle cx="15.5" cy="9.2" r="1.3"/>'
};
const tool = (what, icon, label, more = '') => `<button type="button" data-tool="${what}"${more}>${svg(ICON[icon])}<span>${label}</span></button>`;
const safeSrc = src => (/^data:image\//.test(src || '') || (src || '').startsWith(NOTEO_SITE) ? src : ''); // vient du cadre fermé : seulement une image
const callIt = x => { const known = x.kind === 'image' && iconName(x.file || x.src); return known || x.name || { image: 'Icône', bouton: 'Bouton', texte: 'Texte', bloc: 'Bloc', piano: 'Piano', dessin: 'Dessin' }[x.kind]; };

function paintEdit() {
  const on = Boolean(edit?.on), m = edit?.m;
  byId('mock').classList.toggle('editing', on);
  byId('mock').classList.toggle('sheet', Boolean(on && edit.open));
  byId('mockEdit').hidden = on;
  byId('mockEdit').querySelector('span').textContent = m && draftSize(m) ? 'Continuer' : 'Modifier';
  byId('editBar').hidden = !on;
  byId('editPanel').hidden = !on;
  byId('editSend').hidden = !m || !draftSize(m);
  if (!on) return;
  byId('editUndo').disabled = !edit.undo;
  byId('editRedo').disabled = !edit.redo;
  const { item, tab } = edit;
  byId('editTools').innerHTML = item ? `<div class="edit-who">${safeSrc(item.src) ? `<img src="${esc(safeSrc(item.src))}" alt="">` : ''}<strong>${esc(callIt(item))}</strong></div>
    <div class="edit-row">${item.swap ? tool('remplacer', 'swap', item.swap === 'icone' ? "Changer l'icône" : 'Remplacer') : ''}${item.text !== undefined ? tool('texte', 'text', 'Texte') : ''}${tool('petit', 'less', 'Plus petit')}${tool('grand', 'more', 'Plus grand')}${tool('gauche', 'left', 'Tourner à gauche')}${tool('droite', 'right', 'Tourner à droite')}${tool('centrer', 'middle', 'Centrer')}${item.deep ? tool('autour', 'around', 'Tout le bloc') : ''}${tool('enlever', 'bin', 'Enlever')}</div>`
    : `<p class="edit-hint">${PHONE || isNarrow() ? 'Touchez un élément, puis faites-le glisser.' : 'Cliquez sur un élément et faites-le glisser. Le coin bleu l\'agrandit, la poignée ronde le tourne.'}</p>`;
  for (const b of byId('editTabs').querySelectorAll('[data-tab]')) b.setAttribute('aria-pressed', b.dataset.tab === tab && (edit.open || !isNarrow()));
  paintSheet();
}

function paintSheet() {
  const { tab, item, list, swap, m } = edit, box = byId('editSheet'), key = JSON.stringify([tab, item?.id, swap, tab === 'ecran' && list?.length, tab === 'ajouter' && m.draft?.imports?.length, edit.busy]);
  if (edit.painted === key) return;
  edit.painted = key;
  if (tab === 'texte') {
    box.innerHTML = `<label class="field">Le nouveau texte<textarea id="editText" rows="3"></textarea></label><button type="button" class="primary" data-tab="ecran">C'est bon</button>`;
    byId('editText').value = item?.text || '';
    byId('editText').focus();
    byId('editText').select();
  } else if (tab === 'envoyer') {
    box.innerHTML = `<label class="field">Un mot pour ${esc(nameOf(edit.id))} (facultatif)<textarea id="editWords" rows="3" placeholder="Par exemple : mettez-le comme ça dans Noteo"></textarea></label><button type="button" class="primary" id="editGo">Envoyer ma version à ${esc(nameOf(edit.id))}</button>`;
    if (!PHONE) byId('editWords').focus();
  } else if (tab === 'ajouter') paintAdd(box);
  else {
    const groups = [['image', 'Icônes et images'], ['bouton', 'Boutons'], ['texte', 'Textes'], ['piano', 'Piano'], ['dessin', 'Dessins'], ['bloc', 'Blocs']];
    box.innerHTML = (list || []).length ? groups.map(([kind, title]) => {
      const some = list.filter(x => x.kind === kind);
      return !some.length ? '' : `<h3>${title}</h3><div class="${kind === 'image' ? 'icon-grid' : 'name-list'}">${some.map(x => `<button type="button" data-pick="${esc(x.id)}" aria-pressed="${x.id === item?.id}"${kind === 'image' ? ` title="${esc(callIt(x))}"` : ''}>${kind === 'image' ? `${safeSrc(x.src) ? `<img src="${esc(safeSrc(x.src))}" alt="">` : `<i>${esc(x.name)}</i>`}<span>${esc(iconName(x.file) || (x.own && safeSrc(x.src) ? x.name : '') || 'Icône')}</span>` : esc(callIt(x))}</button>`).join('')}</div>`;
    }).join('') + '<button type="button" class="quiet" data-tool="zero">Tout remettre comme avant</button>' : '<p class="hint">Rien à modifier sur cet écran.</p>';
  }
}

// === AJOUTER OU REMPLACER : ses images, celles de Noteo, d'autres icônes ===
let icons = null; // la bibliothèque, chargée la première fois
async function paintAdd(box) {
  const { swap, m, item } = edit, mine = myImages(m);
  const tile = (what, value, img, name) => `<button type="button" data-${what}="${esc(value)}" title="${esc(name)}">${img}<span>${esc(name)}</span></button>`;
  const known = noteoImages();
  box.innerHTML = `<p class="edit-note">${swap && item ? `Choisissez ce qui remplace « ${esc(callIt(item))} ».` : 'Choisissez ce que vous voulez ajouter. Vous le placerez ensuite où vous voulez.'}${swap ? ' <button type="button" class="plain" data-tab="ajouter" data-new>Plutôt ajouter</button>' : ''}</p>
    <button type="button" class="primary import" id="editImport">${svg(ICON.picture)}${edit.busy ? 'Lecture…' : 'Importer une image'}</button>${edit.wrong ? `<p class="wrong" role="alert">${esc(edit.wrong)}</p>` : ''}
    <label class="search small"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg><input type="search" id="editFind" placeholder="Chercher une icône" autocomplete="off" aria-label="Chercher une icône"></label>
    ${mine.length ? `<div data-group><h3>Vos images</h3><div class="icon-grid">${mine.map(f => tile('mine', f.id, `<img src="${f.thumb}" alt="">`, f.name)).join('')}</div></div>` : ''}
    <div data-group><h3>Les images de Noteo</h3><div class="icon-grid light">${known.map(([src, name]) => tile('noteo', src, `<img src="${NOTEO_SITE}${src}" alt="" loading="lazy">`, name)).join('')}</div></div>
    <div data-group id="moreIcons"><h3>D'autres icônes</h3><div class="icon-grid light"></div></div>`;
  box.querySelectorAll('.icon-grid.light img').forEach(img => img.addEventListener('error', () => img.closest('button').remove())); // image cassée dans Noteo
  byId('editFind').value = edit.find || '';
  try { icons ||= (await import('/icons.js')).ICONS; } catch { byId('moreIcons')?.remove(); return; }
  const more = byId('moreIcons')?.querySelector('.icon-grid');
  if (more) more.innerHTML = icons.map(([name, , shapes], i) => tile('icon', i, `<svg viewBox="0 0 24 24" fill="none" stroke="#3340A8" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${shapes}</svg>`, name)).join('');
  filterIcons();
}
// Les vraies images de Noteo, lues sur GitHub avec le reste. Sans elles, celles qu'on connaît.
function noteoImages() {
  const all = situation?.images?.length ? situation.images : Object.keys(NOTEO_IMAGES).map(n => `noteo/${n}.svg`), rank = Object.keys(NOTEO_IMAGES);
  return all.filter(src => !/^(videos|voices)\//.test(src)).map(src => [src, NOTEO_IMAGES[fileName(src)] || fileName(src).replace(/[-_]/g, ' '), rank.indexOf(fileName(src))])
    .sort((a, b) => (a[2] < 0 ? 999 : a[2]) - (b[2] < 0 ? 999 : b[2]));
}
const myImages = m => [...new Map([...(m.draft?.imports || []), ...(chats[edit.id] || []).flatMap(filesIn).reverse()].filter(f => f.kind === 'image' && f.thumb).map(f => [f.id, f])).values()].slice(0, 12);
const flat = s => plain(s).replace(/œ/g, 'oe'); // « coeur » trouve « Cœur »
function filterIcons() {
  const words = flat(byId('editFind')?.value || '').split(/\s+/).filter(Boolean);
  edit.find = byId('editFind')?.value;
  for (const group of byId('editSheet').querySelectorAll('[data-group]')) {
    let some = 0;
    for (const b of group.querySelectorAll('button')) {
      const about = flat(`${b.title} ${b.dataset.icon ? icons?.[b.dataset.icon]?.[1] : ''}`);
      b.hidden = !words.every(w => about.includes(w));
      if (!b.hidden) some++;
    }
    group.hidden = !some;
  }
}

function useImage(src) {
  order(edit.swap && edit.item ? 'remplacer' : 'ajouter', { src });
  Object.assign(edit, { open: false, swap: false, wrong: '', find: '' });
  if (!isNarrow()) edit.tab = 'ecran';
  setTimeout(() => order('liste'), 60);
  paintEdit();
}
async function jointUrl(f) { return (await readers()).dataUrl(new Blob([await bytesOf(f)], { type: f.type }), 1200); }
const srcOf = async f => ({ src: nickOf(f), url: await jointUrl(f), name: f.name.replace(/\.\w+$/, ''), w: f.w, h: f.h });

async function importImages(list) {
  if (!edit?.on || !list.length) return;
  const { m, id } = edit;
  Object.assign(edit, { tab: 'ajouter', busy: true, wrong: '' });
  paintEdit();
  let wrong = '', first = true;
  for (const file of list.slice(0, 8)) {
    try {
      const f = await takeFile(file);
      if (f.kind !== 'image') throw say('Seules les images peuvent aller dans un visuel : PNG, JPG, SVG, GIF ou WebP');
      (m.draft ||= { ops: [], imports: [] }).imports.push(f);
      if (edit?.m !== m) return;
      order(first && edit.swap && edit.item ? 'remplacer' : 'ajouter', { src: await srcOf(f) });
      first = false;
    } catch (e) { wrong = e.shown ? `${e.message.charAt(0).toUpperCase()}${e.message.slice(1)}.` : "Cette image n'a pas pu être lue."; }
  }
  if (edit?.m !== m || edit.id !== id) return;
  Object.assign(edit, { busy: false, wrong, painted: '', ...(!wrong && { open: false, swap: false }), ...(!wrong && !isNarrow() && { tab: 'ecran' }) });
  setTimeout(() => order('liste'), 60);
  paintEdit();
}
const imagePicker = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/*,.svg,.heic', multiple: true, id: 'imagePicker', hidden: true });
document.body.append(imagePicker);
imagePicker.addEventListener('change', () => { const list = [...imagePicker.files]; imagePicker.value = ''; importImages(list); });

// === OUVRIR, MODIFIER, ESSAYER, ENVOYER ===
function openMockup(m, editNow) {
  const id = Object.keys(chats).find(x => chats[x].includes(m));
  if (!id) return;
  byId('mockTitle').textContent = titleOf(m);
  const frame = mockupFrame(m, true);
  byId('mockStage').replaceChildren(frame);
  mockSize = m.mockup.format;
  edit = { id, m, frame, on: false, item: null, list: [], tab: 'ecran', open: false, swap: false, undo: 0, redo: 0 };
  openBox('mock', () => { keepRetouches(); edit = null; paintEdit(); byId('mockStage').replaceChildren(); refreshChat(id); });
  byId('mock').focus();
  const mine = edit;
  let ready = false;
  frame.addEventListener('load', async () => {
    if (ready || edit !== mine) return;
    ready = true;
    frame.focus(); // le clavier de l'ordinateur joue tout de suite
    if (draftSize(m)) {
      const urls = await Promise.all(usedImports(m, m.draft.ops).map(async f => [nickOf(f), await jointUrl(f)]));
      if (edit !== mine) return;
      order('restaure', { ops: m.draft.ops, urls });
    }
    if (editNow) startEdit();
  });
  paintEdit();
  fitStage();
}
function startEdit() {
  if (!edit) return;
  Object.assign(edit, { on: true, tab: 'ecran', open: false, painted: '' });
  readSituation(); // la liste des images de Noteo
  paintEdit();
  fitStage();
  order('commence', { k: zoomOf(edit.frame) });
}
function stopEdit() {
  if (!edit?.on) return;
  Object.assign(edit, { on: false, item: null });
  order('arrete');
  keepRetouches();
  paintEdit();
  fitStage();
  edit.frame.focus();
}
function sendEdit() {
  const { id, m } = edit, words = byId('editWords').value.trim(), ops = m.draft.ops, { title, format, css, page: was } = m.mockup, page = m.draft.page || was || [SCREENS[format].w, SCREENS[format].h];
  const imports = [...(m.mockup.imports || []), ...usedImports(m, ops)], html = bakePage(m.mockup.html, ops);
  const mockup = { title, format, html, css, state: 'prete', page, notes: ops.map(op => noteOf(op, page)).join('\n'), ...(imports.length && { imports: imports.filter(f => html.includes(nickOf(f))) }) };
  delete m.draft;
  keepRetouches();
  goBack();
  const box = byId('chatMessages');
  if (currentAgent?.id !== id) selectAgent(id);
  box.scrollTop = box.scrollHeight;
  bossSays(id, words, { mockup, ...(m !== lastMockup(id) && { quote: quoteOf(id, m) }) });
}

byId('mockEdit').innerHTML = `${svg(ICON.pencil)}<span>Modifier</span>`;
byId('editUndo').innerHTML = svg(ICON.undo);
byId('editRedo').innerHTML = svg(ICON.redo);
byId('mockEdit').addEventListener('click', startEdit);
byId('editUndo').addEventListener('click', () => order('annuler'));
byId('editRedo').addEventListener('click', () => order('retablir'));
byId('editTry').addEventListener('click', stopEdit);
byId('editSend').addEventListener('click', () => {
  if (!edit.on) startEdit();
  Object.assign(edit, { tab: 'envoyer', open: true });
  paintEdit();
});
byId('editPanel').addEventListener('click', async e => {
  const b = e.target.closest('button');
  if (!b || !edit) return;
  const { tool: what, tab, pick, mine, noteo, icon } = b.dataset;
  if (b.id === 'editImport') return imagePicker.click();
  if (b.id === 'editGo') return sendEdit();
  if (tab) {
    const again = edit.tab === tab && edit.open;
    Object.assign(edit, { tab, open: isNarrow() ? !again : true, swap: false, painted: '' });
    if (b.closest('#editSheet') && tab === 'ecran') edit.open = false;
    if (tab === 'ecran') order('liste');
    return paintEdit();
  }
  if (pick) { order('choisir', { id: pick }); edit.open = false; return paintEdit(); }
  if (mine) { const f = myImages(edit.m).find(x => x.id === mine); if (!f) return; if (!(edit.m.draft?.imports || []).includes(f)) (edit.m.draft ||= { ops: [], imports: [] }).imports.push(f); return useImage(await srcOf(f)); }
  if (noteo) return useImage({ src: noteo, name: b.title, w: b.querySelector('img').naturalWidth || 64, h: b.querySelector('img').naturalHeight || 64 });
  if (icon) return useImage({ svg: icons[icon][2], name: icons[icon][0] });
  if (what === 'remplacer') Object.assign(edit, { tab: 'ajouter', open: true, swap: true });
  else if (what === 'texte') Object.assign(edit, { tab: 'texte', open: true });
  else order(...({ petit: ['taille', { by: 1 / 1.1 }], grand: ['taille', { by: 1.1 }], gauche: ['tourner', { by: -15 }], droite: ['tourner', { by: 15 }] }[what] || [what]));
  if (what === 'zero') { edit.open = false; setTimeout(() => order('liste'), 60); }
  paintEdit();
});
byId('editPanel').addEventListener('input', e => {
  if (e.target.id === 'editFind') filterIcons();
  else if (e.target.id === 'editText') order('texte', { value: e.target.value });
});
byId('editPanel').addEventListener('change', e => { if (e.target.id === 'editText') order('texte', { value: e.target.value, done: true }); });

// Ce que la page raconte. Son contenu vient d'un cadre fermé : on ne s'en sert que comme texte, ou comme image.
window.addEventListener('message', e => {
  if (!edit || e.source !== edit.frame.contentWindow || typeof e.data?.retouche !== 'string') return;
  const { retouche, item, list, ops, undo, redo, page } = e.data;
  if (retouche === 'liste' && Array.isArray(list)) { edit.list = list; edit.painted = ''; }
  else if (retouche === 'choix') {
    if (edit.tab === 'texte' && item?.id !== edit.item?.id) Object.assign(edit, { tab: 'ecran', open: false });
    if (!item && edit.swap) edit.swap = false;
    edit.item = item;
  } else if (retouche === 'change' && Array.isArray(ops)) {
    const { m } = edit;
    Object.assign(edit, { undo, redo });
    m.draft = { ops, page, imports: m.draft?.imports || [] };
    if (!ops.length && !m.draft.imports.length) delete m.draft;
    clearTimeout(draftTimer);
    draftTimer = setTimeout(keepRetouches, 800);
  } else return;
  paintEdit();
});
document.addEventListener('visibilitychange', () => { if (document.hidden && edit) keepRetouches(); });
