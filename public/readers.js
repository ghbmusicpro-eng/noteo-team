// ============================================================
// LIRE LES FICHIERS, dans le navigateur et gratuitement. Rien ne part sur Internet d'ici.
// Chargé seulement quand un fichier arrive (voir files.js).
//   inspect(file)      -> ce qu'on garde et ce qu'on affiche : { kind, keep, thumb, w, h, pages, secs, peaks, count }
//   view(f, bytes, q)  -> ce que le modèle peut lire : { images, text, unit, total, from, to }
//   listen(bytes, secs) -> un son prêt à être écouté : { secs, parts, facts }
// ============================================================

const EXT = {
  image: 'png jpg jpeg jfif gif webp avif bmp ico svg heic heif',
  pdf: 'pdf',
  audio: 'mp3 wav m4a aac ogg oga opus flac aif aiff weba amr caf wma',
  video: 'mp4 mov m4v webm mkv avi 3gp',
  midi: 'mid midi kar',
  document: 'docx xlsx pptx odt ods odp epub rtf mxl',
  dossier: 'zip',
  texte: 'txt md csv tsv json xml musicxml html htm css js mjs cjs ts tsx jsx py java c h cpp cs go rs rb php sh bat sql ini toml yml yaml log srt vtt abc ly' // « .ts » est aussi un format de vidéo
};
export const extOf = name => /\.([a-z0-9]{1,8})$/i.exec(name)?.[1].toLowerCase() || '';
export function kindOf(name, type = '') {
  const ext = extOf(name), byName = Object.keys(EXT).find(k => EXT[k].split(' ').includes(ext));
  return byName || /^(image|audio|video)\//.exec(type)?.[1] || (type === 'application/pdf' ? 'pdf' : 'texte');
}

const TEXT_PAGE = 30000; // un long texte se lit par pages de cette taille
const wrong = text => Object.assign(new Error(text), { shown: true });
const through = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
const blobOf = (canvas, type, quality) => new Promise(done => canvas.toBlob(done, type, quality));
export const base64 = blob => new Promise((done, fail) => {
  const reader = new FileReader();
  reader.onload = () => done(reader.result.slice(reader.result.indexOf(',') + 1));
  reader.onerror = () => fail(reader.error);
  reader.readAsDataURL(blob);
});
const jpeg = async (canvas, quality = 0.8) => ({ type: 'image', kind: 'image/jpeg', data: await base64(await blobOf(canvas, 'image/jpeg', quality)) });

// === IMAGES ===
async function picture(blob) {
  const url = URL.createObjectURL(blob), img = new Image();
  img.src = url;
  try { await img.decode(); } catch { throw wrong('ce navigateur ne sait pas ouvrir cette image'); }
  finally { setTimeout(() => URL.revokeObjectURL(url), 60000); }
  return { img, w: img.naturalWidth || 512, h: img.naturalHeight || 512 };
}

function paint(img, { sx = 0, sy = 0, sw, sh, max, back }) {
  const z = Math.min(1, max / Math.max(sw, sh)), canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(sw * z));
  canvas.height = Math.max(1, Math.round(sh * z));
  const pen = canvas.getContext('2d');
  if (back) { pen.fillStyle = back; pen.fillRect(0, 0, canvas.width, canvas.height); }
  pen.drawImage(img, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
  return canvas;
}

function seeThrough(img, w, h) { // une image à fond transparent
  const small = paint(img, { sw: w, sh: h, max: 64 }), { data } = small.getContext('2d').getImageData(0, 0, small.width, small.height);
  for (let i = 3; i < data.length; i += 4) if (data[i] < 240) return true;
  return false;
}
const GREY = '#8b9095'; // un logo noir et un logo blanc s'y voient aussi bien l'un que l'autre

async function thumbOf(img, w, h, max = 360) {
  const canvas = paint(img, { sw: w, sh: h, max }), type = seeThrough(img, w, h) ? 'image/webp' : 'image/jpeg';
  let url = canvas.toDataURL(type, 0.6);
  if (url.length > 40000) url = paint(img, { sw: w, sh: h, max: 180, back: '#fff' }).toDataURL('image/jpeg', 0.6);
  return url;
}

async function inspectImage(file) {
  const ext = extOf(file.name), svg = ext === 'svg' || file.type === 'image/svg+xml';
  const source = svg && file.type !== 'image/svg+xml' ? new Blob([file], { type: 'image/svg+xml' }) : file;
  const { img, w, h } = await picture(source).catch(e => { throw /hei[cf]/.test(ext + file.type) ? wrong('ce navigateur ne sait pas ouvrir les photos HEIC. Envoyez-la depuis votre iPhone, ou en JPG') : e; });
  const about = { w, h, thumb: await thumbOf(img, w, h), keep: source };
  // Une grosse photo est gardée en 2 560 pixels : c'est net partout, et dix fois plus léger.
  if (!svg && (file.size > 5000000 || (file.size > 1500000 && /jpe?g|jfif|hei[cf]/.test(ext + file.type)) || /hei[cf]|bmp/.test(ext + file.type))) {
    const type = seeThrough(img, w, h) ? 'image/webp' : 'image/jpeg', small = await blobOf(paint(img, { sw: w, sh: h, max: 2560 }), type, 0.86);
    if (small && (small.size < file.size || /hei[cf]|bmp/.test(ext + file.type))) return { ...about, keep: small, name: file.name.replace(/\.\w+$/, '') + (small.type === 'image/jpeg' ? '.jpg' : small.type === 'image/webp' ? '.webp' : '.png') };
  }
  return about;
}

export async function dataUrl(blob, max) {
  const { img, w, h } = await picture(blob);
  return paint(img, { sw: w, sh: h, max }).toDataURL(seeThrough(img, w, h) ? 'image/webp' : 'image/jpeg', 0.85);
}

async function viewImage(blob, max = 1568) {
  const { img, w, h } = await picture(blob), back = seeThrough(img, w, h) ? GREY : '#fff';
  const images = [], tall = h > w * 2.5 ? Math.min(6, Math.ceil(h / (w * 1.5))) : 1; // une longue capture se coupe en morceaux, pour rester lisible
  for (let i = 0; i < tall; i++) images.push({ ...await jpeg(paint(img, { sy: h * i / tall, sw: w, sh: h / tall, max, back }), 0.85), label: tall > 1 ? `morceau ${i + 1} sur ${tall}, de haut en bas` : '' });
  return { images, text: back === GREY ? "(Le fond de cette image est transparent. Il t'est montré sur du gris.)" : '' };
}

// === PDF ===
let pdfjs = null;
async function openPdf(bytes) {
  if (!pdfjs) {
    pdfjs = await import('/pdf/pdf.js');
    pdfjs.GlobalWorkerOptions.workerSrc = '/pdf/pdf.worker.js';
  }
  const task = pdfjs.getDocument({ data: new Uint8Array(bytes.slice(0)), wasmUrl: '/pdf/', useSystemFonts: true, verbosity: 0 });
  try { return await task.promise; } catch (e) { throw wrong(e.name === 'PasswordException' ? 'ce PDF est protégé par un mot de passe' : 'ce PDF est abîmé'); }
}
export async function pagePicture(pdf, number, max, dense) {
  const page = await pdf.getPage(number), plain = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: Math.min(4, dense ? max / plain.width : max / Math.max(plain.width, plain.height)) });
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  await page.render({ canvas, viewport }).promise;
  page.cleanup();
  return canvas;
}
async function pageText(pdf, number) {
  const { items } = await (await pdf.getPage(number)).getTextContent();
  return items.map(x => (x.str || '') + (x.hasEOL ? '\n' : '')).join('').replace(/[ \t]+\n/g, '\n').trim();
}
export { openPdf };

async function inspectPdf(file) {
  const pdf = await openPdf(await file.arrayBuffer());
  try {
    const first = await pagePicture(pdf, 1, 300);
    return { pages: pdf.numPages, w: first.width, h: first.height, thumb: first.toDataURL('image/jpeg', 0.6), keep: file };
  } finally { pdf.loadingTask.destroy(); }
}

async function viewPdf(bytes, { from = 1, to, images: max, chars }) {
  const pdf = await openPdf(bytes), images = [], texts = [];
  try {
    const total = pdf.numPages, start = Math.min(from, total), last = Math.min(total, to || total);
    let size = 0, seen = start - 1, read = start - 1;
    for (let n = start; n <= last && n < start + max; n++) {
      images.push({ ...await jpeg(await pagePicture(pdf, n, 1568), 0.75), label: `page ${n}` });
      seen = n;
    }
    for (let n = start; n <= last && size < chars; n++) {
      const text = await pageText(pdf, n);
      if (text) texts.push(`--- page ${n} ---\n${text.slice(0, chars - size)}`);
      size += text.length;
      read = n;
    }
    return { images, text: texts.join('\n'), unit: 'page', total, from: start, to: Math.max(seen, texts.length ? read : 0), seen };
  } finally { pdf.loadingTask.destroy(); }
}

// === ZIP ET DOSSIERS ===
const le = (bytes, at, size) => { let n = 0; for (let i = size - 1; i >= 0; i--) n = n * 256 + bytes[at + i]; return n; };
export function unzip(buffer) {
  const b = new Uint8Array(buffer), entries = [];
  let end = b.length - 22;
  while (end >= 0 && le(b, end, 4) !== 0x06054b50) end--;
  if (end < 0) throw wrong('ce fichier zip est abîmé');
  for (let at = le(b, end + 16, 4), n = le(b, end + 10, 2); n > 0 && le(b, at, 4) === 0x02014b50; n--) {
    const flags = le(b, at + 8, 2), method = le(b, at + 10, 2), packed = le(b, at + 20, 4), size = le(b, at + 24, 4), nameSize = le(b, at + 28, 2), local = le(b, at + 42, 4);
    const raw = b.subarray(at + 46, at + 46 + nameSize), path = new TextDecoder(flags & 2048 || !raw.some(c => c > 127) ? 'utf-8' : 'windows-1252').decode(raw).replace(/\\/g, '/');
    at += 46 + nameSize + le(b, at + 30, 2) + le(b, at + 32, 2);
    if (path.endsWith('/') || isJunk(path)) continue;
    entries.push({ path, size, open: async () => {
      if (flags & 1) throw wrong('ce fichier zip est protégé par un mot de passe');
      const start = local + 30 + le(b, local + 26, 2) + le(b, local + 28, 2), body = b.slice(start, start + packed);
      if (method === 0) return body;
      if (method !== 8) throw wrong('cette compression n\'est pas prise en charge');
      return through(body, new DecompressionStream('deflate-raw'));
    } });
  }
  return entries.sort((x, y) => x.path.localeCompare(y.path, 'fr', { numeric: true }));
}
export const isJunk = path => /(^|\/)(\.|__MACOSX|node_modules|Thumbs\.db$|desktop\.ini$)/i.test(path);

const CRC = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? (n >>> 1) ^ 0xEDB88320 : n >>> 1; return n >>> 0; });
function crc32(bytes) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < bytes.length; i++) c = CRC[(c ^ bytes[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}
// Un dossier voyage comme un seul fichier zip.
export async function zip(files) {
  const parts = [], index = [];
  let at = 0;
  for (const { path, blob } of files) {
    const raw = new Uint8Array(await blob.arrayBuffer()), name = new TextEncoder().encode(path);
    const small = /\.(png|jpe?g|gif|webp|heic|mp[34]|m4a|mov|zip|docx|xlsx|pptx|pdf)$/i.test(path) ? raw : await through(raw, new CompressionStream('deflate-raw'));
    const body = small.length < raw.length ? small : raw;
    const head = new DataView(new ArrayBuffer(26));
    [[0, 20], [2, 2048], [4, body === raw ? 0 : 8], [6, 0], [8, 0x21]].forEach(([p, v]) => head.setUint16(p, v, true));
    [[10, crc32(raw)], [14, body.length], [18, raw.length]].forEach(([p, v]) => head.setUint32(p, v, true));
    head.setUint16(22, name.length, true);
    parts.push(new Uint8Array([80, 75, 3, 4]), head.buffer, name, body);
    const tail = new DataView(new ArrayBuffer(14));
    tail.setUint32(10, at, true);
    index.push(new Uint8Array([80, 75, 1, 2, 20, 0]), head.buffer, tail.buffer, name);
    at += 30 + name.length + body.length;
  }
  const size = index.reduce((n, x) => n + x.byteLength, 0), end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, size, true);
  end.setUint32(16, at, true);
  return new Blob([...parts, ...index, end], { type: 'application/zip' });
}

async function viewFolder(bytes, { from, images: max, chars, inside }) {
  const entries = unzip(bytes);
  if (inside) {
    const entry = entries[inside - 1] || entries.find(e => e.path === inside) || entries.find(e => e.path.endsWith(`/${inside}`));
    if (!entry) throw wrong(`il n'y a pas de fichier « ${inside} » dans ce dossier`);
    const inner = new Blob([await entry.open()]);
    return { ...await viewAny(entry.path, await inner.arrayBuffer(), { from, images: max, chars }), inside: entry.path };
  }
  const list = entries.slice(0, 200).map((e, i) => `${i + 1}. ${e.path} (${weight(e.size)})`).join('\n') + (entries.length > 200 ? `\n… et ${entries.length - 200} autres` : '');
  const images = [], texts = [];
  let left = chars;
  for (const [i, e] of entries.entries()) { // les petits textes et les premières images sont donnés tout de suite
    if (left < 500 && images.length >= Math.min(max, 6)) break;
    const kind = kindOf(e.path);
    if (kind === 'image' && images.length < Math.min(max, 6) && e.size < 15000000) {
      const seen = await viewImage(typed(await e.open(), e.path), 1024).catch(() => null);
      if (seen) images.push({ ...seen.images[0], label: `n° ${i + 1}, ${e.path}` });
    } else if (kind === 'texte' && e.size < Math.min(left, 20000)) {
      const text = decode(await e.open());
      if (text === null) continue;
      texts.push(`--- n° ${i + 1}, ${e.path} ---\n${text}`);
      left -= text.length;
    }
  }
  return { images, text: [`Ce dossier contient ${entries.length} fichiers :\n${list}`, ...texts].join('\n\n'), folder: true };
}
const typed = (bytes, path) => new Blob([bytes], extOf(path) === 'svg' ? { type: 'image/svg+xml' } : {});
const weight = n => (n < 1000 ? `${n} o` : n < 1000000 ? `${Math.round(n / 1000)} ko` : `${(n / 1000000).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} Mo`);

// === TEXTES ET DOCUMENTS ===
function decode(bytes) { // null si ce n'est pas du texte
  const b = new Uint8Array(bytes);
  if (b[0] === 0xFF && b[1] === 0xFE) return new TextDecoder('utf-16le').decode(b);
  if (b[0] === 0xFE && b[1] === 0xFF) return new TextDecoder('utf-16be').decode(b);
  const start = b.subarray(0, 8000);
  if (start.some(c => c === 0) || start.filter(c => c < 9 || (c > 13 && c < 32 && c !== 27)).length > start.length / 50) return null;
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { return new TextDecoder('windows-1252').decode(b); }
}

const xml = text => new DOMParser().parseFromString(text, 'application/xml');
const all = (node, name) => [...node.getElementsByTagNameNS('*', name)];
// Le texte d'un document à balises : un paragraphe par ligne, les cases d'un tableau séparées par « | ».
function flow(node, { para, text, cell, row, gap }) {
  let out = '';
  (function walk(n) {
    for (const x of n.childNodes) {
      const name = x.localName;
      if (x.nodeType === 3) { if (!text || text.includes(n.localName)) out += x.nodeValue; }
      else if (gap?.includes(name)) out += name === 'br' || name === 'line-break' ? '\n' : ' ';
      else {
        walk(x);
        if (cell?.includes(name)) out = `${out.replace(/\n+$/, '')} | `;
        else if (para.includes(name) || row?.includes(name)) out += '\n';
      }
    }
  })(node);
  return out.replace(/ \| \n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}
const WORD = { para: ['p'], text: ['t'], cell: ['tc'], row: ['tr'], gap: ['tab', 'br'] };
const SLIDE = { para: ['p'], text: ['t'], cell: ['tc'], row: ['tr'], gap: ['br'] };
const OPEN = { para: ['p', 'h'], cell: ['table-cell'], row: ['table-row'], gap: ['s', 'tab', 'line-break'] };

// Le format RTF : des groupes { } imbriqués, dont certains ne contiennent que des réglages.
function rtfText(bytes) {
  const raw = new TextDecoder('windows-1252').decode(bytes), stack = [];
  let out = '', hidden = false, skip = 0;
  for (const [, open, close, hex, code, word, number, sign, char] of raw.matchAll(/(\{)|(\})|\\'([0-9a-f]{2})|(\\u-?\d+) ?|\\([a-z]+)(-?\d+)? ?|\\([^a-z])|([^\\{}\r\n]+)/gi)) {
    if (open) stack.push(hidden);
    else if (close) hidden = stack.pop() ?? false;
    else if (sign === '*' || /^(fonttbl|colortbl|stylesheet|info|pict|object|header[lrf]?|footer[lrf]?|listtable|revtbl)$/.test(word)) hidden = true;
    else if (hidden) continue;
    else if (hex) { if (skip) skip--; else out += new TextDecoder('windows-1252').decode(Uint8Array.of(parseInt(hex, 16))); }
    else if (code) { out += String.fromCharCode(+code.slice(2) & 65535); skip = 1; }
    else if (word) { out += /^(par|line|row|sect|page)$/.test(word) ? '\n' : word === 'tab' ? '\t' : word === 'cell' ? ' | ' : { lquote: '‘', rquote: '’', ldblquote: '“', rdblquote: '”', endash: '–', emdash: '—', bullet: '•' }[word] || ''; }
    else if (sign) out += { '~': '\u00a0', '\\': '\\', '{': '{', '}': '}' }[sign] || '';
    else if (char) { out += char.slice(skip); skip = 0; }
  }
  return out.replace(/ \| \n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

const OLD = { doc: '.docx', xls: '.xlsx', ppt: '.pptx', pages: 'PDF', numbers: '.xlsx', key: 'PDF' }; // formats que rien ne sait lire dans un navigateur

async function documentText(bytes, ext) {
  if (ext === 'rtf') return rtfText(bytes);
  let entries;
  try { entries = unzip(bytes); } catch { throw wrong('ce document est abîmé, ou protégé par un mot de passe'); }
  const read = async path => { const e = entries.find(x => x.path === path); return e ? new TextDecoder().decode(await e.open()) : ''; };
  const some = test => entries.filter(e => test.test(e.path)).map(e => e.path);
  if (ext === 'docx') return flow(xml(await read('word/document.xml')), WORD);
  if (ext === 'pptx') return (await Promise.all(some(/^ppt\/slides\/slide\d+\.xml$/).map(async (p, i) => `--- diapo ${i + 1} ---\n${flow(xml(await read(p)), SLIDE)}`))).join('\n\n');
  if (ext === 'xlsx') {
    const shared = all(xml(await read('xl/sharedStrings.xml') || '<a/>'), 'si').map(si => all(si, 't').map(t => t.textContent).join(''));
    const links = Object.fromEntries(all(xml(await read('xl/_rels/workbook.xml.rels')), 'Relationship').map(r => [r.getAttribute('Id'), r.getAttribute('Target').replace(/^\/?(xl\/)?/, 'xl/')]));
    const sheets = all(xml(await read('xl/workbook.xml')), 'sheet');
    return (await Promise.all(sheets.map(async s => {
      const rows = all(xml(await read(links[s.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id')])), 'row').map(row => {
        const cells = [];
        for (const c of all(row, 'c')) {
          const column = [...(/^[A-Z]+/.exec(c.getAttribute('r'))?.[0] || '')].reduce((n, l) => n * 26 + l.charCodeAt(0) - 64, 0) || cells.length + 1;
          const v = all(c, 'v')[0]?.textContent ?? all(c, 't').map(t => t.textContent).join('');
          if (column < 200) cells[column - 1] = c.getAttribute('t') === 's' ? shared[v] : v;
        }
        return Array.from(cells, x => x ?? '').join('\t').trimEnd();
      }).filter(Boolean);
      return `--- feuille « ${s.getAttribute('name')} » ---\n${rows.join('\n')}`;
    }))).join('\n\n');
  }
  if (ext === 'mxl') { const main = /full-path="([^"]+)"/.exec(await read('META-INF/container.xml'))?.[1] || some(/\.(musicxml|xml)$/).find(p => !p.startsWith('META')); return read(main); }
  if (ext === 'epub') return (await Promise.all(some(/\.x?html?$/).map(async p => new DOMParser().parseFromString(await read(p), 'text/html').body.textContent.replace(/\s*\n\s*/g, '\n').trim()))).filter(Boolean).join('\n\n');
  return flow(xml(await read('content.xml')), OPEN); // LibreOffice
}

const inPages = (text, { from = 1, to, chars }) => {
  const total = Math.max(1, Math.ceil(text.length / TEXT_PAGE)), start = Math.min(from, total), last = Math.min(total, to || total, start + Math.max(1, Math.floor(chars / TEXT_PAGE)) - 1);
  return { images: [], text: text.slice((start - 1) * TEXT_PAGE, last * TEXT_PAGE), unit: 'partie', total, from: start, to: last };
};

// === MIDI : toutes les notes, mesure par mesure ===
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const noteName = n => NOTES[n % 12] + (Math.floor(n / 12) - 1);
const KEYS = ['Do♭', 'Sol♭', 'Ré♭', 'La♭', 'Mi♭', 'Si♭', 'Fa', 'Do', 'Sol', 'Ré', 'La', 'Mi', 'Si', 'Fa♯', 'Do♯', 'Sol♯', 'Ré♯', 'La♯'];
function readMidi(buffer) {
  const b = new Uint8Array(buffer), big = (at, n) => { let v = 0; for (let i = 0; i < n; i++) v = v * 256 + b[at + i]; return v; };
  if (big(0, 4) !== 0x4D546864) throw wrong('ce fichier MIDI est abîmé');
  const ppq = big(12, 2) & 0x8000 ? 480 : big(12, 2), tracks = [], tempos = [], meters = [];
  let key = '';
  for (let at = 8 + big(4, 4); at + 8 <= b.length; at += 8 + big(at + 4, 4)) {
    if (big(at, 4) !== 0x4D54726B) continue;
    const track = { name: '', notes: [] }, open = {}, end = Math.min(b.length, at + 8 + big(at + 4, 4));
    let p = at + 8, tick = 0, status = 0;
    const vlq = () => { let v = 0, c; do { c = b[p++]; v = v * 128 + (c & 127); } while (c & 128 && p < end); return v; };
    while (p < end) {
      tick += vlq();
      if (b[p] & 128) status = b[p++];
      if (status === 0xFF) {
        const type = b[p++], size = vlq(), data = b.subarray(p, p + size);
        if (type === 0x51) tempos.push({ tick, bpm: 60000000 / (data[0] * 65536 + data[1] * 256 + data[2]) });
        else if (type === 0x58) meters.push({ tick, top: data[0], bottom: 2 ** data[1] });
        else if (type === 0x59 && !key) { const f = data[0] > 127 ? data[0] - 256 : data[0]; key = `${KEYS[f + 7 + (data[1] ? 3 : 0)]} ${data[1] ? 'mineur' : 'majeur'}`; }
        else if (type === 3 && !track.name) track.name = new TextDecoder('windows-1252').decode(data).trim();
        p += size;
      } else if (status === 0xF0 || status === 0xF7) p += vlq();
      else {
        const what = status >> 4, a = b[p++], v = what === 12 || what === 13 ? 0 : b[p++], id = (status & 15) * 128 + a;
        if (what === 9 && v) (open[id] ||= []).push(tick);
        else if ((what === 8 || what === 9) && open[id]?.length) track.notes.push({ note: a, at: open[id].shift(), end: tick, drum: (status & 15) === 9 });
      }
    }
    if (track.notes.length) tracks.push(track);
  }
  return { ppq, tracks, tempos, meters, key };
}
function midiText(buffer) {
  const { ppq, tracks, tempos, meters, key } = readMidi(buffer), last = Math.max(0, ...tracks.flatMap(t => t.notes.map(n => n.end)));
  const meter = [...meters].sort((x, y) => x.tick - y.tick);
  if (!meter.length || meter[0].tick > 0) meter.unshift({ tick: 0, top: 4, bottom: 4 });
  const place = tick => { // [mesure, temps]
    let bar = 1;
    for (const [i, m] of meter.entries()) {
      const size = m.top * 4 / m.bottom * ppq, next = meter[i + 1]?.tick ?? Infinity;
      if (tick < next) return [bar + Math.floor((tick - m.tick) / size), (tick - m.tick) % size / ppq + 1];
      bar += Math.round((next - m.tick) / size);
    }
  };
  let secs = 0;
  const speed = tempos.length ? [...tempos].sort((x, y) => x.tick - y.tick) : [{ tick: 0, bpm: 120 }];
  speed.forEach((t, i) => { secs += Math.max(0, Math.min(last, speed[i + 1]?.tick ?? last) - (i ? t.tick : 0)) / ppq * 60 / t.bpm; });
  const round = x => +x.toFixed(2), count = tracks.reduce((n, t) => n + t.notes.length, 0);
  const lines = tracks.map((t, i) => {
    const bars = new Map();
    for (const n of t.notes.sort((x, y) => x.at - y.at || x.note - y.note)) {
      const [bar, beat] = place(n.at), slot = `${round(beat)}`, list = bars.get(bar) || bars.set(bar, new Map()).get(bar);
      (list.get(slot) || list.set(slot, []).get(slot)).push([n.drum ? `percussion ${n.note}` : noteName(n.note), round((n.end - n.at) / ppq)]);
    }
    return `--- piste ${i + 1}${t.name ? ` « ${t.name} »` : ''}, ${t.notes.length} notes ---\n` + [...bars].map(([bar, list]) =>
      `m${bar} | ` + [...list].map(([beat, notes]) => `${beat}: ${notes.map(([n]) => n).join('+')} (${notes[0][1]})`).join(' | ')).join('\n');
  });
  return { secs, count, text: `Fichier MIDI : ${count} notes, ${tracks.length} piste(s), ${speed.map(t => `${Math.round(t.bpm)} à la noire`).slice(0, 4).join(' puis ')}, mesure ${meter.map(m => `${m.top}/${m.bottom}`).slice(0, 4).join(' puis ')}${key ? `, armure de ${key}` : ''}, ${clock(secs)}.
Lecture : « m2 | 1: C4+E4 (0.5) » veut dire mesure 2, temps 1, do et mi ensemble, durée une croche. La durée est en noires, C4 est le do du milieu.\n\n${lines.join('\n\n')}` };
}
const clock = s => `${Math.floor(s / 60)} min ${String(Math.round(s % 60)).padStart(2, '0')} s`;

// === SONS ===
const RATE = 16000, LISTEN_MAX = 900, PART_SECS = 80; // on écoute 15 minutes au maximum, par morceaux de 80 secondes
async function soundOf(bytes, secs = 0) {
  const context = new OfflineAudioContext(1, 1, RATE), long = secs > LISTEN_MAX; // un très long son ne tient pas en mémoire : on n'ouvre que le début
  let sound;
  try { sound = await context.decodeAudioData(long ? bytes.slice(0, Math.ceil(bytes.byteLength * LISTEN_MAX / secs)) : bytes.slice(0)); }
  catch { throw wrong(long ? 'il dure plus de 15 minutes, et ce format ne se coupe pas. Envoyez un extrait' : 'ce navigateur ne sait pas ouvrir ce son'); }
  const mono = new Float32Array(sound.length);
  for (let c = 0; c < sound.numberOfChannels; c++) { const data = sound.getChannelData(c); for (let i = 0; i < mono.length; i++) mono[i] += data[i] / sound.numberOfChannels; }
  return mono;
}
const lengthOf = (blob, tag) => new Promise(done => { // la durée, sans tout décoder
  const el = document.createElement(tag), url = URL.createObjectURL(blob), end = secs => { URL.revokeObjectURL(url); done(Number.isFinite(secs) ? secs : 0); };
  el.preload = 'metadata';
  el.onloadedmetadata = () => end(el.duration);
  el.onerror = () => end(0);
  setTimeout(() => end(0), 8000);
  el.src = url;
});
const levels = (samples, n) => Array.from({ length: n }, (_, i) => {
  const part = samples.subarray(Math.floor(i * samples.length / n), Math.floor((i + 1) * samples.length / n));
  let sum = 0;
  for (let k = 0; k < part.length; k += 4) sum += part[k] ** 2;
  return Math.sqrt(sum * 4 / (part.length || 1));
});

async function inspectAudio(file) {
  const about = { keep: file, secs: await lengthOf(file, 'audio') };
  if (about.secs > LISTEN_MAX) return about; // trop long à décoder sur un téléphone
  const samples = await soundOf(await file.arrayBuffer()), bars = levels(samples, 44), top = Math.max(...bars, 0.001);
  return { ...about, secs: samples.length / RATE, peaks: bars.map(x => Math.round(x / top * 35).toString(36)).join('') };
}

function wav(samples) {
  const v = new DataView(new ArrayBuffer(44 + samples.length * 2)), word = (at, text) => [...text].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
  word(0, 'RIFF'); word(8, 'WAVEfmt '); word(36, 'data');
  [[4, 36 + samples.length * 2], [16, 16], [24, RATE], [28, RATE * 2], [40, samples.length * 2]].forEach(([at, x]) => v.setUint32(at, x, true));
  [[20, 1], [22, 1], [32, 2], [34, 16]].forEach(([at, x]) => v.setUint16(at, x, true));
  for (let i = 0; i < samples.length; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, samples[i])) * 32767, true);
  return new Blob([v]);
}

// La note chantée ou jouée à cet instant, par la méthode YIN : la même que src/core/pitch.ts dans Noteo.
function pitchAt(samples, at) {
  const half = 512, longest = 290, d = new Float32Array(longest + 1);
  let run = 0;
  for (let tau = 1; tau <= longest; tau++) {
    let sum = 0;
    for (let i = 0; i < half; i++) { const diff = samples[at + i] - samples[at + i + tau]; sum += diff * diff; }
    run += sum;
    d[tau] = run ? sum * tau / run : 1;
  }
  for (let t = 4; t < longest; t++) {
    if (d[t] >= 0.12) continue;
    while (t + 1 < longest && d[t + 1] < d[t]) t++;
    const bend = 2 * (2 * d[t] - d[t + 1] - d[t - 1]), best = bend ? t + (d[t + 1] - d[t - 1]) / bend : t;
    return 69 + 12 * Math.log2(RATE / best / 440);
  }
  return null;
}
// Un accord ressemble à une note grave qui n'existe pas : on vérifie que la note trouvée est vraiment dans le son.
function isThere(samples, at, note) {
  const f = 440 * 2 ** ((note - 69) / 12), size = Math.min(4096, samples.length - at), power = hz => {
    const w = 2 * Math.cos(2 * Math.PI * hz / RATE);
    let a = 0, b = 0;
    for (let i = 0; i < size; i++) [a, b] = [samples[at + i] * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / size)) + w * a - b, a];
    return a * a + b * b - w * a * b;
  };
  return power(f) > 0.03 * Math.max(...[2, 3, 4, 5, 6].map(k => power(f * k)));
}
// Les notes d'une mélodie jouée une note à la fois. Rend null pour de la parole, des accords ou du bruit.
async function melody(samples) {
  const hop = 320, notes = [], end = Math.min(samples.length, RATE * 120) - 1024;
  let heard = 0, loud = 0, drift = 0, now = null, before = 0;
  for (let at = 0, n = 0; at < end; at += hop, n++) {
    if (n % 400 === 0) await new Promise(r => setTimeout(r));
    let power = 0;
    for (let i = 0; i < 1024; i += 4) power += samples[at + i] ** 2;
    power = Math.sqrt(power / 256);
    const pitch = power > 0.006 ? pitchAt(samples, at) : null, note = pitch === null ? null : Math.round(pitch);
    if (power > 0.006) loud++;
    if (note !== null) { heard++; drift += Math.abs(pitch - note); }
    const again = now && note === now.note && power > before * 1.7; // la même note, frappée une deuxième fois
    if (now && (note !== now.note || again)) { if (now.frames > 3) notes.push(now); now = null; }
    if (note !== null) { now ||= { note, at: at / RATE, frames: 0 }; now.frames++; }
    before = power;
  }
  if (now?.frames > 3) notes.push(now);
  if (notes.length < 3 || heard < loud * 0.6 || drift / heard > 0.17) return null;
  const long = notes.map(n => n.frames).sort((x, y) => x - y)[notes.length >> 1];
  return long < 5 || notes.filter(n => !isThere(samples, Math.round(n.at * RATE), n.note)).length > notes.length * 0.15 ? null : notes;
}

export async function listen(bytes, length) {
  const samples = await soundOf(bytes, length), secs = Math.max(length || 0, samples.length / RATE), parts = [];
  for (let at = 0; at < Math.min(samples.length, LISTEN_MAX * RATE); at += PART_SECS * RATE) {
    const part = samples.subarray(at, at + PART_SECS * RATE);
    if (part.length > RATE / 4 && levels(part, 200).some(x => x > 0.002)) parts.push({ from: at / RATE, to: (at + part.length) / RATE, data: await base64(wav(part)) });
  }
  const top = levels(samples, 200).reduce((x, y) => Math.max(x, y), 0), peak = samples.reduce((x, y) => Math.max(x, Math.abs(y)), 0), notes = await melody(samples);
  const facts = [
    peak > 0.995 ? 'Le son sature (il touche le maximum).' : top < 0.01 ? 'Le son est presque muet.' : '',
    notes && `Notes mesurées, une seule à la fois (C4 est le do du milieu) : ${notes.slice(0, 200).map(n => `${noteName(n.note)} à ${n.at.toFixed(2)} s`).join(', ')}.`
  ].filter(Boolean).join('\n');
  return { secs, parts, facts };
}

// === VIDÉOS : quelques images, réparties sur toute la durée ===
async function openVideo(blob) {
  const video = document.createElement('video'), url = URL.createObjectURL(blob);
  Object.assign(video, { muted: true, playsInline: true, preload: 'auto', src: url });
  await new Promise((ok, no) => { video.onloadeddata = ok; video.onerror = () => no(wrong('ce navigateur ne sait pas ouvrir cette vidéo')); setTimeout(() => no(wrong('cette vidéo ne s\'ouvre pas')), 20000); video.load(); video.play().catch(() => {}); }); // sans play(), un iPhone ne charge rien
  video.pause();
  if (!Number.isFinite(video.duration)) { video.currentTime = 1e6; await new Promise(r => { video.ondurationchange = r; setTimeout(r, 3000); }); }
  return { video, secs: Number.isFinite(video.duration) ? video.duration : 0, close: () => { video.removeAttribute('src'); video.load(); URL.revokeObjectURL(url); } };
}
const seek = (video, at) => new Promise(done => { video.onseeked = () => done(); setTimeout(done, 4000); video.currentTime = at; });
async function inspectVideo(file) {
  const { video, secs, close } = await openVideo(file);
  try {
    await seek(video, Math.min(1, secs / 3));
    const w = video.videoWidth, h = video.videoHeight;
    return { keep: file, secs, w, h, thumb: paint(video, { sw: w, sh: h, max: 360 }).toDataURL('image/jpeg', 0.6) };
  } finally { close(); }
}
async function viewVideo(bytes, { images: max }) {
  const { video, secs, close } = await openVideo(new Blob([bytes])), images = [], n = Math.min(max, 8, Math.max(2, Math.ceil(secs / 2)));
  try {
    for (let i = 0; i < n; i++) {
      const at = secs * (i + 0.5) / n;
      await seek(video, at);
      images.push({ ...await jpeg(paint(video, { sw: video.videoWidth, sh: video.videoHeight, max: 1024 }), 0.75), label: `à ${at.toFixed(1)} s` });
    }
  } finally { close(); }
  return { images, text: '' };
}

// === TOUT ENSEMBLE ===
const INSPECT = {
  image: inspectImage, pdf: inspectPdf, audio: inspectAudio, video: inspectVideo,
  midi: async file => { const { secs, count } = midiText(await file.arrayBuffer()); return { keep: file, secs, count }; },
  dossier: async file => ({ keep: file, count: unzip(await file.arrayBuffer()).length }),
  document: async file => { if (!(await documentText(await file.arrayBuffer(), extOf(file.name))).trim()) throw wrong('aucun texte trouvé dans ce document'); return { keep: file }; },
  texte: async file => (decode(await file.arrayBuffer()) === null ? { kind: 'autre', keep: file } : { keep: file })
};
export async function inspect(file) {
  const kind = kindOf(file.name, file.type), better = OLD[extOf(file.name)];
  if (better) throw wrong(`vos agents ne savent pas lire ce format. Enregistrez-le en ${better}, puis envoyez-le`);
  return { kind, name: file.name, ...await INSPECT[kind](file) };
}

async function viewAny(name, bytes, q, kind = kindOf(name)) {
  const chars = q.chars ?? 40000;
  if (kind === 'image') { const seen = await viewImage(typed(bytes, name)); return extOf(name) === 'svg' ? { ...seen, text: `${seen.text}\nSon code :\n${decode(bytes).slice(0, chars)}` } : seen; }
  if (kind === 'pdf') return viewPdf(bytes, { ...q, chars });
  if (kind === 'video') return viewVideo(bytes, q);
  if (kind === 'dossier') return viewFolder(bytes, { ...q, chars });
  if (kind === 'audio') return { images: [], text: '', sound: true };
  const text = kind === 'midi' ? midiText(bytes).text : kind === 'document' ? await documentText(bytes, extOf(name)) : decode(bytes);
  return text === null ? { images: [], text: '', closed: true } : inPages(text, { ...q, chars });
}
export const view = (f, bytes, q) => viewAny(f.name, bytes, q, f.kind === 'autre' ? 'texte' : f.kind);
export const entriesOf = bytes => unzip(bytes);
