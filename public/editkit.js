// ============================================================
// RETOUCHER UN VISUEL, CÔTÉ PAGE : ce qui se passe à l'intérieur du cadre fermé (le menu est dans edit.js).
// Cette fonction n'est pas appelée ici : son texte est recopié dans la page de la maquette, avant tout le reste.
// Elle choisit, déplace, agrandit, tourne, remplace, ajoute et enlève. La page d'origine reste intacte :
// chaque retouche est notée à part, donc tout s'annule, et edit.js l'écrit ensuite dans le code de la page.
//   Un élément s'appelle « n12 » (numéro dans le code), « p#jeux > div:nth-child(2) » (créé par le script de la page) ou « a1 » (ajouté).
// ============================================================
function editKit() {
  const tell = data => parent.postMessage(data, '*'), MARK = '--retouche:1';
  let on = false, k = 1, picked = null, over = null, touched = false; // k : taille d'un pixel de l'écran du patron dans cette page

  // === LE TEMPS : il s'arrête pendant la retouche, et reprend où il en était ===
  const real = { raf: requestAnimationFrame.bind(window), later: setTimeout.bind(window), every: setInterval.bind(window), now: performance.now.bind(performance), date: Date.now };
  const waiting = [], paused = [];
  let since = 0, lost = 0;
  const whenOn = fn => () => { if (on) waiting.push(fn); else fn(); };
  window.requestAnimationFrame = cb => real.raf(whenOn(() => cb(performance.now())));
  window.setTimeout = (cb, ms, ...a) => real.later(typeof cb === 'function' ? whenOn(() => cb(...a)) : cb, ms);
  window.setInterval = (cb, ms, ...a) => real.every(() => { if (!on && typeof cb === 'function') cb(...a); }, ms);
  performance.now = () => (on ? since : real.now()) - lost;
  Date.now = () => Math.round(real.date() - lost - (on ? real.now() - since : 0));
  function freeze() {
    since = real.now();
    on = true;
    document.querySelectorAll('audio,video').forEach(x => x.pause());
    for (const a of document.getAnimations()) {
      try { if (a.effect.getComputedTiming().endTime === Infinity) { if (a.playState === 'running') { a.pause(); paused.push(a); } } else a.finish(); } catch { /* elle continue */ }
    }
  }
  function thaw() {
    lost += real.now() - since;
    on = false;
    paused.splice(0).forEach(a => a.play());
    waiting.splice(0).forEach(fn => fn());
  }

  // === LES ÉLÉMENTS ===
  const SKIP = 'script,style,link,meta,template,title,br,wbr,source,track,defs,symbol';
  const boxOf = el => el.getBoundingClientRect();
  const isSeen = el => { const r = boxOf(el); return r.width > 1 && r.height > 1 && r.right > 0 && r.left < innerWidth && (el.checkVisibility ? el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) : true); };
  const isBig = el => { const r = boxOf(el); return r.width > innerWidth * 0.92 && r.height > innerHeight * 0.75; };
  const textIn = el => { const list = [...el.childNodes].filter(n => n.nodeType === 3 && n.data.trim()); return list.length === 1 ? list[0] : null; };
  const short = (s, n = 40) => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n).trimEnd()}…` : t; };
  const isEmoji = el => !el.children.length && /^\p{Extended_Pictographic}[\p{Extended_Pictographic}\u200d\ufe0f]*$/u.test(el.textContent.trim());
  const isBack = el => !el.textContent.trim() && !el.children.length && /url\(/.test(getComputedStyle(el).backgroundImage);
  const clickable = el => { // le bouton ou la carte sur laquelle on appuie
    let found = null;
    for (let e = el; e && e !== document.body; e = e.parentElement) {
      if (e.matches('button,a,[role=button],[onclick],label,summary')) return e;
      if (getComputedStyle(e).cursor === 'pointer') found = e; else if (found) break;
    }
    return found;
  };
  // Ce qu'on prend quand on touche ici : un dessin entier, jamais un trait du dessin.
  const unit = el => {
    if (!el || el === document.documentElement || el === document.body) return null;
    let top = null;
    for (let e = el; e && e !== document.body; e = e.parentElement) if (e.localName === 'svg' || e.matches('[data-piano]')) top = e;
    return top || (el.matches(SKIP) ? null : el);
  };
  const kindOf = el => {
    if (el.matches('[data-piano]')) return 'piano';
    if (/^(img|svg)$/.test(el.localName) || isEmoji(el) || isBack(el)) return 'image';
    if (/^(canvas|video|iframe)$/.test(el.localName)) return 'dessin';
    if (el.matches('button,a,[role=button],input,select,textarea') || clickable(el) === el) return 'bouton';
    return textIn(el) ? 'texte' : 'bloc';
  };
  const said = el => short(el.getAttribute('aria-label') || el.getAttribute('alt') || el.getAttribute('title') || el.querySelector?.('title')?.textContent || el.innerText || el.value || el.placeholder);
  function labelOf(el) {
    const own = said(el);
    if (own) return own;
    for (let e = el.parentElement; e && e !== document.body && !isBig(e); e = e.parentElement) if (said(e)) return said(e); // « près de Jouer »
    return '';
  }
  const pathOf = el => { // pour un élément que le script de la page a créé
    const parts = [];
    for (let e = el; e; e = e.parentElement) {
      if (e === document.body) { parts.unshift('body'); break; }
      if (e.id && document.querySelectorAll(`#${CSS.escape(e.id)}`).length === 1) { parts.unshift(`#${CSS.escape(e.id)}`); break; }
      parts.unshift(`${e.localName}:nth-child(${[...e.parentElement.children].indexOf(e) + 1})`);
    }
    return parts.join(' > ');
  };
  const items = new Map(); // tout ce qui a été touché : nom -> fiche
  const byNode = el => [...items.values()].find(it => it.node === el || it.el === el);
  const nameIt = el => {
    const n = el.getAttribute('data-n');
    return n && document.querySelectorAll(`[data-n="${n}"]`).length === 1 ? `n${n}` : `p${pathOf(el)}`;
  };
  const find = id => items.get(id)?.node || (id === 'body' ? document.body : id[0] === 'n' ? document.querySelector(`[data-n="${id.slice(1)}"]`) : id[0] === 'p' ? document.querySelector(id.slice(1)) : null);

  // === UNE FICHE : l'élément, comment il était, comment il est ===
  // st : { x, y, s, r, hide, text, src, home } = déplacé, taille, angle, enlevé, texte, image, rangé ailleurs dans la page
  const cleanCss = css => (css || '').split(MARK)[0].replace(/[;\s]*$/, '');
  const num = (v, other) => { const x = parseFloat(v); return Number.isFinite(x) ? x : other; };
  const round = (n, d = 1) => Math.round(n * 10 ** d) / 10 ** d;
  function inkOf(el) { // la couleur d'une icône, pour que la nouvelle ait la même
    if (el.localName === 'svg') {
      for (const s of el.querySelectorAll('path,circle,rect,line,polyline,polygon,ellipse,use')) {
        const c = getComputedStyle(s), ink = [c.stroke, c.fill].find(x => x && x !== 'none' && !/^url|, 0\)$/.test(x));
        if (ink) return ink;
      }
    }
    return /\/i-[\w-]+\.svg/.test(el.src || '') ? '#3340A8' : getComputedStyle(el).color;
  }
  function take(el) {
    const known = byNode(el);
    if (known) return known;
    const [x, y] = (el.style.translate || '').split(' '), cs = getComputedStyle(el), r = boxOf(el);
    const st = { x: num(x, 0), y: num(y, 0), s: num(el.style.scale, 1), r: num(el.style.rotate, 0) };
    const it = {
      id: nameIt(el), el, node: el, kind: kindOf(el), name: labelOf(el), start: st, st, css0: cleanCss(el.getAttribute('style')), text0: textIn(el)?.data,
      src0: el.localName === 'img' ? el.getAttribute('data-nom') || el.getAttribute('src') : '', ink: inkOf(el), back: isBack(el),
      w: el.offsetWidth || num(cs.width, r.width), h: el.offsetHeight || num(cs.height, r.height),
      inline: cs.display === 'inline' && !/^(img|svg|canvas|video|input|select|textarea)$/.test(el.localName), loose: cs.position === 'static'
    };
    items.set(it.id, it);
    return it;
  }

  const moved = (it, st) => st.x !== 0 || st.y !== 0 || st.s !== 1 || st.r !== 0;
  // Ce qu'on ajoute au style de l'élément. edit.js l'écrit tel quel dans le code de la page.
  function cssOf(it, st) {
    const swapped = st.src && !it.added, svg = st.src?.svg;
    const list = [
      st.home?.css, swapped && !it.back && `width:${round(it.w)}px;height:${round(it.h)}px;object-fit:contain;flex:none`, svg && `color:${it.ink}`,
      it.back && st.src && `background-image:url("${st.src.src}");background-size:contain;background-repeat:no-repeat;background-position:center`,
      moved(it, st) && !st.home && `${it.inline ? 'display:inline-block;' : ''}${it.loose ? 'position:relative;' : ''}z-index:9`,
      (st.x || st.y) && `translate:${round(st.x)}px ${round(st.y)}px`, st.s !== 1 && `scale:${round(st.s, 3)}`, st.r && `rotate:${round(st.r)}deg`, st.hide && 'display:none!important'
    ].filter(Boolean);
    return list.length ? `${MARK};${list.join(';')}` : '';
  }
  const shown = css => (css || '').replace(/url\("(joint\/[^"]+)"\)/, (all, src) => `url("${urls.get(src) || src}")`);
  const urls = new Map(); // images du patron : joint/abc-chat.png -> data:
  const SVG = shapes => { const t = document.createElement('template'); t.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${shapes}</svg>`; return t.content.firstElementChild; };
  function nodeFor(it, src) {
    if (!src || it.back || (it.el?.localName === 'img' && !src.svg)) return it.el;
    const made = src.svg ? SVG(src.svg) : new Image();
    if (!src.svg) { made.alt = src.name || ''; made.src = urls.get(src.src) || src.src; made.draggable = false; }
    for (const a of ['class', 'id', 'aria-label']) if (it.el?.hasAttribute(a)) made.setAttribute(a, it.el.getAttribute(a));
    return made;
  }

  function apply(it, st) {
    const src = JSON.stringify(st.src || null);
    if (src !== it.srcNow) { // une autre image, ou celle d'origine
      const node = nodeFor(it, st.src);
      if (node !== it.node) { it.node?.replaceWith(node); it.node = node; }
      if (node === it.el && node?.localName === 'img') { const s = st.src?.src || it.src0Live || node.src; it.src0Live ||= node.src; node.src = urls.get(s) || s; }
      it.srcNow = src;
    }
    const home = st.home ? find(st.home.id) || document.body : null;
    if (home && it.home !== home) {
      if (!it.slot && it.node.parentNode && !it.added) { // sa place reste vide, pour que rien d'autre ne bouge
        it.slot = it.node.cloneNode(true);
        for (const x of [it.slot, ...it.slot.querySelectorAll('*')]) { x.removeAttribute('id'); x.removeAttribute('data-n'); }
        it.slot.setAttribute('style', `${cleanCss(it.slot.getAttribute('style'))};visibility:hidden!important`);
        it.node.before(it.slot);
      }
      if (st.home.rel) home.style.position = 'relative';
      home.append(it.node);
    } else if (!home && it.slot) { it.slot.replaceWith(it.node); it.slot = null; }
    it.home = home;
    it.st = st;
    const css = [it.added ? '' : it.css0, shown(cssOf(it, st))].filter(Boolean).join(';');
    if (css) it.node.setAttribute('style', css); else it.node.removeAttribute('style');
    for (const [id, own] of st.home?.kids || it.kids || []) {
      const kid = find(id);
      if (kid) kid.setAttribute('style', st.home ? `${cleanCss(kid.getAttribute('style'))};${MARK};${own}` : cleanCss(kid.getAttribute('style')));
    }
    it.kids = st.home?.kids;
    const words = !st.src && it.text0 !== undefined && textIn(it.el);
    if (words) words.data = st.text ?? it.text0;
  }

  // === ANNULER, RÉTABLIR ===
  let past = [], future = [];
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  function commit(list) { // [{ it, before }]
    const step = list.map(({ it, before }) => ({ it, before, after: it.st })).filter(x => !same(x.before, x.after));
    if (!step.length) return;
    past.push(step);
    future = [];
    report();
  }
  function change(it, more) { const before = it.st; apply(it, { ...before, ...more }); commit([{ it, before }]); }
  function travel(from, to, side) {
    const step = from.pop();
    if (!step) return;
    for (const x of side === 'before' ? [...step].reverse() : step) apply(x.it, x[side]);
    to.push(step);
    if (picked && (picked.st.hide || !picked.node.isConnected)) choose(null); else tellChoice();
    report();
  }
  const isChanged = it => (it.added ? !it.st.hide : !same(it.st, it.start));
  // Tout ce qu'edit.js doit savoir pour écrire les retouches dans la page et les raconter à l'agent.
  const opsNow = () => [...items.values()].filter(isChanged).map(it => {
    const { id, added, kind, name, src0, start, st, text0, back } = it, r = boxOf(it.node);
    return { id, kind, name, st, css: cssOf(it, st), ...(added && { added }), ...(src0 && { src0: short(src0, 80) }), ...(back && { back }), ...(text0 !== undefined && { text0 }),
      by: { x: round(st.x - (added ? 0 : start.x), 0), y: round(st.y - (added ? 0 : start.y), 0), s: round(st.s / (added ? 1 : start.s), 2), r: round(st.r - (added ? 0 : start.r), 0) },
      ...(r.width && { at: { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2), w: Math.round(r.width), h: Math.round(r.height) } }) };
  });
  const report = () => { touched = true; tell({ retouche: 'change', ops: opsNow(), undo: past.length, redo: future.length, page: [innerWidth, innerHeight] }); };

  // Remet les retouches gardées d'une fois précédente.
  function restore(ops) {
    for (const op of ops) {
      if (op.added) addNode(op.st.src, op.st, op.id);
      else { const el = find(op.id); if (el) apply(take(el), op.st); }
    }
    report();
  }

  // === AJOUTER, SORTIR D'UN CADRE ===
  let count = 0;
  function addNode(src, st, id) {
    count = Math.max(count + 1, Number(id?.slice(1)) || 0);
    const it = { id: id || `a${count}`, added: { w: src.w, h: src.h }, el: null, node: null, kind: 'image', name: src.name || '', start: { x: 0, y: 0, s: 1, r: 0, hide: true }, st: null, css0: '', ink: src.ink || '#3340A8', w: src.w, h: src.h };
    it.node = it.el = nodeFor(it, src);
    it.srcNow = JSON.stringify(src);
    items.set(it.id, it);
    apply(it, st);
    return it;
  }
  const scrolls = el => el.scrollHeight > el.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(el).overflowY);
  // Où accrocher un élément posé ici : ce qui défile sous lui, sinon l'écran affiché, sinon la page.
  function homeAt(x, y, above) {
    let el = above || document.elementsFromPoint(x, y).find(e => e !== host);
    for (; el && el !== document.body && el !== document.documentElement; el = el.parentElement) {
      const r = boxOf(el), wide = r.width > innerWidth * 0.8 && r.height > innerHeight * 0.55;
      if (el.closest('svg,button,a,[data-piano]') || !wide) continue;
      if (scrolls(el) || getComputedStyle(el).position !== 'static') return { el, id: byNode(el)?.id || nameIt(el), rel: getComputedStyle(el).position === 'static' };
    }
    return { el: document.body, id: 'body', rel: false };
  }
  function placeCss(home, x, y, w, h) { // x, y : le coin en haut à gauche, à l'écran
    const r = home.id === 'body' ? { x: -scrollX, y: -scrollY, w: innerWidth } : { x: boxOf(home.el).x + home.el.clientLeft - home.el.scrollLeft, y: boxOf(home.el).y + home.el.clientTop - home.el.scrollTop, w: home.el.clientWidth };
    return `position:absolute;left:${round((x - r.x) / r.w * 100, 2)}%;top:${round(y - r.y)}px;right:auto;bottom:auto;margin:0;width:${round(w)}px;height:${round(h)}px;z-index:9`;
  }
  function add(src) {
    const w = src.svg ? 48 : Math.min(src.w || 120, 140), h = src.svg ? 48 : w * (src.h || 120) / (src.w || 120), fit = Math.min(1, 180 / h);
    const x = innerWidth / 2 - w * fit / 2, y = innerHeight / 2 - h * fit / 2, home = homeAt(innerWidth / 2, innerHeight / 2);
    const st = { x: 0, y: 0, s: 1, r: 0, src: { ...src, w: round(w * fit), h: round(h * fit) }, home: { id: home.id, rel: home.rel, css: placeCss(home, x, y, w * fit, h * fit) } };
    const it = addNode(st.src, st);
    commit([{ it, before: { ...st, hide: true } }]);
    choose(it.node);
  }

  // Un élément tiré hors de la zone qui le contient y serait coupé : on l'accroche plus haut dans la page, avec le même aspect.
  const clipOf = it => {
    if (it.id[0] === 'p') return null; // créé par le script de la page : il ne peut pas changer de place dans le code
    for (let e = it.node.parentElement; e && e !== document.body && e !== document.documentElement; e = e.parentElement) {
      if (!/visible/.test(getComputedStyle(e).overflowX) && !isBig(e)) return e;
      if (scrolls(e)) return e;
    }
    return null;
  };
  const inside = (a, b) => a.left >= b.left - 1 && a.right <= b.right + 1 && a.top >= b.top - 1 && a.bottom <= b.bottom + 1;
  const PLACE = /^(top|left|right|bottom|inset|margin|position|z-index|translate|scale|rotate|transform-origin|perspective-origin|min-|max-|-webkit-|-moz-|caret|outline|column-rule|row-rule|text-emphasis|text-decoration-color)|-(block|inline)(-|$)|^(block|inline)-size$/;
  const look = el => {
    const cs = getComputedStyle(el), o = {}, bare = !parseFloat(cs.borderTopWidth) && !parseFloat(cs.borderBottomWidth) && !parseFloat(cs.borderLeftWidth), plain = /^(img|canvas|video)$/.test(el.localName);
    for (const p of cs) if (!PLACE.test(p) && !(bare && /^border-.*-color$/.test(p)) && !(plain && !/radius|filter|opacity|object|shadow|border|blend|width|height|background/.test(p))) o[p] = cs.getPropertyValue(p);
    return o;
  };
  function lift(it, clip) {
    const node = it.node, kids = [...node.querySelectorAll('[data-n]')].slice(0, 80), before = [node, ...kids].map(look), r = boxOf(node), { x, y } = it.st;
    const home = homeAt(0, 0, clip.parentElement), css = placeCss(home, r.x + (r.width - it.w) / 2 - x, r.y + (r.height - it.h) / 2 - y, it.w, it.h);
    apply(it, { ...it.st, home: { id: home.id, rel: home.rel, css } });
    const own = [node, ...kids].map((el, i) => Object.entries(look(el)).filter(([p, v]) => v !== before[i][p] && !(i === 0 && /^(width|height)$/.test(p))).map(([p]) => `${p}:${before[i][p]}`).join(';'));
    apply(it, { ...it.st, home: { ...it.st.home, css: [css, own[0]].filter(Boolean).join(';'), kids: kids.map((el, i) => [nameIt(el), own[i + 1]]).filter(([, c]) => c) } });
    const now = boxOf(node); // au pixel près
    apply(it, { ...it.st, x: it.st.x + r.x - now.x, y: it.st.y + r.y - now.y });
  }

  // === CHOISIR ===
  const host = document.createElement('retouche-cadre'), shade = host.attachShadow({ mode: 'closed' });
  host.style.cssText = 'all:initial;position:fixed;inset:0;z-index:2147483647;pointer-events:none;display:none';
  shade.innerHTML = `<style>
div{position:absolute;box-sizing:border-box}
.box{border:calc(2px*var(--k)) solid #2f9bff;border-radius:calc(4px*var(--k));box-shadow:0 0 0 calc(1px*var(--k)) #fff,inset 0 0 0 calc(1px*var(--k)) rgba(255,255,255,.7);pointer-events:auto;touch-action:none;cursor:move}
.box::before{content:'';position:absolute;inset:calc(-9px*var(--k))}
.grip{width:calc(28px*var(--k));height:calc(28px*var(--k));margin:calc(-14px*var(--k));border-radius:50%;border:calc(3px*var(--k)) solid #fff;background:#2f9bff;box-shadow:0 1px 6px rgba(0,0,0,.4);pointer-events:auto;touch-action:none;display:grid;place-items:center}
.grip::before{content:'';position:absolute;inset:calc(-9px*var(--k))}
.grip svg{width:70%;height:70%;fill:none;stroke:#fff;stroke-width:3;stroke-linecap:round;stroke-linejoin:round}
.size{cursor:nwse-resize}.turn{cursor:grab}
.over{border:calc(1.5px*var(--k)) dashed #2f9bff;border-radius:calc(4px*var(--k))}
.line{background:#ff3d81}
[hidden]{display:none!important}</style><div class="over" hidden></div><div class="line" id="v" hidden></div><div class="line" id="h" hidden></div><div class="box" hidden></div>
<div class="grip size" hidden><svg viewBox="0 0 24 24"><path d="M14 5h5v5M10 19H5v-5M19 5L5 19"/></svg></div><div class="grip turn" hidden><svg viewBox="0 0 24 24"><path d="M20 12a8 8 0 1 1-2.6-5.9L20 8.5M20 4v4.5h-4.5"/></svg></div>`;
  const part = q => shade.querySelector(q), frame = part('.box'), size = part('.size'), turn = part('.turn'), hover = part('.over'), lineV = part('#v'), lineH = part('#h');
  const put = (el, x, y, w, h) => { el.style.cssText = `left:${x}px;top:${y}px;${w === undefined ? '' : `width:${w}px;height:${h}px`}`; };

  function draw() {
    host.style.setProperty('--k', k);
    const none = !on || !picked || !picked.node?.isConnected;
    for (const el of [frame, size, turn]) el.hidden = none;
    if (none) return;
    const { st, w, h, node } = picked, r = boxOf(node), pad = 3 * k, cx = r.x + r.width / 2, cy = r.y + r.height / 2;
    const bw = (st.r ? w * st.s : r.width) + pad * 2, bh = (st.r ? h * st.s : r.height) + pad * 2, a = st.r * Math.PI / 180;
    put(frame, cx - bw / 2, cy - bh / 2, bw, bh);
    if (st.r) frame.style.transform = `rotate(${st.r}deg)`;
    const keep = (v, max) => Math.min(max - 16 * k, Math.max(16 * k, v)), at = (dx, dy) => [keep(cx + dx * Math.cos(a) - dy * Math.sin(a), innerWidth), keep(cy + dx * Math.sin(a) + dy * Math.cos(a), innerHeight)];
    const up = cy - bh / 2 - 34 * k > 14 * k ? -1 : 1; // la poignée pour tourner passe dessous s'il n'y a pas de place au-dessus
    put(size, ...at(bw / 2 + 8 * k, bh / 2 + 8 * k));
    put(turn, ...at(0, up * (bh / 2 + 34 * k)));
  }

  function choose(el) {
    picked = el ? take(el) : null;
    hover.hidden = true;
    draw();
    tellChoice();
  }
  const oneIcon = el => { const list = [...el.querySelectorAll('img,svg')].filter(x => !x.parentElement.closest('svg') && isSeen(x)); return list.length === 1 ? list[0] : null; };
  function tellChoice() {
    if (!picked) return tell({ retouche: 'choix', item: null });
    const { id, kind, name, st, text0, node, el } = picked, icon = kind !== 'image' && oneIcon(node);
    tell({ retouche: 'choix', item: {
      id, kind, name, src: thumbOf(node), deep: Boolean(node.parentElement && !isBig(node.parentElement) && node.parentElement !== document.body),
      swap: kind === 'image' ? 'image' : icon ? 'icone' : '', ...(text0 !== undefined && !st.src && id[0] === 'n' && kind !== 'image' && el === node && { text: (st.text ?? text0).trim() })
    } });
  }

  // Une image de l'élément, pour le menu.
  function thumbOf(el) {
    if (el.localName === 'img') return el.currentSrc || el.src;
    if (el.localName !== 'svg') { const m = isBack(el) && /url\("?([^")]+)"?\)/.exec(getComputedStyle(el).backgroundImage); return m ? m[1] : ''; }
    const copy = el.cloneNode(true), from = [el, ...el.querySelectorAll('*')], to = [copy, ...copy.querySelectorAll('*')];
    from.forEach((x, i) => {
      const c = getComputedStyle(x);
      for (const p of ['fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'opacity', 'fill-opacity', 'stroke-dasharray']) if (c.getPropertyValue(p)) to[i].setAttribute(p, c.getPropertyValue(p));
      to[i].removeAttribute('class');
      to[i].removeAttribute('style');
    });
    for (const u of copy.querySelectorAll('use')) { // un dessin rangé ailleurs dans la page
      const target = document.querySelector((u.getAttribute('href') || u.getAttribute('xlink:href') || '#').replace(/^#$/, 'nada'));
      if (target && !el.contains(target)) copy.append(Object.assign(document.createElementNS('http://www.w3.org/2000/svg', 'defs'), { innerHTML: target.outerHTML }));
    }
    const r = boxOf(el);
    if (!copy.getAttribute('viewBox')) copy.setAttribute('viewBox', `0 0 ${r.width} ${r.height}`);
    copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    for (const [a, v] of [['width', 64], ['height', 64]]) copy.setAttribute(a, v);
    return `data:image/svg+xml,${encodeURIComponent(copy.outerHTML)}`.slice(0, 60000);
  }

  // Tout ce qui est à l'écran, dans l'ordre de la page.
  function listAll() {
    const out = [];
    for (const el of document.body.querySelectorAll('*')) {
      if (out.length > 160) break;
      if (unit(el) !== el || el === host || el.matches(SKIP) || !isSeen(el) || isBig(el)) continue;
      const kind = kindOf(el), cs = getComputedStyle(el);
      if (kind === 'bloc' && !(cs.backgroundColor !== 'rgba(0, 0, 0, 0)' || cs.backgroundImage !== 'none' || cs.boxShadow !== 'none' || parseFloat(cs.borderTopWidth))) continue;
      if (kind === 'texte' && clickable(el)) continue; // le bouton est déjà dans la liste
      out.push({ id: byNode(el)?.id || nameIt(el), kind, name: labelOf(el), own: Boolean(said(el)), ...(kind === 'image' && { src: thumbOf(el), file: (el.getAttribute('data-nom') || el.getAttribute('src') || '').slice(0, 120) }) });
    }
    return out;
  }

  // Le doigt est gros : une petite icône juste à côté passe avant le fond.
  function pick(x, y, finger) {
    let el = unit(document.elementsFromPoint(x, y).find(e => e !== host));
    if (finger && (!el || isBig(el) || kindOf(el) === 'bloc')) {
      const near = [...document.body.querySelectorAll('img,svg,button,a,input')].filter(e => unit(e) === e && isSeen(e)).map(e => { const r = boxOf(e); return { e, d: Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom)) }; }).filter(n => n.d < 12 * k).sort((a, b) => a.d - b.d)[0];
      if (near) el = near.e;
    }
    if (!el || isBig(el)) return null;
    const whole = clickable(el);
    if (!whole || whole === el || isBig(whole)) return el;
    if (!picked || !whole.contains(picked.node)) return whole; // d'abord le bouton entier
    const chain = []; // puis, en touchant encore, ce qu'il contient
    for (let e = el; e && e !== whole.parentElement; e = e.parentElement) chain.unshift(e);
    const at = chain.indexOf(picked.node);
    return at < 0 ? el : chain.slice(at + 1).find(e => e === el || e.children.length > 1 || textIn(e)) || whole;
  }

  // === DÉPLACER, AGRANDIR, TOURNER ===
  let act = null; // le geste en cours
  function linesFor(it) {
    const xs = [innerWidth / 2], ys = [innerHeight / 2], add3 = r => { xs.push(r.left, r.left + r.width / 2, r.right); ys.push(r.top, r.top + r.height / 2, r.bottom); };
    const p = it.node.parentElement;
    if (p) add3(boxOf(p));
    let n = 0;
    for (const el of document.body.querySelectorAll('img,svg,button,a,input,h1,h2,h3,p,[role=button],[data-piano]')) {
      if (n > 120) break;
      if (unit(el) !== el || el.contains(it.node) || it.node.contains(el) || !isSeen(el)) continue;
      add3(boxOf(el));
      n++;
    }
    return { xs, ys };
  }
  function begin(e, what) {
    const it = picked, r = boxOf(it.node), cx = r.x + r.width / 2, cy = r.y + r.height / 2;
    act = { what, it, before: it.st, x: e.clientX, y: e.clientY, r, cx, cy, from: what === 'turn' ? Math.atan2(e.clientY - cy, e.clientX - cx) : Math.hypot(e.clientX - cx, e.clientY - cy), lines: what === 'move' && linesFor(it), clip: what === 'move' && !it.st.home && clipOf(it), on: false };
  }
  function drag(e) {
    const { what, it, before, r, cx, cy, from, clip } = act;
    let dx = e.clientX - act.x, dy = e.clientY - act.y;
    if (!act.on && Math.hypot(dx, dy) < (e.pointerType === 'touch' ? 6 : 3) * k) return;
    act.on = true;
    hover.hidden = true;
    if (what === 'size') {
      let s = Math.max(0.15, Math.min(12, before.s * Math.hypot(e.clientX - cx, e.clientY - cy) / Math.max(4, from)));
      if (Math.abs(s - 1) < 0.04) s = 1;
      apply(it, { ...before, s });
    } else if (what === 'turn') {
      let a = before.r + (Math.atan2(e.clientY - cy, e.clientX - cx) - from) * 180 / Math.PI;
      a = ((Math.round(a) % 360) + 540) % 360 - 180;
      for (const stop of [-180, -135, -90, -45, 0, 45, 90, 135, 180]) if (Math.abs(a - stop) <= 4) a = stop === -180 ? 180 : stop; // droit, à l'équerre
      apply(it, { ...before, r: a });
    } else {
      const near = (list, spots) => { let best = null; for (const line of list) for (const s of spots) { const d = line - s; if (Math.abs(d) <= 5 * k && (!best || Math.abs(d) < Math.abs(best.d))) best = { d, line }; } return best; };
      const sx = !e.altKey && near(act.lines.xs, [r.left + dx, r.left + dx + r.width / 2, r.right + dx]), sy = !e.altKey && near(act.lines.ys, [r.top + dy, r.top + dy + r.height / 2, r.bottom + dy]);
      if (sx) { dx += sx.d; put(lineV, sx.line - k / 2, 0, k, innerHeight); }
      if (sy) { dy += sy.d; put(lineH, 0, sy.line - k / 2, innerWidth, k); }
      lineV.hidden = !sx;
      lineH.hidden = !sy;
      const base = it.st.home && !before.home ? act.lifted : before;
      apply(it, { ...it.st, x: base.x + dx, y: base.y + dy });
      if (clip && !it.st.home && !inside(boxOf(it.node), boxOf(clip))) {
        lift(it, clip);
        act.lifted = { x: it.st.x - dx, y: it.st.y - dy };
      }
    }
    draw();
  }
  function drop() {
    const a = act;
    act = null;
    lineV.hidden = lineH.hidden = true;
    if (!a?.on) return false;
    if (a.clip && a.it.st.home && inside(boxOf(a.it.node), boxOf(a.clip))) { // finalement il est resté chez lui
      const at = boxOf(a.it.node);
      apply(a.it, { ...a.before });
      const back = boxOf(a.it.node);
      apply(a.it, { ...a.before, x: a.before.x + at.x - back.x, y: a.before.y + at.y - back.y });
    }
    commit([{ it: a.it, before: a.before }]);
    draw();
    return true;
  }
  for (const [el, what] of [[frame, 'move'], [size, 'size'], [turn, 'turn']]) {
    el.addEventListener('pointerdown', e => {
      if (e.button) return;
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      begin(e, what);
    });
    el.addEventListener('pointermove', e => { if (act) drag(e); });
    el.addEventListener('pointerup', e => { const first = act?.fresh; if (!drop() && what === 'move' && !first) { frame.style.pointerEvents = 'none'; const next = pick(e.clientX, e.clientY, e.pointerType === 'touch'); frame.style.pointerEvents = ''; choose(next); } });
    el.addEventListener('pointercancel', drop);
  }

  // Tout ce qui arrive à la page est retenu pendant la retouche : ses boutons ne réagissent plus.
  let dragged = false;
  const hold = e => { if (on && e.target !== host) { e.stopImmediatePropagation(); if (e.cancelable && !/^touch|^pointer/.test(e.type)) e.preventDefault(); } };
  for (const type of ['mousedown', 'mouseup', 'dblclick', 'touchstart', 'touchend', 'touchmove', 'mouseover', 'mouseenter', 'mouseout', 'pointerover', 'pointerout', 'submit', 'dragstart', 'focusin', 'input', 'change', 'keyup', 'keypress']) addEventListener(type, hold, { capture: true, passive: type.startsWith('touch') });
  addEventListener('pointerdown', e => {
    if (!on || e.target === host) return;
    hold(e);
    if (e.pointerType !== 'mouse' || e.button) return;
    const el = picked?.node.contains(e.target) ? picked.node : pick(e.clientX, e.clientY);
    if (!el) return;
    const fresh = el !== picked?.node;
    if (fresh) choose(el);
    begin(e, 'move');
    act.fresh = fresh;
    frame.setPointerCapture(e.pointerId); // la souris peut sortir de l'écran pendant le geste, et y être relâchée
  }, true);
  addEventListener('pointermove', e => {
    if (!on || e.target === host) return;
    hold(e);
    if (act) return drag(e);
    if (e.pointerType !== 'mouse') return;
    const el = pick(e.clientX, e.clientY);
    if (el === over) return;
    over = el;
    hover.hidden = !el || el === picked?.node;
    if (el) { const r = boxOf(el); put(hover, r.x, r.y, r.width, r.height); }
  }, true);
  for (const type of ['pointerup', 'pointercancel']) addEventListener(type, e => { if (!on || e.target === host) return; hold(e); if (act) dragged = drop(); }, true);
  addEventListener('click', e => {
    if (!on || e.target === host) return;
    hold(e);
    if (dragged) { dragged = false; return; }
    if (e.pointerType !== 'mouse') choose(pick(e.clientX, e.clientY, true));
    else if (!pick(e.clientX, e.clientY)) choose(null);
  }, true);
  addEventListener('scroll', () => { hover.hidden = true; draw(); }, true);
  addEventListener('resize', draw);
  addEventListener('keydown', e => {
    if (!on) return;
    e.stopImmediatePropagation();
    const step = e.shiftKey ? 10 : 1, arrows = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key], ctrl = e.ctrlKey || e.metaKey;
    if (ctrl && /^[zZ]$/.test(e.key)) { e.preventDefault(); if (e.shiftKey) travel(future, past, 'after'); else travel(past, future, 'before'); }
    else if (ctrl && /^[yY]$/.test(e.key)) { e.preventDefault(); travel(future, past, 'after'); }
    else if (e.key === 'Escape') { if (picked) choose(null); else tell({ fermer: true }); }
    else if (picked && arrows) { e.preventDefault(); change(picked, { x: picked.st.x + arrows[0], y: picked.st.y + arrows[1] }); draw(); }
    else if (picked && (e.key === 'Delete' || e.key === 'Backspace')) { e.preventDefault(); remove(); }
  }, true);

  // === LES BOUTONS DU MENU ===
  function remove() { const it = picked; choose(null); change(it, { hide: true }); }
  const orders = {
    commence(d) { k = d.k || 1; if (!on) freeze(); host.style.display = 'block'; if (!host.isConnected) document.documentElement.append(host); draw(); tell({ retouche: 'liste', list: listAll() }); report(); },
    arrete() { choose(null); host.style.display = 'none'; if (on) thaw(); },
    zoom(d) { k = d.k; draw(); },
    restaure(d) { for (const [src, url] of d.urls || []) urls.set(src, url); restore(d.ops); if (!on) touched = false; },
    liste() { tell({ retouche: 'liste', list: listAll() }); },
    choisir(d) { const el = find(d.id); if (!el) return; el.scrollIntoView({ block: 'nearest', inline: 'nearest' }); choose(el); },
    autour() { const up = picked?.node.parentElement; if (up && up !== document.body && !isBig(up)) choose(unit(up)); },
    taille(d) { if (picked) { change(picked, { s: Math.max(0.15, Math.min(12, picked.st.s * d.by)) }); draw(); } },
    tourner(d) { if (picked) { change(picked, { r: ((picked.st.r + d.by) % 360 + 540) % 360 - 180 }); draw(); } },
    centrer() { // au milieu de la largeur de l'écran
      if (!picked) return;
      const r = boxOf(picked.node);
      change(picked, { x: picked.st.x + innerWidth / 2 - r.x - r.width / 2 });
      draw();
    },
    texte(d) { // en direct pendant qu'on tape, une seule étape à annuler à la fin
      if (!picked) return;
      picked.typing ||= picked.st;
      apply(picked, { ...picked.st, text: d.value });
      draw();
      if (d.done) { const before = picked.typing; picked.typing = null; commit([{ it: picked, before }]); }
    },
    remplacer(d) {
      if (!picked) return;
      if (d.src.url) { urls.set(d.src.src, d.src.url); delete d.src.url; }
      const el = picked.kind === 'image' ? picked.node : oneIcon(picked.node), it = el && take(el);
      if (!it) return;
      change(it, { src: { ...d.src, ...(it.added && { w: it.w, h: it.h }) } });
      draw();
      tellChoice();
    },
    ajouter(d) { if (d.src.url) { urls.set(d.src.src, d.src.url); delete d.src.url; } add(d.src); },
    enlever() { if (picked) remove(); },
    annuler() { travel(past, future, 'before'); draw(); },
    retablir() { travel(future, past, 'after'); draw(); },
    zero() {
      const list = [...items.values()].filter(isChanged).map(it => ({ it, before: it.st }));
      choose(null);
      for (const { it } of list) apply(it, it.added ? { ...it.st, hide: true } : it.start);
      commit(list);
    }
  };
  addEventListener('message', e => { if (e.source === parent && Object.hasOwn(orders, e.data?.retouche)) orders[e.data.retouche](e.data); });

  // === LES RETOUCHES SUR CE QUE LE SCRIPT DE LA PAGE CRÉE : reposées à chaque fois qu'il le recrée ===
  let rules = [];
  function replay() {
    for (const rule of rules) {
      const el = document.querySelector(rule.path);
      if (!el || el.retouche === rule) continue;
      el.retouche = rule;
      el.setAttribute('style', [cleanCss(el.getAttribute('style')), rule.css].filter(Boolean).join(';'));
      if (rule.src) { const it = { el, ink: '' }, node = nodeFor(it, rule.src); if (node === el) el.src = rule.src.src; else { node.setAttribute('style', el.getAttribute('style')); node.retouche = rule; el.replaceWith(node); } }
    }
  }
  addEventListener('DOMContentLoaded', () => {
    try { rules = JSON.parse(document.querySelector('script[data-retouches]')?.textContent || '[]'); } catch { rules = []; }
    if (!rules.length) return;
    replay();
    new MutationObserver(() => { if (!on) replay(); }).observe(document.body, { childList: true, subtree: true });
  });
}
