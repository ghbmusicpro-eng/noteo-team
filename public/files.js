// ============================================================
// LES FICHIERS DU PATRON : photos, PDF, documents, sons, vidéos, dossiers.
// Il les joint à un message et l'agent les reçoit pour de vrai : il voit les images et les pages, il lit les textes.
// Un son passe d'abord par un modèle qui entend, et l'agent reçoit par écrit ce qu'il y a dedans.
// Dans un message : files: [{ id, name, kind, size, thumb… }]. Le contenu est dans la base noteo-team-fichiers de ce navigateur,
// et passe d'un appareil à l'autre par la synchro, chiffré. Les agents appellent un fichier joint/abc-nom.pdf.
// Le détail de chaque format est dans readers.js, chargé au premier fichier.
// ============================================================

const FILE_MAX = 60000000;    // un fichier ou un dossier
const FILES_MAX = 20;         // par message
const SHARED_MAX = 30000000;  // un fichier copié sur les autres appareils
const SEND_MAX = 3400000;     // les images d'un même appel au modèle : Vercel refuse les demandes de plus de 4,5 Mo
const PART_SIZE = 3000000;    // un morceau de fichier dans le coffre
const readers = () => import('/readers.js');
const say = text => Object.assign(new Error(text), { shown: true }); // une erreur à montrer telle quelle

// === LE CONTENU, DANS CE NAVIGATEUR ===
let fileDb = null;
const here = new Set();       // fichiers dont ce navigateur a le contenu
const held = new Map();       // contenu gardé le temps de la visite, si le navigateur refuse d'enregistrer
const fileUrls = new Map();   // adresses pour afficher : id -> blob:

async function openFiles() {
  try {
    const ask = indexedDB.open('noteo-team-fichiers', 1);
    ask.onupgradeneeded = () => ask.result.createObjectStore('fichiers');
    fileDb = await dbResult(ask);
    (await dbResult(fileDb.transaction('fichiers').objectStore('fichiers').getAllKeys())).forEach(id => here.add(id));
  } catch { /* ce navigateur refuse d'enregistrer : les fichiers vivent le temps de la visite */ }
}

async function keepBytes(id, bytes) {
  try { await dbChange(fileDb, 'fichiers', s => s.put(bytes, id)); } catch { held.set(id, bytes); }
  here.add(id);
}

const fetching = new Map(); // fichiers en train d'arriver d'un autre appareil
async function bytesOf(f) {
  if (held.has(f.id)) return held.get(f.id);
  const bytes = here.has(f.id) && await dbResult(fileDb.transaction('fichiers').objectStore('fichiers').get(f.id));
  if (bytes) return bytes;
  if (!fetching.has(f.id)) fetching.set(f.id, fetchShared(f).finally(() => fetching.delete(f.id)));
  return fetching.get(f.id);
}
async function urlOf(f) {
  if (!fileUrls.has(f.id)) fileUrls.set(f.id, URL.createObjectURL(new Blob([await bytesOf(f)], { type: f.type || '' })));
  return fileUrls.get(f.id);
}

// Le même fichier peut être dans plusieurs conversations : transmis par Laïla, montré à un collègue, vu en réunion.
const filesIn = m => [...(m.files || []), ...(m.meeting?.log || []).flatMap(l => l.files || []), ...(m.mockup?.imports || [])]; // imports : ses images dans un visuel qu'il a retouché
const everyFile = () => new Map(Object.values(chats).flat().concat({ files: room?.log.flatMap(l => l.files || []) }).flatMap(m => [...(m.draft?.imports || []), ...filesIn(m)]).map(f => [f.id, f]));
function changeFile(id, change) {
  for (const [agent, list] of Object.entries(chats)) {
    for (const m of list) {
      const found = filesIn(m).filter(f => f.id === id);
      if (!found.length) continue;
      found.forEach(f => Object.assign(f, change));
      save(agent, m);
    }
  }
}

// === JOINDRE : le plateau au-dessus de la case de saisie ===
const trays = {}; // { idAgent ou 'salon' : [{ key, name, state: 'lecture' | 'pret' | 'refus', why, file, ready }] }
const trayOf = where => (trays[where] ||= []);
const whereNow = () => (room ? 'salon' : currentAgent?.id);

function addFiles(list, where = whereNow()) {
  if (!where) return;
  for (const item of list) {
    const tray = trayOf(where);
    if (tray.length >= FILES_MAX) { tray.at(-1).why = `${FILES_MAX} fichiers par message au maximum. Pour plus, envoyez un dossier.`; break; }
    const card = { key: Math.random().toString(36).slice(2), name: item.name, folder: Boolean(item.files), state: 'lecture' };
    card.ready = takeFile(item).then(
      file => { Object.assign(card, { file, name: file.name, state: 'pret' }); hearEarly(file); },
      e => Object.assign(card, { state: 'refus', why: e.shown ? `${e.message.charAt(0).toUpperCase()}${e.message.slice(1)}.` : 'Impossible de lire ce fichier.' })
    ).then(() => paintTray(where));
    tray.push(card);
  }
  paintTray(where);
}

// item : un fichier, ou un dossier { name, files: [{ path, blob }] }, qui devient un seul fichier zip.
async function takeFile(item) {
  const { inspect, zip } = await readers(), size = item.files ? item.files.reduce((n, x) => n + x.blob.size, 0) : item.size;
  if (item.files && !item.files.length) throw say('ce dossier est vide');
  if (!size) throw say('ce fichier est vide');
  if (size > FILE_MAX) throw say(`trop lourd : ${sizeText(size)}, et le maximum est de ${sizeText(FILE_MAX)}`);
  const { keep, name, ...about } = await inspect(item.files ? new File([await zip(item.files)], 'dossier.zip') : item);
  const id = Array.from({ length: 10 }, () => Math.floor(Math.random() * 36).toString(36)).join(''), bytes = await keep.arrayBuffer();
  await keepBytes(id, bytes);
  return { id, name: item.files ? item.name : name, size: bytes.byteLength, type: keep.type, ...about };
}

function paintTray(where = whereNow()) {
  if (where !== whereNow()) return;
  const box = byId(room ? 'roomTray' : 'tray'), tray = trayOf(where);
  box.hidden = !tray.length;
  box.innerHTML = tray.map(c => `<div class="held ${c.state}">${c.file?.thumb ? `<img src="${c.file.thumb}" alt="">` : `<span class="ext">${esc(badgeOf(c))}</span>`}
    <span class="held-text"><strong>${esc(c.name)}</strong><span${c.why ? ' role="alert"' : ''}>${esc(c.why || (c.file ? detailsOf(c.file) : 'Lecture…'))}</span></span>
    <button type="button" data-drop="${c.key}" aria-label="Retirer ${esc(c.name)}">${svg(GLYPHS.close)}</button></div>`).join('');
  resizeInput();
}
for (const box of ['tray', 'roomTray']) {
  byId(box).addEventListener('click', e => {
    const key = e.target.closest('[data-drop]')?.dataset.drop, where = whereNow();
    if (!key) return;
    trays[where] = trayOf(where).filter(c => c.key !== key);
    paintTray(where);
  });
}

// Les fichiers prêts partent avec le message. Rend null si certains sont encore en train d'être lus : again() est rappelé après.
let waitingToSend = false;
function takeTray(where, again) {
  const tray = trayOf(where);
  if (tray.some(c => c.state === 'lecture')) {
    if (!waitingToSend) Promise.all(tray.map(c => c.ready)).then(() => { waitingToSend = false; if (where === whereNow()) again(); });
    waitingToSend = true;
    return null;
  }
  trays[where] = [];
  paintTray(where);
  return tray.filter(c => c.file).map(c => c.file);
}

// === CHOISIR, DÉPOSER, COLLER ===
const picker = Object.assign(document.createElement('input'), { type: 'file', multiple: true, id: 'filePicker' });
const folderPicker = Object.assign(document.createElement('input'), { type: 'file', multiple: true, id: 'folderPicker' });
const CAN_PICK_FOLDER = 'webkitdirectory' in folderPicker;
folderPicker.webkitdirectory = true;
for (const input of [picker, folderPicker]) {
  input.hidden = true;
  document.body.append(input); // sur iPhone, un champ qui n'est pas dans la page ne répond pas toujours
  input.addEventListener('change', async () => {
    const list = [...input.files], { isJunk } = await readers();
    input.value = '';
    if (input === picker || !list.length) return addFiles(list);
    addFiles([{ name: list[0].webkitRelativePath.split('/')[0] || 'Dossier', files: list.map(f => ({ path: f.webkitRelativePath.split('/').slice(1).join('/') || f.name, blob: f })).filter(x => !isJunk(x.path)) }]);
  });
}

const addMenus = [['addBtn', 'addMenu'], ['roomAdd', 'roomAddMenu']];
function toggleAddMenu(menu, open) {
  byId(menu).hidden = !open;
  byId(addMenus.find(([, m]) => m === menu)[0]).setAttribute('aria-expanded', open);
}
for (const [button, menu] of addMenus) {
  byId(button).addEventListener('click', () => (CAN_PICK_FOLDER ? toggleAddMenu(menu, byId(menu).hidden) : picker.click()));
  byId(menu).addEventListener('click', e => {
    const what = e.target.closest('[data-add]')?.dataset.add;
    if (what) (what === 'dossier' ? folderPicker : picker).click();
  });
}
document.addEventListener('click', e => { for (const [button, menu] of addMenus) if (!e.target.closest(`#${button}`)) toggleAddMenu(menu, false); });

// Déposer : on ouvre les dossiers pour prendre tout ce qu'il y a dedans.
async function droppedFiles(data) {
  const { isJunk } = await readers(), entries = data.entries.filter(Boolean);
  if (!entries.length) return data.files;
  const open = entry => new Promise((ok, no) => entry.file(ok, no));
  const walk = async (folder, path = '') => {
    const reader = folder.createReader(), out = [];
    for (let some; (some = await new Promise((ok, no) => reader.readEntries(ok, no))).length;) {
      for (const e of some) {
        if (isJunk(path + e.name)) continue;
        out.push(...(e.isDirectory ? await walk(e, `${path}${e.name}/`) : [{ path: path + e.name, blob: await open(e) }]));
      }
    }
    return out;
  };
  return Promise.all(entries.map(async e => (e.isDirectory ? { name: e.name, files: await walk(e) } : open(e))));
}
let dragDepth = 0;
const hasFiles = e => e.dataTransfer?.types.includes('Files');
const dropZone = () => (edit?.on ? byId('mock') : room ? byId('room') : byId('chatPanel'));
window.addEventListener('dragenter', e => { if (hasFiles(e) && whereNow() && ++dragDepth === 1) dropZone().classList.add('dropping'); });
window.addEventListener('dragleave', e => { if (hasFiles(e) && dragDepth && !--dragDepth) dropZone().classList.remove('dropping'); });
window.addEventListener('dragover', e => { if (hasFiles(e)) e.preventDefault(); });
window.addEventListener('drop', async e => {
  if (!hasFiles(e)) return;
  e.preventDefault(); // sinon le navigateur quitte le site pour ouvrir le fichier
  dragDepth = 0;
  document.querySelectorAll('.dropping').forEach(el => el.classList.remove('dropping'));
  if (edit?.on) return importImages([...e.dataTransfer.files]); // déposé sur un visuel qu'il retouche
  const where = whereNow(), data = { files: [...e.dataTransfer.files], entries: [...e.dataTransfer.items].map(x => x.webkitGetAsEntry?.()) }; // à lire tout de suite
  if (where) addFiles(await droppedFiles(data), where);
});
window.addEventListener('paste', e => {
  const files = [...(e.clipboardData?.files || [])];
  if (!files.length || !whereNow() || e.clipboardData.types.includes('text/plain')) return; // un texte copié depuis Word vient avec son image
  e.preventDefault();
  if (edit?.on) return importImages(files);
  addFiles(files.map(f => (/^image\.\w+$/.test(f.name) ? new File([f], `capture ${now().replace(':', 'h')}.${f.name.split('.')[1]}`, { type: f.type }) : f)));
});

// === LES PRÉSENTER ===
const KIND_NAMES = { image: 'Image', pdf: 'PDF', audio: 'Son', video: 'Vidéo', midi: 'MIDI', dossier: 'Dossier', document: 'Document', texte: 'Texte', autre: 'Illisible pour vos agents' };
const badgeOf = f => (f.kind === 'dossier' || f.folder ? 'Dossier' : /\.(\w{1,5})$/.exec(f.name)?.[1].toUpperCase() || '?');
const sizeText = n => (n < 1000000 ? `${Math.max(1, Math.round(n / 1000))} ko` : `${(n / 1000000).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} Mo`);
const several = (n, word) => `${n} ${word}${n > 1 ? 's' : ''}`;
const detailsOf = f => [KIND_NAMES[f.kind], f.pages && several(f.pages, 'page'), f.kind === 'dossier' && several(f.count, 'fichier'), f.kind === 'midi' && several(f.count, 'note'), f.secs && clock(f.secs * 1000), sizeText(f.size)].filter(Boolean).join(', ');
const filesText = files => (files.length > 1 ? `${files.length} fichiers` : files[0].kind === 'image' ? 'Photo' : files[0].name);

const PLAY = '<path d="M8 5l11 7-11 7z" fill="currentColor"/>', STILL = '<path d="M9 5v14M15 5v14" stroke-width="3.2"/>';
const bars = peaks => `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 220 36' preserveAspectRatio='none'>${[...peaks].map((c, i) => { const h = Math.max(3, parseInt(c, 36) / 35 * 34); return `<rect x='${i * 5 + 1}' y='${(18 - h / 2).toFixed(1)}' width='3' height='${h.toFixed(1)}' rx='1.5'/>`; }).join('')}</svg>`).replace(/'/g, '%27')}")`;

function renderFiles(files) {
  if (!files?.length) return '';
  const shots = files.filter(f => f.thumb && (f.kind === 'image' || f.kind === 'video')), others = files.filter(f => !shots.includes(f));
  const shot = f => `<button type="button" class="shot" data-file="${f.id}" style="--r:${Math.min(5, Math.max(0.7, f.w / f.h)).toFixed(2)}" aria-label="Ouvrir ${esc(f.name)}"><img src="${f.thumb}" alt=""${f.kind === 'image' ? ` data-sharp="${f.id}"` : ''}>${f.kind === 'video' ? `<span class="on-video">${svg(PLAY)}</span><time>${clock(f.secs * 1000)}</time>` : ''}</button>`;
  const doc = f => `<button type="button" class="doc" data-file="${f.id}">${f.thumb ? `<img src="${f.thumb}" alt="">` : `<span class="ext">${esc(badgeOf(f))}</span>`}<span class="doc-text"><strong>${esc(f.name)}</strong><span>${esc(detailsOf(f))}</span></span></button>`;
  const sound = f => `<div class="sound" data-sound="${f.id}"><button type="button" class="play" data-play="${f.id}" aria-label="Écouter ${esc(f.name)}">${svg(PLAY)}</button>
    <button type="button" class="sound-text" data-file="${f.id}"><span class="wave"${f.peaks ? ` style='--w:${bars(f.peaks)}'` : ''}></span><span><strong>${esc(f.name)}</strong> <time>${clock(f.secs * 1000)}</time></span></button></div>`;
  return `<div class="files">${shots.length ? `<div class="shots${shots.length === 1 ? ' one' : ''}">${shots.map(shot).join('')}</div>` : ''}${others.map(f => (f.kind === 'audio' ? sound(f) : doc(f))).join('')}</div>`;
}

// Le message arrive avec une petite image. La vraie la remplace dès qu'elle est à l'écran.
const sharpen = new IntersectionObserver(list => {
  for (const { target, isIntersecting } of list) {
    if (!isIntersecting) continue;
    sharpen.unobserve(target);
    const f = everyFile().get(target.dataset.sharp);
    if (f && f.size < 6000000 && (here.has(f.id) || isShared(f))) urlOf(f).then(url => { target.src = url; }).catch(() => { /* la petite image reste */ });
  }
}, { rootMargin: '200px' });
const showFiles = box => box.querySelectorAll('img[data-sharp]').forEach(img => { if (img.src.startsWith('data:')) sharpen.observe(img); });

// === ÉCOUTER UN SON DANS LA CONVERSATION ===
const player = new Audio();
const SILENCE = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=';
let playing = '';
function paintPlayer() {
  for (const el of document.querySelectorAll('[data-sound]')) {
    const mine = el.dataset.sound === playing;
    el.style.setProperty('--p', mine && player.duration ? `${(player.currentTime / player.duration * 100).toFixed(1)}%` : '0%');
    el.querySelector('.play').innerHTML = svg(mine && !player.paused ? STILL : PLAY);
  }
}
for (const what of ['timeupdate', 'play', 'pause']) player.addEventListener(what, paintPlayer);
player.addEventListener('ended', () => { playing = ''; paintPlayer(); });
async function playSound(id) {
  if (playing === id) return player.paused ? player.play() : player.pause();
  playing = id;
  if (!fileUrls.has(id)) { player.src = SILENCE; player.play().catch(() => {}); } // un iPhone n'accepte que ce qui part au moment du geste
  try {
    player.src = await urlOf(everyFile().get(id));
    if (playing === id) await player.play();
  } catch { if (playing === id) { playing = ''; openFile(everyFile().get(id)); } /* la fenêtre dira pourquoi */ }
}

document.addEventListener('click', e => {
  const play = e.target.closest('[data-play]'), open = e.target.closest('[data-file]');
  if (play) playSound(play.dataset.play);
  else if (open) openFile(everyFile().get(open.dataset.file));
});

// === EN GRAND ===
let viewing = null; // { f, stop } : ce qui est ouvert, et comment libérer la mémoire
async function openFile(f, entry) {
  if (!f) return;
  const box = byId('viewBody'), mine = { f, entry, stop: () => {} }, before = viewing;
  viewing = mine;
  before?.stop();
  byId('viewTitle').textContent = entry ? entry.path.split('/').pop() : f.name;
  box.innerHTML = '<span class="dots"><i></i><i></i><i></i></span>';
  if (!byId('view').open) openBox('view', () => { viewing?.stop(); viewing = null; box.replaceChildren(); });
  else if (entry) openLayer(() => openFile(f)); // « retour » revient à la liste du dossier
  byId('view').focus();
  try {
    const R = await readers(), bytes = entry ? (await entry.open()).buffer : await bytesOf(f);
    if (viewing === mine) await paintView(box, mine, R, { name: entry?.path || f.name, kind: entry ? R.kindOf(entry.path) : f.kind }, bytes);
  } catch (e) {
    if (viewing === mine) box.innerHTML = `<p class="hint">${esc(e.shown ? `${e.message.charAt(0).toUpperCase()}${e.message.slice(1)}.` : 'Ce fichier ne s\'ouvre pas ici.')}</p>`;
  }
}

async function paintView(box, mine, R, { name, kind }, bytes) {
  const { f, entry } = mine, url = kind === 'image' || kind === 'audio' || kind === 'video' ? URL.createObjectURL(new Blob([bytes], { type: /\.svg$/i.test(name) ? 'image/svg+xml' : entry ? '' : f.type || '' })) : '';
  const heard = !entry && f.heard ? `<div class="paper"><h3>Ce que vos agents en savent</h3>${formatText(f.heard)}</div>` : '';
  mine.stop = () => url && URL.revokeObjectURL(url);
  if (kind === 'image') box.innerHTML = `<img class="big" src="${url}" alt="${esc(name)}">`;
  else if (kind === 'audio') box.innerHTML = `<audio controls src="${url}"></audio>${heard}`;
  else if (kind === 'video') box.innerHTML = `<video controls playsinline src="${url}"></video>${heard}`;
  else if (kind === 'dossier') {
    const entries = R.entriesOf(bytes);
    box.innerHTML = `<div class="entries">${entries.map((e, i) => `<button type="button" data-entry="${i}"><span>${esc(e.path)}</span><span class="soft">${sizeText(e.size)}</span></button>`).join('')}</div>`;
    mine.entries = entries;
  } else if (kind === 'pdf') {
    const pdf = await R.openPdf(bytes), watch = new IntersectionObserver(list => {
      for (const { target, isIntersecting } of list) {
        if (!isIntersecting) continue;
        watch.unobserve(target);
        R.pagePicture(pdf, +target.dataset.page, Math.min(2200, target.clientWidth * devicePixelRatio), true).then(canvas => { target.style.aspectRatio = 'auto'; target.replaceChildren(canvas); }).catch(() => {});
      }
    }, { root: box, rootMargin: '600px' });
    mine.stop = () => { watch.disconnect(); pdf.loadingTask.destroy(); };
    if (viewing !== mine) return mine.stop();
    box.innerHTML = Array.from({ length: pdf.numPages }, (_, i) => `<div class="page" data-page="${i + 1}" style="aspect-ratio:${f.w && !entry ? `${f.w}/${f.h}` : '210/297'}"></div>`).join('');
    box.querySelectorAll('.page').forEach(page => watch.observe(page));
  } else {
    const { text, closed } = await R.view({ name, kind }, bytes, { chars: 210000 });
    box.innerHTML = closed ? '<p class="hint">Ce type de fichier ne s\'affiche pas ici. Vous pouvez le télécharger.</p>' : `<pre class="paper">${esc(text)}</pre>`;
  }
}
byId('viewBody').addEventListener('click', e => {
  const i = e.target.closest('[data-entry]')?.dataset.entry;
  if (i) openFile(viewing.f, viewing.entries[i]);
  else if (e.target.matches('.big')) e.target.classList.toggle('whole');
});
byId('viewClose').addEventListener('click', () => { while (viewing?.entry) { layers.pop(); spare++; viewing.entry = null; } goBack(); });
byId('view').addEventListener('cancel', e => { e.preventDefault(); goBack(); });

// Récupérer un fichier : la feuille de partage sur téléphone, un téléchargement sur ordinateur.
byId('viewSave').addEventListener('click', async () => {
  const { f, entry } = viewing || {};
  if (!f) return;
  const name = entry ? entry.path.split('/').pop() : f.kind === 'dossier' && !/\.zip$/i.test(f.name) ? `${f.name}.zip` : f.name;
  const file = new File([entry ? await entry.open() : await bytesOf(f)], name, { type: entry ? '' : f.type || '' });
  if (PHONE && navigator.canShare?.({ files: [file] })) return navigator.share({ files: [file] }).catch(() => { /* partage annulé */ });
  const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(file), download: name });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
});

// === CE QUE LE MODÈLE REÇOIT ===
const nickOf = f => `joint/${f.id.slice(0, 3)}-${plain(f.name).replace(/[^a-z0-9.]+/g, '-').replace(/^-+|-+$/g, '')}`;
const forAgent = f => `${{ image: `image de ${f.w} sur ${f.h}`, pdf: `PDF de ${several(f.pages, 'page')}`, audio: 'son', video: 'vidéo', midi: 'fichier MIDI', dossier: `dossier de ${several(f.count, 'fichier')}`, document: `document ${badgeOf(f)}`, texte: 'texte', autre: 'fichier' }[f.kind]}${f.secs && f.kind !== 'midi' ? ` de ${clock(f.secs * 1000)}` : ''}, « ${f.name} »`;

const views = new Map(); // derniers fichiers préparés : ils resservent à chaque réponse tant qu'on en parle
function viewOf(f, q) {
  const key = JSON.stringify([f.id, q]);
  if (!views.has(key)) {
    const made = (async () => (await readers()).view(f, await bytesOf(f), q))();
    views.set(key, made);
    made.catch(() => views.delete(key));
    if (views.size > 16) views.delete(views.keys().next().value);
  }
  return views.get(key);
}

// Un fichier, prêt pour le modèle : le texte qui le présente, puis ses images. who : l'agent qui le regarde.
async function showFile(f, { inside, from, to, images = 8, chars = 40000, who } = {}) {
  const nick = nickOf(f);
  let v;
  try { v = await viewOf(f, { ...(inside && { inside: /^\d+$/.test(inside) ? +inside : inside }), ...(from && { from }), ...(to && { to }), images, chars }); }
  catch (e) { return { failed: e.shown ? e.message : 'lecture impossible', text: `=== ${nick} ===\nLecture impossible : ${e.shown ? e.message : 'le fichier est illisible'}. Dis-le au patron.`, images: [] }; }
  const name = v.inside ? `${nick}/${v.inside}` : nick, notes = [];
  let text = v.text.slice(0, chars);
  if (v.unit && v.total > 1) {
    const some = v.from === v.to ? `la ${v.unit} ${v.from}` : `les ${v.unit}s ${v.from} à ${v.to}`;
    notes.push(`Tu as ${some} sur ${v.total}${v.seen !== undefined && v.seen < v.to ? `, en image jusqu'à la page ${v.seen}` : ''}.${v.to < v.total || (v.seen ?? v.total) < v.total ? ` Pour la suite : <lire>${nick}${inside ? `/${inside}` : ''} pages ${(v.seen ?? v.to) + 1}-${Math.min(v.total, (v.seen ?? v.to) + 8)}</lire>` : ''}`);
  }
  if (v.folder) notes.push(`Pour ouvrir un fichier du dossier, donne son numéro : <lire>${nick}/1</lire>`);
  if (v.closed) notes.push('Ce format ne se lit pas ici : tu connais seulement son nom et sa taille. Dis-le au patron.');
  if (v.sound || f.kind === 'video') text = await heardIn(f, inside, who);
  return { text: [`=== ${name} : ${v.inside ? 'fichier du dossier' : forAgent(f)} ===`, ...notes, text].filter(Boolean).join('\n'), images: v.images.flatMap(({ label, ...image }) => [{ type: 'text', text: `${name}${label ? `, ${label}` : ''} :` }, image]) };
}

// Les fichiers des derniers messages sont donnés en entier. Les plus anciens ne sont que cités : l'agent peut les rouvrir.
async function withFiles(messages, { images = 12, chars = 60000, recent = 2, who } = {}) {
  const out = messages.map(({ files, ...m }) => m), known = new Set();
  let size = 0, count = 0;
  for (let i = messages.length - 1; i >= 0; i--) {
    const files = messages[i].files;
    if (!files?.length) continue;
    const list = files.map(f => `- ${nickOf(f)} : ${forAgent(f)}`).join('\n');
    if (count++ >= recent || messages.length - i > 10) {
      out[i].content += `\n\n[Fichiers joints, déjà vus]\n${list}\nPour en rouvrir un : <lire>son nom</lire>`;
      continue;
    }
    const pieces = [];
    for (const f of files.filter(x => !known.has(x.id))) {
      known.add(f.id);
      const shown = await showFile(f, { images: Math.min(8, images), chars: Math.max(2000, Math.min(40000, chars)), who });
      chars -= shown.text.length;
      const fits = [];
      for (let k = 0; k < shown.images.length; k += 2) {
        size += shown.images[k + 1].data.length;
        if (images <= 0 || size > SEND_MAX) { fits.push({ type: 'text', text: `(Les images suivantes de ${nickOf(f)} ne tiennent pas dans ce message : ouvre-les avec <lire>.)` }); break; }
        images--;
        fits.push(shown.images[k], shown.images[k + 1]);
      }
      pieces.push({ type: 'text', text: shown.text }, ...fits);
    }
    out[i].content = [{ type: 'text', text: `${out[i].content}\n\n[Fichiers joints]\n${list}` }, ...pieces];
  }
  return out;
}

// Dernière vérification avant l'envoi : les images les plus récentes passent d'abord.
function fitImages(messages) {
  let size = 0;
  const fit = p => (p.type !== 'image' || (size += p.data.length) <= SEND_MAX ? p : { type: 'text', text: '(image déjà vue, non renvoyée)' });
  return messages.map(m => m).reverse().map(m => (Array.isArray(m.content) ? { ...m, content: [...m.content].reverse().map(fit).reverse() } : m)).reverse();
}

// === LES AGENTS LES ROUVRENT, LES TRANSMETTENT ===
// « joint/abc-methode.pdf pages 9-16 », « joint/abc-dossier/3 »
function parseJoint(path) {
  const [, nick = '', inside, from, to] = /^joint\/([^/\s]+)(?:\/(.+?))?(?:\s+(?:pages?|parties?)\s+(\d+)(?:\s*(?:-|à|a|et)\s*(\d+))?)?$/i.exec(path.trim()) || [];
  const all = [...everyFile().values()], name = `joint/${plain(nick)}`;
  return { f: all.find(x => nickOf(x) === name) || all.find(x => nick && name.startsWith(`joint/${x.id.slice(0, 3)}-`)), inside, from: +from || undefined, to: +to || +from || undefined };
}
async function readJoint(path, who) {
  const { f, ...q } = parseJoint(path);
  if (!f) throw new Error("ce fichier joint n'existe pas");
  const { failed, text, images } = await showFile(f, { ...q, who });
  if (failed) throw new Error(failed);
  return { path, body: text.slice(text.indexOf('\n') + 1), images };
}
// Le nom à montrer au patron pendant une lecture.
function readName(path) {
  if (!/^joint\//i.test(path)) return path;
  const { f, inside, from, to } = parseJoint(path);
  return f ? [f.name, inside, from && (to > from ? `pages ${from} à ${to}` : `page ${from}`)].filter(Boolean).join(', ') : path;
}

// Les fichiers qui partent avec un message à un collègue : ceux que l'agent nomme, sinon ceux du message auquel il répond.
const ABOUT_FILE = /\b(fichiers?|photos?|captures?|pdf|documents?|enregistrements?|videos?|dossiers?|messages? voca(?:l|ux)|pieces? jointes?|(?:ci-)?joint(?:e|s|es)?|(?:cette|cet|ce|ces|sa|son|ses) (?:image|partition|son|audio|midi)s?)\b/;
function filesToSend(id, { joint, message }, trigger) {
  const named = (joint || '').split(/[\s,;]+/).filter(Boolean).map(x => parseJoint(/^joint\//i.test(x) ? x : `joint/${x}`).f).filter(Boolean);
  if (named.length) return named;
  if (trigger.files?.length) return trigger.files;
  const list = chats[id] || [];
  return (ABOUT_FILE.test(plain(message)) && list.slice(Math.max(list.length - 8, list.findLastIndex(m => m.topic) + 1)).findLast(m => m.files?.length)?.files) || undefined;
}

// === ÉCOUTER : un modèle qui entend écrit ce qu'il y a dans un son ===
const hearings = new Map(); // écoutes faites ou en cours pendant cette visite
const doing = {};           // ce que fait un agent en ce moment, quand ce n'est ni écrire ni dessiner
async function heardIn(f, inside, who) {
  if (f.heard && !inside) return f.heard;
  const key = `${f.id}/${inside || ''}`;
  if (who) { doing[who] = 'écoute…'; paintStatus(who); }
  try {
    if (!hearings.has(key)) hearings.set(key, hear(f, inside));
    const text = await hearings.get(key);
    if (!inside && !f.heard) changeFile(f.id, { heard: text });
    return text;
  } catch (e) {
    hearings.delete(key); // on réessaiera
    return `L'écoute n'a pas marché : ${e.message}. Dis au patron que tu n'as pas pu l'entendre.`;
  } finally { if (who) { delete doing[who]; paintStatus(who); } }
}

// L'écoute prend 20 à 50 secondes : elle commence dès qu'un son est joint, pendant que le patron écrit son message.
const hearEarly = f => { if (['audio', 'video'].includes(f.kind) && f.secs < 300) heardIn(f); };

async function hear(f, inside) {
  const R = await readers(), folder = inside && R.entriesOf(await bytesOf(f)), entry = folder && (folder[inside - 1] || folder.find(e => e.path.endsWith(inside)));
  let sound;
  try { sound = entry ? await R.listen((await entry.open()).buffer) : await R.listen(await bytesOf(f), f.secs); }
  catch (e) { if (f.kind === 'video') return "Cette vidéo n'a pas de son."; throw e; }
  if (!sound.parts.length) return "On n'entend rien : le son est muet.";
  const heard = await Promise.all(sound.parts.map(p => askModel({
    model: 'gemini-3.8-flash', system: EAR, think: true, long: true,
    messages: [{ role: 'user', content: [{ type: 'text', text: sound.parts.length > 1 ? `Extrait de ${clock(p.from * 1000)} à ${clock(p.to * 1000)}.` : 'Voici l\'enregistrement.' }, { type: 'audio', data: p.data }] }]
  }).then(text => (sound.parts.length > 1 ? `De ${clock(p.from * 1000)} à ${clock(p.to * 1000)} : ` : '') + text)));
  const end = sound.parts.at(-1).to;
  return [`Un modèle qui entend l'a écouté et a écrit ceci (il peut se tromper sur une note) :\n${heard.join('\n\n')}`, sound.facts, sound.secs - end > 1 && `Seules les ${Math.round(end / 60)} premières minutes ont été écoutées.`].filter(Boolean).join('\n\n');
}

// === D'UN APPAREIL À L'AUTRE : les fichiers passent par le coffre de la synchro, chiffrés ===
const isShared = f => Boolean(sync.id) && f.vault?.[0] === sync.id.slice(0, 6); // rangé avec le code de synchro actuel
let sharing = false, shareDue = true;
// Le coffre gratuit : 1 Go, et 2 000 écritures par mois avec les messages (voir vaultGap dans sync.js).
function fileUse() {
  const month = Date.now() - 30 * 86400000, done = new Set(), use = { writes: 0, bytes: 0 };
  for (const m of Object.values(chats).flat()) {
    for (const f of filesIn(m)) {
      if (!isShared(f) || done.has(f.id)) continue;
      done.add(f.id);
      use.bytes += f.size;
      if (+dateOf(m) > month) use.writes += f.vault[1];
    }
  }
  return use;
}
async function shareFiles() {
  if (sharing || !shareDue || !sync.on || Date.now() < sync.closed) return;
  sharing = true;
  shareDue = false;
  try {
    for (const f of new Map(Object.values(chats).flat().flatMap(filesIn).map(f => [f.id, f])).values()) {
      const parts = Math.ceil(f.size / PART_SIZE), use = fileUse();
      if (isShared(f) || !here.has(f.id) || f.size > SHARED_MAX || use.writes + parts > 600 || use.bytes + f.size > 800000000) continue;
      const bytes = new Uint8Array(await bytesOf(f));
      for (let i = 0; i < parts; i++) await askSync('deposer', { f: f.id, i, b: await lockBytes(bytes.subarray(i * PART_SIZE, (i + 1) * PART_SIZE)) }, 180000);
      changeFile(f.id, { vault: [sync.id.slice(0, 6), parts] });
    }
  } catch (e) {
    if (e.code === 'limite') Object.assign(sync, { closed: Date.now() + 6 * 60 * SYNC_MINUTE, trouble: 'limite' });
    setTimeout(() => { shareDue = true; hurrySync(); }, 30000); // on reprendra au prochain battement
  }
  sharing = false;
}
async function fetchShared(f) {
  if (!isShared(f) || !sync.on) throw say(f.size > SHARED_MAX ? 'ce fichier est trop lourd pour la synchro : il est resté sur l\'appareil qui l\'a envoyé' : 'ce fichier n\'est pas encore arrivé ici : ouvrez le site sur l\'appareil qui l\'a envoyé');
  const parts = [];
  try {
    for (let i = 0; i < f.vault[1]; i++) parts.push(await unlockBytes((await askSync('reprendre', { f: f.id, i }, 180000)).b));
  } catch { throw say('ce fichier n\'a pas pu être récupéré. Vérifiez votre connexion'); }
  const bytes = await new Blob(parts).arrayBuffer();
  await keepBytes(f.id, bytes);
  return bytes;
}
