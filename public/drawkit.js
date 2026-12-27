// ============================================================
// LES DESSINS PEINTS (<canvas>) : pour la page, ce n'est qu'une image. Ici, chaque coup de pinceau est noté pendant qu'elle dessine :
// le patron peut donc prendre la clé de sol, une note ou une lettre à part, et sa retouche tient d'une image à l'autre.
// Cette fonction n'est pas appelée ici : son texte est recopié dans la page de la maquette, avant tout le reste (voir mockups.js).
//   live : la maquette est ouverte en grand, on note tout. Sinon, on rejoue seulement les retouches déjà faites (saved).
//   Une retouche : { dessin (chemin du canvas), trait, taille ou texte, rang, sur, tous, x, y, s, r, cache, ecrit, couleur, image, nom, par }.
//   Un coup de pinceau se reconnaît à son allure et à son rang dans l'image, pas à sa place : une note qui défile reste la même.
// ============================================================
function drawKit(live, saved, pathOf) {
  const P = CanvasRenderingContext2D.prototype, Path = window.Path2D, SVGNS = 'http://www.w3.org/2000/svg', raw = {}, books = new WeakMap(), known = new WeakMap(), ID = new DOMMatrix();
  const INK = { fill: 'fillStyle', fillRect: 'fillStyle', fillText: 'fillStyle', stroke: 'strokeStyle', strokeRect: 'strokeStyle', strokeText: 'strokeStyle', drawImage: '' };
  const OUTLINE = ['moveTo', 'lineTo', 'bezierCurveTo', 'quadraticCurveTo', 'arc', 'arcTo', 'ellipse', 'rect', 'roundRect', 'closePath'];
  const SHADE = ['globalAlpha', 'globalCompositeOperation', 'filter', 'shadowColor', 'shadowBlur', 'shadowOffsetX', 'shadowOffsetY'];
  const LINE = ['lineWidth', 'lineCap', 'lineJoin', 'miterLimit', 'lineDashOffset'], FONT = ['font', 'textAlign', 'textBaseline', 'direction', 'letterSpacing', 'wordSpacing', 'fontKerning'];
  const PROPS = Object.fromEntries(Object.entries(INK).map(([name, ink]) => [name, [...SHADE, ink || 'imageSmoothingEnabled', ...(/^stroke/.test(name) ? LINE : []), ...(/Text$/.test(name) ? FONT : [])].filter(p => p in P)]));
  let rules = saved;

  // === LE CARNET D'UN CANVAS ===
  const bookOf = c => { let b = books.get(c.canvas); if (!b) books.set(c.canvas, b = { c, list: [], named: [], path: [], m: null, clips: [], stack: [], rules: null, tick: -1, k: 0, shots: 0 }); return b; };
  const matrix = b => (b.m ||= b.c.getTransform());
  const scaleOf = b => (b.k ||= b.c.canvas.width / (b.c.canvas.clientWidth || b.c.canvas.width || 1));
  function rulesOf(b) {
    if (b.rules) return b.rules;
    if (!rules.length) return b.rules = [];
    if (!b.c.canvas.isConnected) return [];
    const path = pathOf(b.c.canvas);
    return b.rules = rules.filter(r => r.dessin === path).map(r => ({ ...r, i: 0, j: 0 }));
  }
  function fresh(b) { // une nouvelle image commence
    if (b.list[0]?.fn) b.named = b.list;
    b.list = [];
    b.k = 0;
    b.shots++;
    for (const r of b.rules || []) r.i = r.j = 0;
  }
  const covers = (b, [x, y, w, h]) => {
    const m = matrix(b), { width, height } = b.c.canvas, u = [m.a * x + m.c * y + m.e, m.a * (x + w) + m.c * (y + h) + m.e], v = [m.b * x + m.d * y + m.f, m.b * (x + w) + m.d * (y + h) + m.f];
    return Math.min(...u) < 2 && Math.min(...v) < 2 && Math.max(...u) > width - 2 && Math.max(...v) > height - 2;
  };
  const target = ([img, ...a]) => (a.length > 4 ? a.slice(4) : [a[0], a[1], a[2] ?? (img.naturalWidth || img.videoWidth || img.width || 0), a[3] ?? (img.naturalHeight || img.videoHeight || img.height || 0)]);
  function whoDraws() { // la fonction de la page qui dessine : drawClef, drawNote…
    const lines = (new Error().stack || '').split('\n'), at = lines.reduce((n, l, i) => (l.includes('retoucheDessin') ? i : n), 0);
    return lines.slice(at + 1, at + 5).map(l => (/^\s*at (?:new |async )?([\w$.]+)[^(]*\(/.exec(l) || /^([\w$.]+)@/.exec(l))?.[1]?.replace(/^.*\./, '')).filter(Boolean);
  }

  const hook = (name, make) => { if (P[name]) { raw[name] = P[name]; P[name] = make(raw[name]); } };
  hook('beginPath', f => function () { bookOf(this).path = []; return f.call(this); });
  for (const name of OUTLINE) hook(name, f => function (...a) { const b = bookOf(this); b.path.push([name, a, matrix(b)]); return f.apply(this, a); });
  for (const name of ['translate', 'rotate', 'scale', 'transform', 'setTransform', 'resetTransform']) hook(name, f => function (...a) { bookOf(this).m = null; return f.apply(this, a); });
  hook('save', f => function () { const b = bookOf(this); b.stack.push([b.m, b.clips]); return f.call(this); });
  hook('restore', f => function () { const b = bookOf(this), was = b.stack.pop(); if (was) [b.m, b.clips] = was; return f.call(this); });
  hook('clip', f => function (...a) { const b = bookOf(this), own = a[0] instanceof Path; b.clips = [...b.clips, { own, path: own ? a[0] : b.path, n: b.path.length, m: matrix(b), rule: (own ? a[1] : a[0]) || 'nonzero' }]; return f.apply(this, a); });
  const blank = b => { fresh(b); Object.assign(b, { path: [], m: null, clips: [], stack: [] }); };
  hook('reset', f => function () { blank(bookOf(this)); return f.call(this); });
  for (const side of ['width', 'height']) {
    const own = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, side);
    Object.defineProperty(HTMLCanvasElement.prototype, side, { ...own, set(v) { own.set.call(this, v); const b = books.get(this); if (b) blank(b); } });
  }
  hook('clearRect', f => function (...a) {
    const b = bookOf(this);
    if (covers(b, a)) fresh(b);
    else if (live) { // une partie seulement est effacée
      const o = reach({ name: 'fillRect', args: a, m: matrix(b), s: {} });
      b.list = b.list.filter(d => { const r = reach(d); return r.x < o.x - 1 || r.y < o.y - 1 || r.x + r.w > o.x + o.w + 1 || r.y + r.h > o.y + o.h + 1; });
      for (const r of b.rules || []) r.i = r.j = 0;
    }
    return f.apply(this, a);
  });
  for (const name of Object.keys(INK)) hook(name, f => function retoucheDessin(...a) {
    const b = bookOf(this), mine = rulesOf(b);
    if (!live && !mine.length) return f.apply(this, a);
    const now = document.timeline.currentTime;
    if ((name === 'fillRect' || name === 'drawImage') && covers(b, name === 'fillRect' ? a : target(a)) && (b.tick !== now || (name === 'fillRect' && this.fillStyle[0] === '#' && this.globalAlpha === 1))) fresh(b);
    b.tick = now;
    const s = {}, d = { name, args: a, s, m: matrix(b), clips: b.clips };
    for (const p of PROPS[name]) s[p] = this[p];
    if (/^stroke/.test(name)) d.dash = this.getLineDash();
    if (name === 'fill' || name === 'stroke') { d.own = a[0] instanceof Path; d.path = d.own ? a[0] : b.path; d.n = b.path.length; d.rule = d.own ? a[1] : a[0]; }
    if (/Text$/.test(name)) d.text = String(a[0]);
    if (live) {
      if (b.shots < 4 || b.shots % 40 === 0) d.fn = whoDraws();
      if (b.list.length > 6000) b.list.splice(0, 3000); // une page qui n'efface jamais
      b.list.push(d);
    }
    const r = mine.length ? ruleFor(b, d) : null;
    if (!r) return f.apply(this, a);
    if (!r.cache) redraw(this, b, d, r);
  });
  window.Path2D = new Proxy(Path, { construct(T, a, N) { const p = Reflect.construct(T, a, N); known.set(p, a[0] instanceof Path ? [['addPath', [a[0]], ID]] : a[0] ? [['svg', String(a[0]), ID]] : []); return p; } });
  for (const name of [...OUTLINE, 'addPath']) { const f = Path.prototype[name]; if (f) Path.prototype[name] = function (...a) { known.get(this)?.push([name, a, ID]); return f.apply(this, a); }; }

  // === OÙ SE TROUVE CE COUP DE PINCEAU, en pixels du canvas ===
  let pen, ruler;
  const boxes = new Map();
  function svgBox(d) {
    if (boxes.has(d)) return boxes.get(d);
    if (!ruler) { ruler = document.createElementNS(SVGNS, 'svg'); ruler.style.cssText = 'position:absolute;width:0;height:0;visibility:hidden'; }
    if (!ruler.isConnected) document.documentElement.append(ruler);
    const p = ruler.appendChild(document.createElementNS(SVGNS, 'path'));
    p.setAttribute('d', d);
    const b = p.getBBox();
    p.remove();
    boxes.set(d, b);
    return b;
  }
  function letters(d) {
    pen ||= document.createElement('canvas').getContext('2d');
    for (const p of FONT) if (d.s[p] !== undefined) pen[p] = d.s[p];
    const t = pen.measureText(d.text);
    return [d.args[1] - t.actualBoundingBoxLeft, d.args[2] - t.actualBoundingBoxAscent, t.actualBoundingBoxLeft + t.actualBoundingBoxRight, t.actualBoundingBoxAscent + t.actualBoundingBoxDescent];
  }
  function follow(steps, n, M, put, frame) {
    let cur = [0, 0];
    for (const [name, a, m0] of n < steps.length ? steps.slice(0, n) : steps) {
      const m = M ? M.multiply(m0) : m0, at = (x, y) => [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f], go = p => { cur = p; put(...p); };
      if (name === 'moveTo' || name === 'lineTo') go(at(a[0], a[1]));
      else if (name === 'rect' || name === 'roundRect') frame(m, a[0], a[1], a[2], a[3]);
      else if (name === 'svg') { const b = svgBox(a); frame(m, b.x, b.y, b.width, b.height); }
      else if (name === 'addPath') follow(known.get(a[0]) || [], 1 / 0, a[1] ? m.multiply(DOMMatrix.fromMatrix(a[1])) : m, put, frame);
      else if (name === 'arcTo') { put(...at(a[0], a[1])); go(at(a[2], a[3])); }
      else if (name === 'quadraticCurveTo' || name === 'bezierCurveTo') {
        const p = [cur];
        for (let i = 0; i < a.length; i += 2) p.push(at(a[i], a[i + 1]));
        for (let i = 1; i <= 12; i++) { let q = p; while (q.length > 1) q = q.slice(1).map(([x, y], j) => [q[j][0] + (x - q[j][0]) * i / 12, q[j][1] + (y - q[j][1]) * i / 12]); put(...q[0]); }
        cur = p.at(-1);
      } else if (name === 'arc' || name === 'ellipse') {
        const [x, y, rx, ry, turn, from, to, back] = name === 'arc' ? [a[0], a[1], a[2], a[2], 0, a[3], a[4], a[5]] : a, all = Math.PI * 2;
        let sweep = to - from;
        if (Math.abs(sweep) >= all && Boolean(back) === sweep < 0) sweep = back ? -all : all;
        else { sweep %= all; if (back && sweep > 0) sweep -= all; if (!back && sweep < 0) sweep += all; }
        for (let i = 0; i <= 24; i++) { const g = from + sweep * i / 24, u = rx * Math.cos(g), v = ry * Math.sin(g); go(at(x + u * Math.cos(turn) - v * Math.sin(turn), y + u * Math.sin(turn) + v * Math.cos(turn))); }
      }
    }
  }
  function reach(d) {
    if (d.box) return d.box;
    const { m, name, args } = d, b = [1 / 0, 1 / 0, -1 / 0, -1 / 0];
    const put = (x, y) => { if (x < b[0]) b[0] = x; if (y < b[1]) b[1] = y; if (x > b[2]) b[2] = x; if (y > b[3]) b[3] = y; };
    const frame = (t, x, y, w, h) => { for (const [u, v] of [[x, y], [x + w, y], [x, y + h], [x + w, y + h]]) put(t.a * u + t.c * v + t.e, t.b * u + t.d * v + t.f); };
    if (d.path) follow(d.own ? known.get(d.path) || [] : d.path, d.own ? 1 / 0 : d.n, d.own ? m : null, put, frame);
    else frame(m, ...(d.text !== undefined ? letters(d) : name === 'drawImage' ? target(args) : args));
    const half = /^stroke/.test(name) ? d.s.lineWidth * Math.sqrt(Math.abs(m.a * m.d - m.b * m.c)) / 2 : 0;
    return d.box = b[0] <= b[2] ? { x: b[0] - half, y: b[1] - half, w: b[2] - b[0] + half * 2, h: b[3] - b[1] + half * 2 } : { x: 0, y: 0, w: 0, h: 0 };
  }

  // === RECONNAÎTRE UN COUP DE PINCEAU D'UNE IMAGE À L'AUTRE ===
  const inkOf = d => (d.name === 'drawImage' ? (d.args[0].currentSrc || d.args[0].src || '').split('/').pop().slice(-60) : typeof d.s[INK[d.name]] === 'string' ? d.s[INK[d.name]] : 'dégradé');
  const lookOf = d => (d.look ||= `${d.name} ${inkOf(d)} ${d.s.font || ''}`.trim());
  const sizeOf = (b, d) => { const r = reach(d), k = scaleOf(b); return [Math.round(r.w / k), Math.round(r.h / k)]; };
  const near = (a, b) => [0, 1].every(i => Math.abs(a[i] - b[i]) <= Math.max(2, b[i] * 0.04));
  const alike = (b, r, d) => (d.text !== undefined ? r.texte === d.text : Boolean(r.taille) && near(sizeOf(b, d), r.taille));
  function ruleFor(b, d) {
    let found = null;
    for (const r of b.rules) {
      if (r.trait !== lookOf(d)) continue;
      const like = alike(b, r, d), j = r.j++, i = like ? r.i++ : -1;
      if (r.tous ? like || d.text !== undefined : like ? i === r.rang : r.sur === 1 && !j) found = r;
    }
    return found;
  }

  // === REPEINDRE ===
  const set = (c, m) => raw.setTransform.call(c, m.a, m.b, m.c, m.d, m.e, m.f);
  function trace(c, steps, n, E) {
    raw.beginPath.call(c);
    for (let i = 0; i < n; i++) { const [name, a, m] = steps[i]; set(c, E ? E.multiply(m) : m); raw[name].apply(c, a); }
  }
  function stamp(c, d, E, words) { // le même coup de pinceau, déplacé de E
    if (d.path && !d.own) trace(c, d.path, d.n, E);
    set(c, E ? E.multiply(d.m) : d.m);
    raw[d.name].apply(c, d.path ? (d.own ? d.args : d.rule ? [d.rule] : []) : words === undefined ? d.args : [words, ...d.args.slice(1)]);
  }
  function dress(c, d, B) { // le pinceau tel qu'il était : couleurs, police, zone de dessin
    for (const q of d.clips) {
      if (!q.own) trace(c, q.path, q.n, B);
      set(c, B ? B.multiply(q.m) : q.m);
      raw.clip.apply(c, q.own ? [q.path, q.rule] : [q.rule]);
    }
    for (const p in d.s) c[p] = d.s[p];
    if (d.dash) c.setLineDash(d.dash);
  }
  const pictures = new Map();
  const drawingOf = (svg, ink) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="${SVGNS}" width="96" height="96" viewBox="0 0 24 24" fill="none" stroke="${ink}" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round">${svg.replace(/currentColor/g, ink)}</svg>`)}`;
  function pictureOf(src, ink, canvas) {
    const url = src.svg ? drawingOf(src.svg, ink) : src.src;
    if (!pictures.has(url)) { const i = new Image(); i.onload = () => { if (live) repaint(canvas); }; i.src = url; pictures.set(url, i); }
    return pictures.get(url);
  }
  function effect(c, b, d, r, B) {
    const o = reach(d), k = scaleOf(b), x = o.x + o.w / 2, y = o.y + o.h / 2;
    let E = new DOMMatrix().translate(x + r.x * k, y + r.y * k).rotate(r.r || 0).scale(r.s ?? 1).translate(-x, -y);
    if (B) E = B.multiply(E);
    if (r.couleur && INK[d.name]) c[INK[d.name]] = r.couleur;
    if (!r.image) return stamp(c, d, E, r.ecrit);
    const pic = pictureOf(r.image, r.couleur || (inkOf(d)[0] === '#' ? inkOf(d) : '#3340A8'), b.c.canvas), f = pic.naturalWidth && Math.min(r.image.w * k / pic.naturalWidth, r.image.h * k / pic.naturalHeight);
    if (!f) return;
    set(c, E);
    raw.drawImage.call(c, pic, x - pic.naturalWidth * f / 2, y - pic.naturalHeight * f / 2, pic.naturalWidth * f, pic.naturalHeight * f);
  }
  function redraw(c, b, d, r) {
    raw.save.call(c);
    effect(c, b, d, r);
    raw.restore.call(c);
    if (d.path && !d.own) { raw.save.call(c); trace(c, b.path, b.path.length); raw.restore.call(c); } // la page peut encore se servir de son tracé
  }
  function wipe(canvas) {
    const { c } = books.get(canvas);
    raw.save.call(c);
    set(c, ID);
    raw.clearRect.call(c, 0, 0, canvas.width, canvas.height);
    raw.restore.call(c);
  }
  function repaint(canvas) { // la même image, avec les retouches du moment
    const b = books.get(canvas);
    if (!b || canvas.retouche) return;
    wipe(canvas);
    const mine = rulesOf(b);
    for (const r of mine) r.i = r.j = 0;
    for (const d of b.list) {
      const r = mine.length ? ruleFor(b, d) : null;
      if (r?.cache) continue;
      raw.save.call(b.c);
      dress(b.c, d);
      if (r) effect(b.c, b, d, r); else stamp(b.c, d);
      raw.restore.call(b.c);
    }
    raw.save.call(b.c);
    trace(b.c, b.path, b.path.length);
    raw.restore.call(b.c);
  }

  // === POUR LA RETOUCHE : l'image du moment, coup de pinceau par coup de pinceau (tailles en pixels de la page) ===
  const NAMES = [[/bass.?clef|clef.?fa/i, 'Clé de fa'], [/clef|treble|cle.?sol/i, 'Clé de sol'], [/note|head|tile|block/i, 'Note'], [/stem|flag|beam/i, 'Queue de note'], [/staff|stave|port[ée]e/i, 'Ligne de portée'], [/key|touche|piano|clavier/i, 'Touche'], [/heart|life|lives|c(oe|œ)ur|vie/i, 'Cœur'], [/judge|hit|cursor|play.?line/i, 'Repère'], [/score|xp|point/i, 'Score'], [/progress|bar/i, 'Barre'], [/star|[ée]toile/i, 'Étoile'], [/back|bg|sky|fond/i, 'Fond'], [/mascot|noto/i, 'Noto'], [/button|btn|bouton/i, 'Bouton']];
  function shapeOf(d, long) { // sans nom de fonction qui l'explique : sa forme
    const has = n => (d.own ? known.get(d.path) || [] : (d.path || []).slice(0, d.n)).some(([name]) => name === n);
    if (d.name === 'drawImage') return 'Image';
    if (/Rect$/.test(d.name) || has('rect') || has('roundRect')) return 'Rectangle';
    if (has('ellipse')) return 'Note';
    if (has('arc')) return 'Rond';
    return has('bezierCurveTo') || has('quadraticCurveTo') || has('svg') ? 'Dessin' : long ? 'Ligne' : 'Trait';
  }
  function scene(canvas) {
    const b = books.get(canvas);
    if (!b?.list.length) return null;
    const dessin = pathOf(canvas), k = scaleOf(b), W = canvas.width, H = canvas.height, looks = new Map(), out = [], start = { ...b, rules: saved.filter(r => r.dessin === dessin).map(r => ({ ...r, i: 0, j: 0 })) };
    for (const d of b.list) {
      const o = reach(d), trait = lookOf(d), taille = sizeOf(b, d), same = looks.get(trait) || looks.set(trait, []).get(trait), rule = ruleFor(start, d);
      const p = { d, b, dessin, trait, ...(d.text !== undefined ? { texte: d.text } : { taille }), rang: same.filter(x => (d.text !== undefined ? x.texte === d.text : near(x.taille, taille))).length, same, rule, k, encre: d.name === 'drawImage' ? '' : inkOf(d), x: o.x / k, y: o.y / k, w: o.w / k, h: o.h / k };
      same.push(p);
      const ink = d.s[INK[d.name]], unseen = !d.s.globalAlpha || (typeof ink === 'string' && /, 0\)$/.test(ink)) || d.s.globalCompositeOperation === 'destination-out' || (d.text !== undefined && !d.text.trim());
      if (unseen || o.x > W || o.y > H || o.x + o.w < 0 || o.y + o.h < 0 || !(o.w || o.h)) continue;
      p.fn = d.fn || b.named.find(x => lookOf(x) === trait && (d.text !== undefined ? x.text === d.text : near(sizeOf(b, x), taille)))?.fn || [];
      p.big = o.w > W * 0.92 && o.h > H * 0.75;
      p.long = o.w > W * 0.5 || o.h > H * 0.5;
      const named = p.fn.length && NAMES.find(([re]) => re.test(p.fn[0]))?.[1];
      p.name = d.text !== undefined ? d.text : p.big ? 'Fond' : named && (p.long || !/^(Ligne de portée|Fond|Barre)$/.test(named)) ? named : shapeOf(d, p.long);
      out.push(p);
    }
    return out;
  }
  // Les coups de pinceau qui se suivent et se touchent forment une seule chose : une clé de sol, une note avec sa queue.
  function bunches(list) {
    const all = [];
    for (const p of list) {
      const touch = p.long ? [] : all.slice(-8).filter(g => !g.long && String(g[0].fn[0] || '') === String(p.fn[0] || '') && g.some(q => p.x < q.x + q.w + 2 && q.x < p.x + p.w + 2 && p.y < q.y + q.h + 2 && q.y < p.y + p.h + 2));
      const g = [...touch.flat(), p], x = Math.min(...g.map(q => q.x)), y = Math.min(...g.map(q => q.y)), w = Math.max(...g.map(q => q.x + q.w)) - x, h = Math.max(...g.map(q => q.y + q.h)) - y, { width, height } = p.b.c.canvas;
      if (touch.length && !(w > width / p.k * 0.6 && h > height / p.k * 0.6)) { for (const t of touch) all.splice(all.indexOf(t), 1); all.push(Object.assign(g, { box: { x, y, w, h } })); }
      else all.push(Object.assign([p], { long: p.long, box: p }));
    }
    return all;
  }
  // Son portrait seul, sur une petite feuille. words, couleur : ce que le patron a changé.
  function portrait(p, sheet, words, couleur) {
    const { b, k } = p, d = words === undefined ? p.d : { ...p.d, text: words, args: [words, ...p.d.args.slice(1)], box: null }, o = reach(d);
    const pad = Math.ceil(d.s.shadowColor && !/, 0\)$/.test(d.s.shadowColor) ? d.s.shadowBlur + Math.max(Math.abs(d.s.shadowOffsetX), Math.abs(d.s.shadowOffsetY)) : 0) + 2;
    const { width: W, height: H } = b.c.canvas, x = Math.max(o.x, -W) - pad, y = Math.max(o.y, -H) - pad, w = Math.min(o.x + o.w, W * 2) + pad - x, h = Math.min(o.y + o.h, H * 2) + pad - y;
    sheet.width = Math.max(1, Math.ceil(w));
    sheet.height = Math.max(1, Math.ceil(h));
    sheet.style.cssText = `position:absolute;left:${x / k - p.x}px;top:${y / k - p.y}px;width:${sheet.width / k}px;height:${sheet.height / k}px;max-width:none;max-height:none;margin:0;padding:0;border:0;background:none`;
    const c = sheet.getContext('2d', { willReadFrequently: true }), B = new DOMMatrix().translate(-x, -y);
    raw.save.call(c);
    dress(c, d, B);
    c.globalCompositeOperation = 'source-over';
    if (couleur && INK[d.name]) c[INK[d.name]] = couleur;
    stamp(c, d, B);
    raw.restore.call(c);
  }
  return { scene, bunches, portrait, repaint, wipe, near, drawingOf, use(list) { rules = list; for (const c of document.querySelectorAll('canvas')) if (books.has(c)) books.get(c).rules = null; } };
}
