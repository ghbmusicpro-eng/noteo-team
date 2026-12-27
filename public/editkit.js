// ============================================================
// RETOUCHER UN VISUEL, CÔTÉ PAGE : ce qui se passe à l'intérieur du cadre fermé (le menu est dans edit.js).
// Cette fonction n'est pas appelée ici : son texte est recopié dans la page de la maquette, avant tout le reste.
// Tout ce qui se voit se prend à part : un bouton et ce qu'il contient, un trait d'un dessin SVG, un coup de pinceau d'un <canvas>
// (voir drawkit.js), une touche du piano et sa lettre, un ::before, le fond. La page d'origine reste intacte :
// chaque retouche est notée à côté, donc tout s'annule, et edit.js l'écrit ensuite dans le code de la page.
//   Noms : « n12 » (numéro dans le code), « p#jeux > div:nth-child(2) » (créé par le script de la page), « a1 » (ajouté), « body »,
//   « d[…] » et « g[…] » (coup de pinceau, groupe de coups de pinceau), « bafter@n12 » (le ::after de n12).
// ============================================================
function editKit(drawKit, live, saved) {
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
  const SKIP = 'script,style,link,meta,template,title,br,wbr,source,track,defs,symbol,clipPath,mask,linearGradient,radialGradient,stop,filter,retouche-dessin', WHOLE = 'svg,[data-piano],retouche-groupe', SVGNS = 'http://www.w3.org/2000/svg', SHAPE = /^(path|circle|rect|line|polyline|polygon|ellipse|text|tspan|use|image)$/;
  const boxOf = el => el.getBoundingClientRect();
  const isSeen = el => { const r = boxOf(el); return Math.max(r.width, r.height) > 1.5 && (Math.min(r.width, r.height) > 0.3 || Boolean(el.ownerSVGElement)) && r.right > 0 && r.left < innerWidth && (el.checkVisibility ? el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) : true); };
  const isBig = el => { if (el === document.body) return true; if (el.pieces) return Boolean(el.piece?.big); const r = boxOf(el); return r.width > innerWidth * 0.92 && r.height > innerHeight * 0.75; };
  const isWide = el => { const r = boxOf(el); return r.width > innerWidth * 0.55 && r.width * r.height > innerWidth * innerHeight * 0.12; };
  const ownWords = el => [...el.childNodes].filter(n => n.nodeType === 3 && n.data.trim());
  const textIn = el => { const list = ownWords(el); return list.length === 1 ? list[0] : null; };
  const short = (s, n = 40) => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n).trimEnd()}…` : t; };
  const isEmoji = el => !el.children.length && /^\p{Extended_Pictographic}[\p{Extended_Pictographic}\u200d\ufe0f]*$/u.test(el.textContent.trim());
  const isBack = el => !el.textContent.trim() && !el.children.length && /url\(/.test(getComputedStyle(el).backgroundImage);
  const isClear = c => /, 0\)$|\/ 0\)$|^transparent$/.test(c);
  const isPainted = cs => !isClear(cs.backgroundColor) || cs.backgroundImage !== 'none' || cs.boxShadow !== 'none' || ['Top', 'Bottom', 'Left', 'Right'].some(x => parseFloat(cs[`border${x}Width`]) && !isClear(cs[`border${x}Color`]));
  const isSheer = cs => (cs.backgroundImage === 'none' ? isClear(cs.backgroundColor) || Number(/[,/] ?([\d.]+)\)$/.exec(/^rgba|\//.test(cs.backgroundColor) ? cs.backgroundColor : '')?.[1] ?? 1) < 0.75 : /transparent|rgba\(|\/ /.test(cs.backgroundImage) && !/url\(/.test(cs.backgroundImage));
  const paints = el => /^(img|canvas|video|iframe|input|textarea|select|button|progress|meter|hr|svg)$/.test(el.localName) || Boolean(el.ownerSVGElement) || el.matches('a,[role=button],[onclick],[data-piano] *') || ownWords(el).length > 0 || isPainted(getComputedStyle(el));
  const clickable = el => { // le bouton ou la carte sur laquelle on appuie
    let found = null;
    for (let e = el; e && e !== document.body; e = e.parentElement) {
      if (e.matches('button,a,[role=button],[onclick],label,summary')) return e;
      if (getComputedStyle(e).cursor === 'pointer') found = e; else if (found) break;
    }
    return found;
  };
  // Ce qu'on prend d'abord : un dessin entier, un piano entier. Ce qu'il contient se prend en touchant encore.
  const topOf = el => { let top = null; for (let e = el; e && e !== document.body; e = e.parentElement) if (e.matches(WHOLE)) top = e; return top; };
  const unit = el => (!el || el === document.documentElement || el === document.body || el.matches(SKIP) ? null : topOf(el) || el);
  const kindOf = el => {
    if (el.piece) return el.piece.big ? 'fond' : el.piece.texte !== undefined ? 'texte' : el.piece.d.name === 'drawImage' ? 'image' : 'dessin';
    if (el.pieces) return 'dessin';
    if (el.matches('[data-piano]')) return 'piano';
    if (el.localName === 'i' && el.dataset.midi) return 'touche';
    if (el.ownerSVGElement) return /^(text|tspan)$/.test(el.localName) ? 'texte' : 'trait';
    if (/^(img|svg)$/.test(el.localName) || isEmoji(el) || isBack(el)) return 'image';
    if (/^(canvas|video|iframe)$/.test(el.localName)) return 'dessin';
    if (isBig(el)) return 'fond';
    if (el.matches('button,a,[role=button],input,select,textarea') || clickable(el) === el) return 'bouton';
    return ownWords(el).length ? 'texte' : 'bloc';
  };
  const KEYS = ['Do', 'Do♯', 'Ré', 'Ré♯', 'Mi', 'Fa', 'Fa♯', 'Sol', 'Sol♯', 'La', 'La♯', 'Si'];
  const said = el => short(el.called || (el.localName === 'i' && el.dataset.midi && `Touche ${KEYS[el.dataset.midi % 12]}`) || el.getAttribute('aria-label') || el.getAttribute('alt') || el.getAttribute('title') || el.querySelector?.('title')?.textContent || el.innerText || (el.ownerSVGElement && el.textContent) || el.value || el.placeholder);
  function labelOf(el) {
    if (el.pieces) return el.called || '';
    if (isBig(el)) return el.getAttribute('aria-label') || '';
    const own = said(el);
    if (own) return own;
    if (el.ownerSVGElement) return el.closest('g[aria-label]')?.getAttribute('aria-label') || '';
    for (let e = el.parentElement; e && e !== document.body && !isBig(e); e = e.parentElement) if (said(e)) return said(e); // « près de Jouer »
    return '';
  }
  const tagOf = el => { const c = el.cloneNode(false); for (const a of ['style', 'data-n', 'data-nom', 'data-sans-before', 'data-sans-after']) c.removeAttribute(a); return c.outerHTML.replace(/>[\s\S]*$/, '>').slice(0, 110); }; // pour que l'agent le retrouve dans son code
  const isOurs = el => el.localName.startsWith('retouche-'), kin = el => [...el.children].filter(e => !isOurs(e));
  const pathOf = el => { // pour un élément que le script de la page a créé
    const parts = [];
    for (let e = el; e; e = e.parentElement) {
      if (e === document.body) { parts.unshift('body'); break; }
      if (e.id && document.querySelectorAll(`#${CSS.escape(e.id)}`).length === 1) { parts.unshift(`#${CSS.escape(e.id)}`); break; }
      if (!e.parentElement) break;
      parts.unshift(`${e.localName}:nth-child(${kin(e.parentElement).indexOf(e) + 1})`);
    }
    return parts.join(' > ');
  };
  const walk = path => path.split(' > ').reduce((el, part) => {
    if (!el || part === 'body') return el && document.body;
    if (part[0] === '#') return document.querySelector(part);
    const [, name, n] = /^([\w-]+):nth-child\((\d+)\)$/.exec(part) || [], e = n && el.children && kin(el)[n - 1];
    return e?.localName === name ? e : null;
  }, document);
  const items = new Map(); // tout ce qui a été touché : nom -> fiche
  const byNode = el => [...items.values()].find(it => it.node === el || it.el === el);
  const nameIt = el => {
    if (el === document.body) return 'body';
    if (el.pid) return el.pid;
    if (el.side) return `b${el.side}@${nameIt(el.parentElement)}`;
    const n = el.getAttribute('data-n');
    return n && document.querySelectorAll(`[data-n="${n}"]`).length === 1 ? `n${n}` : `p${pathOf(el)}`;
  };
  const find = id => {
    const node = items.get(id)?.node;
    if (node && (node.isConnected || id[0] === 'a')) return node;
    if (id === 'body') return document.body;
    if (id[0] === 'd' || id[0] === 'g') return locate(id);
    if (id[0] === 'b') return bouts.find(b => nameIt(b) === id) || null;
    return id[0] === 'n' ? document.querySelector(`[data-n="${id.slice(1)}"]`) : id[0] === 'p' ? walk(id.slice(1)) : null;
  };

  // === CE QUI EST PEINT (canvas, ::before, ::after) devient de vrais éléments, le temps de la retouche ===
  let sheets = [], bouts = [];
  const asleep = new Map(); // retouches d'une fois précédente, sur quelque chose qui n'est pas à l'écran en ce moment
  const lining = document.createElement('style'), boutLook = document.createElement('style');
  function locate(id) {
    const [dessin, trait, what, rang, n] = JSON.parse(id.slice(1));
    return sheets.flatMap(s => s.nodes).find(el => { const p = el.pieces[0]; return (id[0] === 'g') === !el.piece && (id[0] === 'd' || el.pieces.length === n) && p.dessin === dessin && p.trait === trait && p.rang === rang && (typeof what === 'string' ? p.texte === what : Boolean(p.taille) && art.near(p.taille, what)); }) || null;
  }
  const spotOf = p => [p.dessin, p.trait, p.texte ?? p.taille, p.rang];
  const absolute = (x, y, w, h) => `display:block;position:absolute;left:${x}px;top:${y}px;width:${w}px;height:${h}px`;
  function unfold(canvas) {
    const list = isSeen(canvas) && art.scene(canvas)?.filter(p => !p.rule?.cache);
    if (!list?.length) return;
    const cs = getComputedStyle(canvas), el = document.createElement('retouche-dessin'), nodes = [];
    el.style.cssText = `display:block;position:${cs.position === 'fixed' ? 'fixed' : 'absolute'};overflow:hidden;margin:0;left:0;top:0;width:${canvas.clientWidth}px;height:${canvas.clientHeight}px;z-index:${cs.zIndex};transform:${cs.transform};transform-origin:${cs.transformOrigin};opacity:${cs.opacity};border-radius:${cs.borderRadius}`;
    const make = (p, from) => {
      const t = p.el = document.createElement('retouche-trait');
      Object.assign(t, { piece: p, pieces: [p], called: p.name, pid: `d${JSON.stringify(spotOf(p))}` });
      t.setAttribute('style', absolute(p.x - from.x, p.y - from.y, p.w, p.h));
      art.portrait(p, t.appendChild(document.createElement('canvas')));
      nodes.push(t);
      return t;
    };
    for (const g of art.bunches(list)) {
      if (g.length === 1) { el.append(make(g[0], { x: 0, y: 0 })); continue; }
      const box = document.createElement('retouche-groupe'), { x, y, w, h } = g.box;
      Object.assign(box, { pieces: g, box: g.box, called: (g.find(p => p.name && p.texte === undefined) || g.find(p => p.name))?.name || '', pid: `g${JSON.stringify([...spotOf(g[0]), g.length])}` });
      box.setAttribute('style', absolute(x, y, w, h));
      for (const p of g) { p.group = box; box.append(make(p, g.box)); }
      nodes.push(box);
      el.append(box);
    }
    canvas.after(el);
    const a = boxOf(canvas), b = boxOf(el), z = a.width / canvas.offsetWidth || 1;
    el.style.left = `${(a.x - b.x) / z + canvas.clientLeft}px`;
    el.style.top = `${(a.y - b.y) / z + canvas.clientTop}px`;
    canvas.retouche = true;
    art.wipe(canvas);
    sheets.push({ canvas, el, nodes });
  }
  function solidify(host) {
    for (const side of ['before', 'after']) {
      const cs = getComputedStyle(host, `::${side}`), { content } = cs;
      if (/^(none|normal)$|url\(/.test(content) || cs.display === 'none') continue;
      const words = [...content.replace(/attr\(([\w-]+)\)/g, (all, a) => JSON.stringify(host.getAttribute(a) || '')).matchAll(/"((?:[^"\\]|\\.)*)"/g)].map(m => m[1].replace(/\\(.)/g, '$1')).join('');
      if (!(words.trim() || isPainted(cs)) || !isSeen(host)) continue;
      const node = document.createElement('retouche-bout');
      let css = '', pose = '';
      for (const p of cs) {
        if (/^(-webkit-)?(animation|transition)/.test(p)) continue;
        if (!/^(translate|scale|rotate)$/.test(p)) css += `${p}:${cs.getPropertyValue(p)};`; else if (cs[p] !== 'none') pose += `${p}:${cs[p]};`;
      }
      node.setAttribute('style', css + (pose && `${MARK};${pose}`));
      node.textContent = words;
      Object.assign(node, { side, called: words });
      host.setAttribute(`data-sans-${side}`, '');
      if (side === 'before') host.prepend(node); else host.append(node);
      bouts.push(node);
    }
  }
  function dressUp() {
    boutLook.textContent = '';
    lining.textContent = 'body *{pointer-events:auto!important}[data-sans-before]::before,[data-sans-after]::after{content:none!important}';
    document.head.append(lining, boutLook);
    for (const canvas of document.querySelectorAll('canvas')) unfold(canvas);
    for (const el of [...document.body.querySelectorAll('*')]) if (!el.matches(SKIP) && !el.ownerSVGElement && el.localName !== 'svg' && !isOurs(el) && !el.closest('retouche-dessin')) solidify(el);
    for (const it of items.values()) { // les fiches retrouvent leur élément
      if (it.node?.isConnected || it.added) continue;
      const el = find(it.id);
      if (!el) continue;
      Object.assign(it, { el, node: el, css0: cleanCss(el.getAttribute('style')), texts: textsOf(el), srcNow: undefined, seen: undefined, ...(el.pieces && { spot: { x: parseFloat(el.style.left), y: parseFloat(el.style.top), w: it.w, h: it.h } }) });
      apply(it, it.st);
    }
    for (const el of sheets.flatMap(s => s.nodes)) if (el.piece?.rule && !byNode(el)) { const it = take(el); it.srcNow = undefined; apply(it, it.st); }
    for (const [id, op] of [...asleep]) { const el = find(id); if (el) { asleep.delete(id); apply(take(el), op.st); } }
  }
  function undress() {
    const before = sheets;
    for (const { canvas, el } of sheets) { el.remove(); canvas.retouche = false; }
    for (const b of bouts) { b.parentElement?.removeAttribute(`data-sans-${b.side}`); b.remove(); }
    sheets = [];
    bouts = [];
    lining.remove();
    settle();
    for (const { canvas } of before) art.repaint(canvas);
  }
  const ruled = [];
  function settle() { // hors retouche, la page garde ce qu'il a changé : ses canvas, ses ::before, et ce que son script recrée
    const ops = opsNow();
    art.use([...saved.filter(r => r.dessin), ...ops.flatMap(op => op.rules || []).sort((a, b) => Boolean(b.tous) - Boolean(a.tous))]);
    boutLook.textContent = ops.filter(op => op.bout).map(op => `${op.bout.path}::${op.bout.side}{${op.bout.css}}`).join('\n');
    if (boutLook.textContent) document.head.append(boutLook);
    rules = [...ruled.filter(r => !ops.some(op => op.id === `p${r.path}`)), ...ops.filter(op => op.id[0] === 'p').map(op => ({ path: op.id.slice(1), css: op.css, words: op.swaps, src: op.st.src }))];
  }

  // === UNE FICHE : l'élément, comment il était, comment il est ===
  // st : { x, y, s, r, hide, text, src, home } = déplacé, taille, angle, enlevé, texte, image, rangé ailleurs dans la page
  // words : ses textes ; paint : ses couleurs ; lot : fait en même temps que tous les pareils ; tous : vaut aussi pour ceux qui arriveront.
  const bareCss = css => (css || '').split(MARK)[0].replace(/[;\s]*$/, '');
  function cleanCss(css) { // son style, avec ses retouches d'avant, sauf la place, la taille et l'angle
    if (!(css || '').includes(MARK)) return bareCss(css);
    const s = document.createElement('i').style;
    s.cssText = css;
    for (const p of ['translate', 'scale', 'rotate', '--pas', '--retouche']) s.removeProperty(p);
    return s.cssText.replace(/[;\s]*$/, '');
  }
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
  const textsOf = el => (el.piece?.texte !== undefined ? [{ data: el.piece.texte }] : ownWords(el));
  const startOf = el => { const r = el.piece?.rule; return r ? { x: r.x, y: r.y, s: r.s ?? 1, r: r.r || 0, ...(r.ecrit !== undefined && { words: { 0: r.ecrit } }), ...(r.couleur && { paint: { peint: r.couleur } }), ...(r.image && { src: r.image }) } : { x: 0, y: 0, s: 1, r: 0 }; };
  function geoOf(el, cs, st) { // un morceau d'un dessin SVG : son centre et son point d'appui, dans les mesures du dessin
    const r = boxOf(el), c = new DOMPoint(r.x + r.width / 2, r.y + r.height / 2).matrixTransform(el.parentNode.getScreenCTM().inverse()), b = cs.transformBox === 'fill-box' ? el.getBBox() : { x: 0, y: 0 }, [ox, oy] = cs.transformOrigin.split(' ').map(parseFloat);
    return { c: [c.x - st.x, c.y - st.y], o: [b.x + ox, b.y + oy] };
  }
  function take(el) {
    const known = byNode(el);
    if (known) return known;
    const [x, y] = (el.style.translate || '').split(' '), cs = getComputedStyle(el), r = boxOf(el), kind = kindOf(el), part = Boolean(el.ownerSVGElement), pas = el.style.getPropertyValue('--pas').trim().split(' ').map(Number), texts = textsOf(el);
    const st = el.pieces ? startOf(el) : part && pas.length === 4 ? { x: pas[0], y: pas[1], s: pas[2], r: pas[3] } : { x: num(x, 0), y: num(y, 0), s: num(el.style.scale, 1), r: num(el.style.rotate, 0) };
    const it = {
      id: nameIt(el), el, node: el, kind, name: labelOf(el), start: st, st, css0: cleanCss(el.getAttribute('style')), texts, words0: Object.assign(texts.map(n => n.data), /^(input|textarea)$/.test(el.localName) && { placeholder: el.getAttribute('placeholder'), value: el.getAttribute('value') }),
      src0: el.localName === 'img' ? el.getAttribute('data-nom') || el.getAttribute('src') : '', ink: inkOf(el), back: isBack(el) ? 'contain' : /^(fond|bloc)$/.test(kind) && !el.pieces ? 'cover' : '',
      w: el.offsetWidth || num(cs.width, r.width), h: el.offsetHeight || num(cs.height, r.height), ...(part && { geo: geoOf(el, cs, st) }),
      inline: cs.display === 'inline' && !/^(img|svg|canvas|video|input|select|textarea)$/.test(el.localName), loose: cs.position === 'static'
    };
    if (!el.pieces && !el.side && !it.src0 && (part ? !said(el) || kind === 'trait' : /^(bloc|fond|touche)$/.test(kind))) it.tag = tagOf(el);
    if (el.pieces) it.spot = { x: parseFloat(el.style.left), y: parseFloat(el.style.top), w: it.w, h: it.h };
    if (part) Object.assign(it, { w: r.width / st.s, h: r.height / st.s });
    items.set(it.id, it);
    return it;
  }

  const moved = (it, st) => st.x !== 0 || st.y !== 0 || st.s !== 1 || st.r !== 0;
  // Ce qu'on ajoute au style de l'élément. edit.js l'écrit tel quel dans le code de la page.
  function cssOf(it, st) {
    const swapped = st.src && !it.added && !it.back, svg = st.src?.svg, tint = Object.entries(st.paint || {}).filter(([p]) => p !== 'peint').map(([p, c]) => `${p}:${c}`).join(';');
    if (it.geo) {
      const { c, o } = it.geo, a = st.r * Math.PI / 180, vx = c[0] - o[0], vy = c[1] - o[1], x = st.x + vx - st.s * (vx * Math.cos(a) - vy * Math.sin(a)), y = st.y + vy - st.s * (vx * Math.sin(a) + vy * Math.cos(a));
      const list = [moved(it, st) && `--pas:${[st.x, st.y, st.s, st.r].map(n => round(n, 3)).join(' ')};translate:${round(x, 3)}px ${round(y, 3)}px;scale:${round(st.s, 3)};rotate:${round(st.r)}deg`, svg && `color:${it.ink}`, tint, st.hide && 'display:none!important'].filter(Boolean);
      return list.length ? `${MARK};${list.join(';')}` : '';
    }
    const list = [
      st.home?.css, swapped && it.el?.pieces ? (({ x, y, w, h }) => `left:${round(x + (w - st.src.w) / 2)}px;top:${round(y + (h - st.src.h) / 2)}px;width:${st.src.w}px;height:${st.src.h}px;object-fit:contain`)(it.spot) : swapped && `width:${round(it.w)}px;height:${round(it.h)}px;object-fit:contain;flex:none`, svg && `color:${it.ink}`, tint,
      it.back && st.src && `background-image:url("${svg ? art.drawingOf(svg, it.ink) : st.src.src}");background-size:${it.back};background-repeat:no-repeat;background-position:center`,
      moved(it, st) && !st.home && !it.el?.pieces && `${it.inline ? 'display:inline-block;' : ''}${it.loose ? 'position:relative;' : ''}z-index:9`,
      (st.x || st.y) && `translate:${round(st.x)}px ${round(st.y)}px`, st.s !== 1 && `scale:${round(st.s, 3)}`, st.r && `rotate:${round(st.r)}deg`, st.hide && 'display:none!important'
    ].filter(Boolean);
    return list.length ? `${MARK};${list.join(';')}` : '';
  }
  const shown = css => (css || '').replace(/url\("(joint\/[^"]+)"\)/, (all, src) => `url("${urls.get(src) || src}")`);
  const urls = new Map(); // images du patron : joint/abc-chat.png -> data:
  const SVG = shapes => { const t = document.createElement('template'); t.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${shapes}</svg>`; return t.content.firstElementChild; };
  function nodeFor(it, src) {
    if (!src || it.back || (it.el?.localName === 'img' && !src.svg)) return it.el;
    if (it.geo) { // à l'intérieur d'un dessin SVG
      const g = document.createElementNS(SVGNS, 'g'), pic = src.svg ? SVG(src.svg) : document.createElementNS(SVGNS, 'image');
      ['x', 'y', 'width', 'height'].forEach((a, i) => pic.setAttribute(a, src.at[i]));
      if (!src.svg) pic.setAttribute('href', urls.get(src.src) || src.src);
      g.append(pic);
      return g;
    }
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
      if (kid) kid.setAttribute('style', st.home ? `${bareCss(kid.getAttribute('style'))};${MARK};${own}` : bareCss(kid.getAttribute('style')));
    }
    it.kids = st.home?.kids;
    if (!st.src || it.back) it.texts?.forEach((n, i) => { const now = st.words?.[i] ?? it.words0[i]; if (n.data !== now) n.data = now; });
    for (const a of ['placeholder', 'value']) if (it.words0?.[a]) { const now = st.words?.[a] ?? it.words0[a]; if (it.el.getAttribute(a) !== now) { it.el.setAttribute(a, now); if (a === 'value') it.el.value = now; } }
    for (const p of it.el?.pieces || []) { // repeint avec son nouveau texte ou sa nouvelle couleur
      const own = p.el === it.el ? st : byNode(p.el)?.st, seen = JSON.stringify([own?.words?.[0], own?.paint?.peint ?? st.paint?.peint]);
      if (p.seen !== seen && seen !== '[null,null]' || (p.seen && p.seen !== seen)) { p.seen = seen; art.portrait(p, p.el.firstElementChild, ...JSON.parse(seen).map(x => x ?? undefined)); }
    }
    if (it.geo && moved(it, st)) topOf(it.node).style.overflow = 'visible';
    if (it.el === document.body) document.documentElement.style.background = st.paint?.background || st.src ? 'none' : ''; // le fond de la page va jusqu'aux bords
  }

  // Ce coup de pinceau, avec sa retouche et celle de son groupe : la règle que drawkit.js rejoue à chaque image.
  function ruleOf(p, st) {
    const own = st || byNode(p.el)?.st || startOf(p.el), box = p.group, g = !st && box && byNode(box)?.st, cx = p.x + p.w / 2, cy = p.y + p.h / 2;
    let { x, y, s, r, hide, src } = own, color = own.paint?.peint, pic = src;
    if (g) {
      const { x: bx, y: by, w, h } = box.box, qx = bx + w / 2, qy = by + h / 2, a = g.r * Math.PI / 180;
      if (g.src && p === box.pieces[0]) { pic = g.src; x = qx + g.x - cx; y = qy + g.y - cy; s = g.s; r = g.r; }
      else {
        const vx = cx + x - qx, vy = cy + y - qy;
        x = qx + g.x + g.s * (vx * Math.cos(a) - vy * Math.sin(a)) - cx;
        y = qy + g.y + g.s * (vx * Math.sin(a) + vy * Math.cos(a)) - cy;
        s *= g.s;
        r += g.r;
        hide ||= Boolean(g.src);
      }
      hide ||= g.hide;
      color = g.paint?.peint ?? color;
    }
    return { dessin: p.dessin, ...(p.fn[0] && { par: p.fn[0] }), nom: p.name || 'Dessin', trait: p.trait, ...(p.texte !== undefined ? { texte: p.texte } : { taille: p.taille }), rang: p.rang, sur: p.same.length, x: round(x), y: round(y), s: round(s, 3), r: round(r), ...(hide && { cache: true }), ...(own.words?.[0] !== undefined && { ecrit: own.words[0] }), ...(color && { couleur: color }), ...(pic && { image: pic }) };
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
  // « Les 13 pareils » : la même retouche pour tous ceux qui se ressemblent.
  let every = false, lots = 0;
  const kinKey = el => `${el.localName}.${el.getAttribute('class') || ''}.${el.side || ''}.${el.ownerSVGElement ? `${el.getAttribute('fill')}${el.getAttribute('stroke')}` : ''}`;
  function matesOf(el) {
    if (isBig(el)) return [];
    if (el.pieces) return sheets.flatMap(s => s.nodes).filter(o => o !== el && !o.piece === !el.piece && o.pieces.length === el.pieces.length && o.pieces.every((p, i) => { const q = el.pieces[i]; return p.dessin === q.dessin && p.trait === q.trait && (p.texte !== undefined || art.near(p.taille, q.taille)); }));
    const key = kinKey(el), up = el.parentElement, near = o => o.parentElement === up || (o.parentElement?.localName === up.localName && (el.getAttribute('class') || o.parentElement.parentElement === up.parentElement));
    const out = [...(topOf(up) || document.body).querySelectorAll(el.localName)].filter(o => o !== el && kinKey(o) === key && near(o) && isSeen(o));
    return out.length > 80 ? [] : out;
  }
  const crew = () => (!picked ? [] : [picked, ...(every ? matesOf(picked.node).map(take) : [])]);
  function seal(list) {
    if (!every || list.length < 2) return;
    lots++;
    for (const { it } of list) { const { tous, lot, ...st } = it.st; it.st = { ...st, lot: lots, ...(it === list[0].it && it.el.piece && { tous: st }) }; }
  }
  function changeAll(list, more) {
    const step = list.map(it => ({ it, before: it.st }));
    for (const { it, before } of step) apply(it, { ...before, ...more(before, it) });
    seal(step);
    commit(step);
  }
  const change = (it, more) => changeAll([it], () => more);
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
  const opsNow = () => [...[...items.values()].filter(isChanged).map(it => {
    const { id, added, kind, name, src0, start, st, words0, back, el, tag } = it, r = boxOf(it.node), css = cssOf(it, st), swaps = Object.entries(st.words || {}).map(([i, now]) => [/^\d+$/.test(i) ? Number(i) : i, words0[i], now]), host = el?.side && el.parentElement;
    if (host) it.hostPath = nameIt(host)[0] === 'n' ? `[data-n="${nameIt(host).slice(1)}"]` : pathOf(host);
    return { id, kind, name, st, css, ...(added && { added }), ...(src0 && { src0: short(src0, 80) }), ...(back && { back }), ...(tag && { tag }), ...(swaps.length && { swaps }), ...(it.geo && { root: nameIt(topOf(it.node) || it.node) }),
      ...(el?.pieces && { rules: [...(st.tous ? [{ ...ruleOf(el.piece, st.tous), tous: true }] : []), ...el.pieces.map(p => ruleOf(p))] }),
      ...(id[0] === 'b' && id !== 'body' && { bout: { path: it.hostPath, side: id.slice(1, id.indexOf('@')), css: [...css.replace(MARK, '').split(/;(?![^(]*\))/).filter(Boolean).map(d => `${d.replace('!important', '')}!important`), st.words?.[0] !== undefined && `content:${JSON.stringify(st.words[0])}!important`].filter(Boolean).join(';') } }),
      by: { x: round(st.x - (added ? 0 : start.x), 0), y: round(st.y - (added ? 0 : start.y), 0), s: round(st.s / (added ? 1 : start.s), 2), r: round(st.r - (added ? 0 : start.r), 0) },
      ...(r.width && { at: { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2), w: Math.round(r.width), h: Math.round(r.height) } }),
      ...(!r.width && el?.pieces && el.isConnected && (({ x, y, w, h }, s) => ({ at: { x: Math.round(s.x + x + w / 2), y: Math.round(s.y + y + h / 2), w: Math.round(w), h: Math.round(h) } }))(el.box || el.piece, boxOf(el.closest('retouche-dessin')))) };
  }), ...asleep.values()];
  const report = () => { touched = true; tell({ retouche: 'change', ops: opsNow(), undo: past.length, redo: future.length, page: [innerWidth, innerHeight] }); };

  // Remet les retouches gardées d'une fois précédente.
  function restore(ops) {
    for (const op of ops) {
      if (op.st.text !== undefined) { op.st.words = { 0: op.st.text }; delete op.st.text; } // gardé par la v12
      if (op.added) addNode(op.st.src, op.st, op.id);
      else if (op.rules || op.bout) asleep.set(op.id, op);
      else { const el = find(op.id); if (el) apply(take(el), op.st); }
    }
    settle();
    for (const canvas of document.querySelectorAll('canvas')) art.repaint(canvas);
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
    let el = above || document.elementsFromPoint(x, y).find(e => e !== host && !e.closest('retouche-dessin'));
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
    if (it.id[0] !== 'n' || it.geo) return null; // créé par le script de la page, ou morceau d'un dessin : il ne peut pas changer de place dans le code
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
[hidden]{display:none!important}</style><div class="twins"></div><div class="over" hidden></div><div class="line" id="v" hidden></div><div class="line" id="h" hidden></div><div class="box" hidden></div>
<div class="grip size" hidden><svg viewBox="0 0 24 24"><path d="M14 5h5v5M10 19H5v-5M19 5L5 19"/></svg></div><div class="grip turn" hidden><svg viewBox="0 0 24 24"><path d="M20 12a8 8 0 1 1-2.6-5.9L20 8.5M20 4v4.5h-4.5"/></svg></div>`;
  const part = q => shade.querySelector(q), frame = part('.box'), size = part('.size'), turn = part('.turn'), hover = part('.over'), lineV = part('#v'), lineH = part('#h'), twins = part('.twins');
  const put = (el, x, y, w, h) => { el.style.cssText = `left:${x}px;top:${y}px;${w === undefined ? '' : `width:${w}px;height:${h}px`}`; };

  function draw() {
    host.style.setProperty('--k', k);
    const none = !on || !picked || !picked.node?.isConnected;
    const big = !none && isBig(picked.node);
    frame.hidden = none;
    size.hidden = turn.hidden = none || big;
    twins.innerHTML = none || !every ? '' : matesOf(picked.node).map(el => { const r = boxOf(el); return `<div class="over" style="left:${r.x}px;top:${r.y}px;width:${r.width}px;height:${r.height}px"></div>`; }).join('');
    if (none) return;
    const { st, node, el } = picked, { w, h } = el?.pieces && st.src || picked, r = boxOf(node), pad = 3 * k, cx = r.x + r.width / 2, cy = r.y + r.height / 2;
    const bw = (st.r ? w * st.s : r.width) + pad * 2, bh = (st.r ? h * st.s : r.height) + pad * 2, a = st.r * Math.PI / 180;
    put(frame, cx - bw / 2, cy - bh / 2, bw, bh);
    if (big) { put(frame, r.x + pad, r.y + pad, r.width - pad * 2, r.height - pad * 2); frame.style.pointerEvents = 'none'; return; }
    if (st.r) frame.style.transform = `rotate(${st.r}deg)`;
    const keep = (v, max) => Math.min(max - 16 * k, Math.max(16 * k, v)), at = (dx, dy) => [keep(cx + dx * Math.cos(a) - dy * Math.sin(a), innerWidth), keep(cy + dx * Math.sin(a) + dy * Math.cos(a), innerHeight)];
    const up = cy - bh / 2 - 34 * k > 14 * k ? -1 : 1; // la poignée pour tourner passe dessous s'il n'y a pas de place au-dessus
    put(size, ...at(bw / 2 + 8 * k, bh / 2 + 8 * k));
    put(turn, ...at(0, up * (bh / 2 + 34 * k)));
  }

  function choose(el) {
    if (el !== picked?.node) every = false;
    picked = el ? take(el) : null;
    hover.hidden = true;
    draw();
    tellChoice();
  }
  const oneIcon = el => { const list = [...el.querySelectorAll('img,svg')].filter(x => !x.parentElement.closest('svg') && isSeen(x)); return list.length === 1 ? list[0] : null; };
  const swapOf = ({ kind, node }) => (/^(image|dessin|trait)$/.test(kind) && !/^(canvas|video|iframe)$/.test(node.localName) ? 'image' : /^(fond|bloc)$/.test(kind) && !node.pieces ? 'fond' : /^(piano|touche)$/.test(kind) || !node.querySelectorAll || !oneIcon(node) ? '' : 'icone');
  let slots = [];
  function slotsOf(el) { // tous les textes qu'on peut lire dans cet élément
    if (el.pieces) return el.pieces.filter(p => p.texte !== undefined).map(p => ({ own: p.el, i: 0, value: byNode(p.el)?.st.words?.[0] ?? p.texte }));
    const out = [], texts = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n; out.length < 10 && (n = texts.nextNode());) {
      const own = n.parentElement, list = byNode(own)?.texts || ownWords(own), i = list.indexOf(n);
      if (i >= 0 && !own.matches('script,style,title')) out.push({ own, i, value: n.data.trim() });
    }
    for (const own of [el, ...el.querySelectorAll('input,textarea')]) if (/^(input|textarea)$/.test(own.localName)) for (const i of ['placeholder', 'value']) if (own.getAttribute(i)) out.push({ own, i, value: own.getAttribute(i) });
    return out.length > 8 ? [] : out;
  }
  const dye = document.createElement('canvas').getContext('2d');
  const hex = c => { dye.fillStyle = '#000'; dye.fillStyle = c || '#000'; return dye.fillStyle[0] === '#' ? dye.fillStyle : ''; };
  function tintsOf({ el, node, st, ink, added, kind }) { // les couleurs qu'on peut lui changer
    const out = [], cs = getComputedStyle(node), add = (p, c) => out.push([p, st.paint?.[p] || hex(c)]);
    if (el?.pieces) { const inks = [...new Set(el.pieces.map(p => p.encre))]; if (!st.src && inks.length < 4 && inks.some(Boolean)) add('peint', inks.find(Boolean)); }
    else if (st.src?.svg) { if (!added || kind === 'image') add('color', ink); }
    else if (/^(img|video|canvas|iframe|piano)$/.test(el.localName) || kind === 'piano' || isEmoji(el)) return out;
    else if (el.ownerSVGElement) { if (el.localName !== 'g') for (const p of ['fill', 'stroke']) if (cs[p] !== 'none') add(p, cs[p]); }
    else if (el.localName === 'svg') { if (/currentcolor/i.test(el.outerHTML)) add('color', cs.color); }
    else {
      if (ownWords(el).length || /^(input|textarea|select)$/.test(el.localName)) add('color', cs.color);
      if (kind === 'fond' || kind === 'touche' || !isClear(cs.backgroundColor) || cs.backgroundImage !== 'none') add('background', cs.backgroundColor);
      if (parseFloat(cs.borderTopWidth) >= 1 && !isClear(cs.borderTopColor)) add('border-color', cs.borderTopColor);
    }
    return out;
  }
  function tellChoice() {
    if (!picked) return tell({ retouche: 'choix', item: null });
    const { id, kind, name, node } = picked, up = node.parentElement, big = isBig(node);
    slots = slotsOf(node);
    tell({ retouche: 'choix', item: { id, kind, name, big, src: thumbOf(node), deep: Boolean(!big && up && up !== document.body && up.localName !== 'retouche-dessin' && !isBig(up)), swap: swapOf(picked), words: slots.map(s => s.value), tints: tintsOf(picked), mates: matesOf(node).length, every } });
  }

  // Une image de l'élément, pour le menu.
  function thumbOf(el) {
    if (el.localName === 'img') return el.currentSrc || el.src;
    if (el.pieces) {
      try {
        const { x, y, w, h } = el.box || el.piece, c = document.createElement('canvas'), z = 88 / Math.max(w, h, 1);
        c.width = Math.max(1, w * z); c.height = Math.max(1, h * z);
        for (const p of el.pieces) { const i = p.el.firstElementChild; if (i) c.getContext('2d').drawImage(i, (p.x - x + parseFloat(i.style.left)) * z, (p.y - y + parseFloat(i.style.top)) * z, parseFloat(i.style.width) * z, parseFloat(i.style.height) * z); }
        return c.toDataURL();
      } catch { return ''; } // une image d'un autre site y est peinte
    }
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
    const out = [{ id: 'body', kind: 'fond', name: 'Fond de la page', own: true }], met = new Set();
    for (const el of document.body.querySelectorAll('*')) {
      if (out.length > 240) break;
      if (unit(el) !== el || el === host || (el.localName === 'canvas' && (el.retouche || el.parentElement.piece)) || !isSeen(el)) continue;
      const kind = kindOf(el), big = isBig(el);
      if ((kind === 'bloc' || big) && !el.pieces && !isPainted(getComputedStyle(el))) continue;
      if (kind === 'texte' && clickable(el) && !el.pieces) continue; // le bouton est déjà dans la liste
      const name = kind === 'fond' ? labelOf(el) || 'Fond' : labelOf(el), same = `${kind} ${name}`;
      if (el.pieces || kind === 'fond') { if (met.has(same)) continue; met.add(same); } // une seule fois chaque sorte de dessin
      out.push({ id: byNode(el)?.id || nameIt(el), kind, name, own: Boolean(said(el)), ...(kind === 'image' && { src: thumbOf(el), file: (el.getAttribute('data-nom') || el.getAttribute('src') || '').slice(0, 120) }) });
    }
    return out;
  }

  function inked(el, x, y, reach) { // y a-t-il de l'encre sous le doigt ?
    const sheet = el.firstElementChild, r = boxOf(sheet), z = sheet.width / r.width, p = Math.max(1, reach * z);
    if (byNode(el)?.st.r || (el.parentElement.pieces && byNode(el.parentElement)?.st.r) || !el.contains(sheet) || sheet.localName !== 'canvas') return true;
    try { const { data } = sheet.getContext('2d').getImageData((x - r.x) * z - p, (y - r.y) * z - p, p * 2, p * 2); for (let i = 3; i < data.length; i += 4) if (data[i] > 24) return true; return false; } catch { return true; }
  }
  function nearIn(svg, x, y, reach) { // dans le creux d'un dessin : le plus petit qui entoure le doigt
    const all = boxOf(svg);
    let best = null, size = 1 / 0;
    for (const e of svg.querySelectorAll('*')) {
      if (!SHAPE.test(e.localName) || e.closest('defs,symbol,clipPath,mask')) continue;
      const r = boxOf(e), area = r.width * r.height;
      if (area < size && r.width < all.width / 2 && r.height < all.height / 2 && x > r.left - reach && x < r.right + reach && y > r.top - reach && y < r.bottom + reach) { best = e; size = area; }
    }
    return best;
  }
  function under(x, y, reach) { // ce qu'on voit ici, du dessus vers le dessous
    const backs = [], met = new Set();
    let hollow = null, veil = null;
    for (let e of document.elementsFromPoint(x, y)) {
      if (e === host || e === document.documentElement) continue;
      e = e.closest('retouche-trait') || e;
      if (met.has(e) || (e.matches(SKIP) && e !== document.body) || e.localName === 'retouche-groupe') continue;
      met.add(e);
      if (isBig(e)) { if (e === document.body || e.pieces || paints(e)) backs.push(e); continue; }
      if (e.localName === 'canvas' && e.retouche && !isPainted(getComputedStyle(e))) continue;
      if (e.piece) { const r = boxOf(e); if (Math.max(r.width, r.height) < 90 || inked(e, x, y, reach)) return { leaf: e, backs }; hollow ||= e; continue; }
      if (!isSeen(e)) continue;
      if (e.localName === 'svg' && isWide(e)) { const n = nearIn(e, x, y, reach); if (n) return { leaf: n, backs }; hollow ||= e; continue; }
      if (!paints(e)) continue;
      if (kindOf(e) !== 'bloc') return { leaf: e, backs, hollow };
      if (!isSheer(getComputedStyle(e))) return { leaf: veil || e, backs, hollow };
      veil ||= e; // un voile : on prend d'abord ce qu'on voit à travers
    }
    return { leaf: veil, backs, hollow };
  }
  function pick(x, y, finger) {
    const reach = (finger ? 10 : 4) * k, here = under(x, y, reach);
    let { leaf } = here;
    if (!leaf || kindOf(leaf) === 'bloc') { // un trait fin ou une petite icône juste à côté passent avant le fond
      for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) { const n = under(x + dx * reach, y + dy * reach, reach).leaf; if (n && !/^(bloc|fond)$/.test(kindOf(n))) { leaf = n; break; } }
    }
    leaf ||= here.hollow;
    if (!leaf) return here.backs[here.backs.indexOf(picked?.node) + 1] || here.backs[0] || null;
    let top = topOf(leaf);
    if (top?.localName === 'svg' && isWide(top)) { // une scène entière : on y prend chaque chose, pas la scène
      const r = boxOf(top);
      let g = leaf;
      for (let e = leaf.parentElement; e && e !== top; e = e.parentElement) {
        const b = boxOf(e), twins = [...e.children].filter(x => x !== g && x.localName === 'g' && x.children.length === g.children.length);
        if ((g.localName === 'g' && twins.length) || (b.width > r.width * 0.6 && b.height > r.height * 0.6) || b.width > r.width * 0.8) break; // plusieurs choses pareilles, ou presque toute la scène
        g = e;
      }
      top = leaf === top ? null : g;
    }
    const button = !leaf.pieces && clickable(leaf), b = button && boxOf(button), whole = [top, button && b.width * b.height < innerWidth * innerHeight * 0.35 && button].filter(e => e && !isBig(e)).sort((a, c) => (a.contains(c) ? -1 : 1))[0];
    if (!whole || whole === leaf) return leaf;
    if (!picked || !whole.contains(picked.node)) return whole; // d'abord la chose entière
    const chain = []; // puis, en touchant encore, ce qu'elle contient
    for (let e = leaf; e && e !== whole.parentElement; e = e.parentElement) chain.unshift(e);
    const at = chain.indexOf(picked.node);
    return at < 0 ? leaf : chain.slice(at + 1).find(e => e === leaf || e.matches(WHOLE) || kin(e).length > 1 || textIn(e)) || whole;
  }

  // === DÉPLACER, AGRANDIR, TOURNER ===
  let act = null; // le geste en cours
  function linesFor(it) {
    const xs = [innerWidth / 2], ys = [innerHeight / 2], add3 = r => { xs.push(r.left, r.left + r.width / 2, r.right); ys.push(r.top, r.top + r.height / 2, r.bottom); };
    const p = it.node.parentElement;
    if (p) add3(boxOf(p));
    let n = 0;
    for (const el of document.body.querySelectorAll('img,svg,button,a,input,h1,h2,h3,p,[role=button],[data-piano],retouche-trait,retouche-groupe')) {
      if (n > 120) break;
      if (unit(el) !== el || el.contains(it.node) || it.node.contains(el) || !isSeen(el)) continue;
      add3(boxOf(el));
      n++;
    }
    return { xs, ys };
  }
  function unitOf(it) { // un geste à l'écran, dans les mesures de l'élément
    if (it.geo) { const m = it.node.parentNode.getScreenCTM().inverse(); return (dx, dy) => [m.a * dx + m.c * dy, m.b * dx + m.d * dy]; }
    let z = 1;
    for (let p = it.node.parentElement; p; p = p.parentElement) { const cs = getComputedStyle(p); if (cs.scale !== 'none') z *= parseFloat(cs.scale) || 1; if (cs.transform !== 'none') { const m = new DOMMatrix(cs.transform); z *= Math.hypot(m.a, m.b) || 1; } }
    return (dx, dy) => [dx / z, dy / z];
  }
  function begin(e, what) {
    const it = picked, r = boxOf(it.node), cx = r.x + r.width / 2, cy = r.y + r.height / 2;
    act = { what, it, before: it.st, x: e.clientX, y: e.clientY, r, cx, cy, from: what === 'turn' ? Math.atan2(e.clientY - cy, e.clientX - cx) : Math.hypot(e.clientX - cx, e.clientY - cy), lines: what === 'move' && linesFor(it), clip: what === 'move' && !every && !it.st.home && clipOf(it), on: false, unit: unitOf(it), rest: crew().slice(1).map(o => ({ it: o, before: o.st, unit: unitOf(o) })) };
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
      const base = it.st.home && !before.home ? act.lifted : before, [ux, uy] = act.unit(dx, dy);
      apply(it, { ...it.st, x: base.x + ux, y: base.y + uy });
      if (clip && !it.st.home && !inside(boxOf(it.node), boxOf(clip))) {
        lift(it, clip);
        act.unit = unitOf(it);
        const [lx, ly] = act.unit(dx, dy);
        act.lifted = { x: it.st.x - lx, y: it.st.y - ly };
      }
    }
    for (const o of act.rest) { const [ux, uy] = what === 'move' ? o.unit(dx, dy) : [0, 0]; apply(o.it, { ...o.before, x: o.before.x + ux, y: o.before.y + uy, s: o.before.s * it.st.s / before.s, r: o.before.r + it.st.r - before.r }); }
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
    const step = [a, ...a.rest].map(({ it, before }) => ({ it, before }));
    seal(step);
    commit(step);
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
    el.addEventListener('pointerup', e => { const first = act?.fresh; if (!drop() && what === 'move' && !first && !picked?.typing) { frame.style.pointerEvents = 'none'; const next = pick(e.clientX, e.clientY, e.pointerType === 'touch'); frame.style.pointerEvents = ''; choose(next); } });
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
    const el = picked && !isBig(picked.node) && picked.node.contains(e.target) ? picked.node : pick(e.clientX, e.clientY);
    if (!el) return;
    const fresh = el !== picked?.node;
    if (fresh) choose(el);
    if (isBig(el)) return; // le fond ne se traîne pas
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
    hover.hidden = !el || el === picked?.node || isBig(el);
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
    else if (picked && arrows && !isBig(picked.node)) { e.preventDefault(); changeAll(crew(), (st, it) => { const [x, y] = unitOf(it)(...arrows); return { x: st.x + x, y: st.y + y }; }); draw(); }
    else if (picked && (e.key === 'Delete' || e.key === 'Backspace')) { e.preventDefault(); remove(); }
  }, true);

  // === LES BOUTONS DU MENU ===
  let born = 1 / 0, begun = false;
  addEventListener('load', () => { born = real.now(); });
  function remove() {
    if (picked.node === document.body) return;
    const list = crew();
    changeAll(list, () => ({ hide: true }));
    choose(null);
  }
  const orders = {
    commence(d) {
      const young = 500 - (real.now() - born); // une page qui vient de s'ouvrir n'a encore rien dessiné : on la laisse commencer
      begun = true;
      if (young > 0 && !on) { real.later(() => { if (begun && !on) orders.commence(d); }, young); return; }
      k = d.k || 1; if (!on) { freeze(); dressUp(); } host.style.display = 'block'; if (!host.isConnected) document.documentElement.append(host); draw(); tell({ retouche: 'liste', list: listAll() }); report(); },
    arrete() { begun = false; choose(null); host.style.display = 'none'; if (on) { undress(); thaw(); replay(); } },
    zoom(d) { k = d.k; draw(); },
    restaure(d) { for (const [src, url] of d.urls || []) urls.set(src, url); restore(d.ops); if (!on) touched = false; },
    liste() { tell({ retouche: 'liste', list: listAll() }); },
    choisir(d) { const el = find(d.id); if (!el) return; el.scrollIntoView({ block: 'nearest', inline: 'nearest' }); choose(el); },
    autour() { const up = picked?.node.parentElement; if (up && up.localName !== 'retouche-dessin' && !isBig(up)) choose(up); },
    pareils() { if (picked) { every = !every; draw(); tellChoice(); } },
    taille(d) { changeAll(crew(), st => ({ s: Math.max(0.15, Math.min(12, st.s * d.by)) })); draw(); },
    tourner(d) { changeAll(crew(), st => ({ r: ((st.r + d.by) % 360 + 540) % 360 - 180 })); draw(); },
    centrer() { // au milieu de la largeur de l'écran
      if (!picked) return;
      const r = boxOf(picked.node), [x, y] = unitOf(picked)(innerWidth / 2 - r.x - r.width / 2, 0);
      change(picked, { x: picked.st.x + x, y: picked.st.y + y });
      draw();
    },
    texte(d) { // en direct pendant qu'on tape, une seule étape à annuler à la fin
      const slot = slots[d.i || 0];
      if (!slot) return;
      const it = take(slot.own), [, a, b] = /^(\s*)[\s\S]*?(\s*)$/.exec(it.words0[slot.i] || '');
      it.typing ||= it.st;
      apply(it, { ...it.st, words: { ...it.st.words, [slot.i]: a + d.value + b } });
      draw();
      if (d.done) { const before = it.typing; it.typing = null; commit([{ it, before }]); }
    },
    couleur(d) {
      const list = crew();
      for (const it of list) { it.typing ||= it.st; apply(it, { ...it.st, paint: { ...it.st.paint, [d.prop]: d.value } }); }
      if (!d.done) return;
      const step = list.map(it => ({ it, before: it.typing }));
      for (const it of list) it.typing = null;
      seal(step);
      commit(step);
      tellChoice();
    },
    remplacer(d) {
      if (!picked) return;
      if (d.src.url) { urls.set(d.src.src, d.src.url); delete d.src.url; }
      const icon = swapOf(picked) === 'icone', list = crew().map(it => (icon ? oneIcon(it.node) : it.node)).filter(Boolean).map(take);
      const fit = ({ w, h }) => { // à la place d'un dessin : autant de surface, avec les proportions de l'image
        const long = Math.max(w, h), area = long * Math.max(Math.min(w, h), long * 0.4), r = d.src.svg ? 1 : (d.src.w || 1) / (d.src.h || 1);
        return { w: round(Math.sqrt(area * r)), h: round(Math.sqrt(area / r)) };
      };
      changeAll(list, (st, it) => {
        if (!it.geo) return { src: { ...d.src, ...(it.el?.pieces ? fit(it) : it.added && { w: it.w, h: it.h }) } };
        const m = it.node.parentNode.getScreenCTM().inverse(), z = Math.hypot(m.a, m.b), f = fit(it), w = f.w * z, h = f.h * z;
        return { src: { ...d.src, at: [it.geo.c[0] - w / 2, it.geo.c[1] - h / 2, w, h].map(n => round(n, 2)) } };
      });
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
      asleep.clear();
      for (const { it } of list) apply(it, it.added ? { ...it.st, hide: true } : it.start);
      commit(list);
      report();
    }
  };
  addEventListener('message', e => { if (e.source === parent && Object.hasOwn(orders, e.data?.retouche)) orders[e.data.retouche](e.data); });

  // === LES RETOUCHES SUR CE QUE LE SCRIPT DE LA PAGE CRÉE : reposées à chaque fois qu'il le recrée ===
  let rules = [];
  function replay() {
    for (const rule of rules) {
      const el = walk(rule.path);
      if (!el) continue;
      for (const [i, was, now] of rule.words || []) {
        if (typeof i === 'string') { if (el.getAttribute(i) === was) el.setAttribute(i, now); }
        else for (const n of ownWords(el)) if (n.data.trim() === String(was).trim()) n.data = now;
      }
      if (el.retouche === rule) continue;
      el.retouche = rule;
      el.setAttribute('style', [cleanCss(el.getAttribute('style')), shown(rule.css)].filter(Boolean).join(';'));
      if (el.ownerSVGElement) topOf(el).style.overflow = 'visible';
      if (rule.src && !/background-image/.test(rule.css)) { const it = { el, ink: '', geo: el.ownerSVGElement }, node = nodeFor(it, rule.src); if (node === el) el.src = urls.get(rule.src.src) || rule.src.src; else { node.setAttribute('style', el.getAttribute('style')); node.retouche = rule; el.replaceWith(node); } }
    }
  }
  const art = drawKit(live, saved.filter(r => r.dessin), pathOf); // avant les scripts de la page
  addEventListener('DOMContentLoaded', () => {
    ruled.push(...saved.filter(r => r.path));
    rules = [...ruled];
    if (!live && !rules.length) return;
    replay();
    new MutationObserver(() => { if (!on) replay(); }).observe(document.body, { childList: true, subtree: true });
  });
}
