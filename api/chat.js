// Relais entre le site et le fournisseur de modèles.
// Reçoit  : { model, system, messages, think, stream, long }  long : une réponse longue, comme une maquette
//           Un message contient un texte, ou une liste de morceaux : { type: 'text', text },
//           { type: 'image', kind: 'image/jpeg', data } et { type: 'audio', data } (du WAV), en base64.
// Renvoie : { reply, model, usage } ou { error, code }.
// Avec stream, le texte part au fil de l'eau : data: { t: "morceau" } puis data: { done: true }.
import { allowed } from './code.js';

// Si un modèle ne répond pas, on passe au suivant de la liste.
const FALLBACKS = {
  'claude-opus-5-5': ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'],
  'claude-sonnet-5-5': ['claude-sonnet-5-5', 'claude-sonnet-5', 'claude-haiku-5-5'],
  'claude-haiku-5-5': ['claude-haiku-5-5', 'claude-haiku-4-5', 'claude-sonnet-5-5'],
  // Modèles légers, essayés au téléphone (voir « course » dans logic.js). Pas de relais : la page en interroge un autre.
  'gemini-3.8-flash': ['gemini-3.8-flash'],
  'gpt-6-luna': ['gpt-6-luna']
};
const isClaude = name => name.startsWith('claude-');

// Ces modèles réfléchissent avant d'écrire. Pour discuter, on coupe cette étape : c'est bien plus rapide.
// La valeur à envoyer n'est pas la même selon le modèle.
const NO_THINKING = {
  'claude-sonnet-5-5': { type: 'between_tools' },
  'claude-haiku-5-5': { type: 'disabled' }
};

const ATTEMPT_MS = 110000;       // discuter
const ATTEMPT_LONG_MS = 230000;  // écrire du code ou une maquette
const TOTAL_MS = 285000;         // Vercel coupe à 300 secondes

// Réglages à essayer, du plus économique au plus simple. Si le fournisseur en refuse un, on passe au suivant.
// Le cache évite de repayer les consignes de l'agent, et les images déjà vues, à chaque message.
const goodVariant = {};
function variantsFor(name, system, think, list) {
  if (!isClaude(name)) {
    const messages = forOthers(list);
    if (list.some(m => m.pieces.some(p => p.type === 'audio'))) return [{ system, messages, reasoning_effort: 'low' }, { system, messages }]; // sans réflexion, il n'entend rien
    return [{ system, messages, reasoning_effort: 'none' }, { system, messages, reasoning_effort: 'low' }, { system, messages }];
  }
  const cached = [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }], messages = forClaude(list);
  const thinking = !think && NO_THINKING[name] ? { thinking: NO_THINKING[name] } : {};
  const usual = [{ system: cached, messages: forClaude(list, true), ...thinking }, { system, messages, ...thinking }, { system, messages }];
  // Une image et du temps pour réfléchir : on demande de bien regarder. Sans cela, il se trompe de notes sur une portée.
  const look = think && list.some(m => m.pieces.some(p => p.type === 'image'));
  return look ? [{ ...usual[0], thinking: { type: 'adaptive' }, output_config: { effort: 'high' } }, ...usual] : usual;
}

// L'API veut une alternance user / assistant qui commence par user.
const IMAGE_KIND = /^image\/(jpeg|png|webp|gif)$/;
const piecesOf = content => (Array.isArray(content) ? content : [{ type: 'text', text: content }]).flatMap(p => {
  if (p?.type === 'image' || p?.type === 'audio') return typeof p.data === 'string' && p.data && (p.type === 'audio' || IMAGE_KIND.test(p.kind)) ? [p] : [];
  const text = String(p?.text || '').trim();
  return text ? [{ type: 'text', text }] : [];
});
function cleanMessages(list) {
  const out = [];
  for (const m of list) {
    const role = m?.role === 'assistant' ? 'assistant' : 'user', pieces = piecesOf(m?.content), last = out.at(-1);
    if (!pieces.length || (!out.length && role === 'assistant')) continue;
    if (last?.role === role) last.pieces.push(...pieces);
    else out.push({ role, pieces });
  }
  return out;
}

// Chaque fournisseur a son format. Un message sans image ni son reste un simple texte.
const textOf = pieces => pieces.every(p => p.type === 'text') && pieces.map(p => p.text).join('\n\n');
function forClaude(list, cache) {
  const last = cache ? list.findLastIndex(m => m.pieces.some(p => p.type === 'image')) : -1; // on met en cache jusqu'à la dernière image
  return list.map(({ role, pieces }, i) => {
    const content = textOf(pieces) || pieces.filter(p => p.type !== 'audio').map(p => (p.type === 'text' ? { ...p } : { type: 'image', source: { type: 'base64', media_type: p.kind, data: p.data } }));
    if (i === last) content.at(-1).cache_control = { type: 'ephemeral' };
    return { role, content };
  });
}
const forOthers = list => list.map(({ role, pieces }) => ({
  role,
  content: textOf(pieces) || pieces.map(p => (p.type === 'image' ? { type: 'image_url', image_url: { url: `data:${p.kind};base64,${p.data}` } }
    : p.type === 'audio' ? { type: 'input_audio', input_audio: { data: p.data, format: 'wav' } } : p))
}));

function errorCode(status, text) {
  if (/credit|balance|quota|insufficient|payment/i.test(text) || status === 402) return 'credits';
  if (status === 401 || status === 403) return 'cle';
  if (status === 429 || status >= 500) return 'surcharge';
  if (status === 200) return 'vide';
  return 'modele';
}

// Lit le flux du fournisseur et transmet chaque morceau de texte dès qu'il arrive.
async function readStream(res, onText) {
  const decoder = new TextDecoder();
  const out = { status: 200, reply: '', error: 'réponse vide', usage: undefined, cut: false };
  let buffer = '';
  for await (const chunk of res.body) {
    buffer = (buffer + decoder.decode(chunk, { stream: true })).replace(/\r\n/g, '\n');
    for (let end; (end = buffer.indexOf('\n\n')) >= 0; buffer = buffer.slice(end + 2)) {
      const line = buffer.slice(0, end).split('\n').filter(l => l.startsWith('data:')).map(l => l.slice(5)).join('');
      let event;
      try { event = JSON.parse(line); } catch { continue; }
      const text = event.type === 'content_block_delta' && event.delta?.type === 'text_delta' ? event.delta.text : event.choices?.[0]?.delta?.content;
      if (text) {
        out.reply += text;
        onText(text);
      } else if (event.type === 'message_start') out.usage = event.message?.usage;
      else if (event.type === 'message_delta') out.cut = event.delta?.stop_reason === 'max_tokens';
      else if (event.type === 'error') { out.status = 529; out.error = event.error?.message || 'flux interrompu'; }
    }
  }
  return out;
}

let canStream = true; // devient faux si le fournisseur répond bien, mais pas au fil de l'eau

async function callOnce(baseUrl, apiKey, body, ms, onText, flow) {
  const claude = isClaude(body.model);
  if (!claude) { // les autres modèles parlent le format d'OpenAI
    const { system, messages, max_tokens, ...rest } = body;
    body = { ...rest, max_completion_tokens: max_tokens, messages: [{ role: 'system', content: system }, ...messages] };
  }
  const res = await fetch(baseUrl + (claude ? '/v1/messages' : '/v1/chat/completions'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify(flow ? { ...body, stream: true } : body),
    signal: AbortSignal.timeout(ms)
  });
  if (flow && res.ok && /event-stream/.test(res.headers.get('content-type') || '')) return readStream(res, onText);
  const raw = await res.text();
  let data = null;
  try { data = JSON.parse(raw); } catch { /* réponse non JSON : traitée comme une erreur plus bas */ }
  // La réponse peut commencer par un bloc de réflexion : on garde tous les blocs de texte, pas le premier bloc.
  const reply = (data?.choices?.[0]?.message?.content || (data?.content || []).filter(b => b.type === 'text').map(b => b.text).join('')).trim();
  if (onText && res.ok && reply) onText(reply); // réponse arrivée d'un bloc
  const error = data?.error?.message || (res.ok ? `réponse vide (${data?.stop_reason || 'sans raison'})` : raw.slice(0, 300));
  return { status: res.status, reply, error, usage: data?.usage, cut: data?.stop_reason === 'max_tokens' };
}

export default async function handler(req, res) {
  if (req.method === 'GET') return res.status(204).end(); // au début d'un appel, la page réveille la fonction
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only', code: 'modele' });
  if (!allowed(req)) return res.status(401).json({ error: 'mot de passe incorrect', code: 'acces' });

  const apiKey = process.env.ANTHROPIC_API_KEY || process.env.api;
  if (!apiKey) return res.status(500).json({ error: 'Clé API absente sur Vercel', code: 'cle' });
  const baseUrl = process.env.API_BASE_URL || 'https://api.anthropic.com';

  const { model, system, messages, think, stream, long } = req.body || {}, big = think || long;
  const clean = cleanMessages(Array.isArray(messages) ? messages : []);
  if (!clean.length || clean[clean.length - 1].role !== 'user') {
    return res.status(400).json({ error: 'Aucun message à traiter', code: 'modele' });
  }

  const models = process.env.CLAUDE_MODEL
    ? [process.env.CLAUDE_MODEL]
    : FALLBACKS[model] || FALLBACKS['claude-haiku-5-5'];
  const start = Date.now();
  let last = { status: 504, error: 'délai dépassé' }, open = false, mute = false; // mute : un flux est arrivé sans texte
  const onText = !stream ? undefined : text => {
    if (!open) res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', 'X-Accel-Buffering': 'no' });
    open = true;
    res.write(`data: ${JSON.stringify({ t: text })}\n\n`);
  };
  const finish = info => { res.write(`data: ${JSON.stringify(info)}\n\n`); return res.end(); };

  for (const name of models) {
    const variants = variantsFor(name, String(system || ''), think, clean);
    let refused = false;
    const key = `${name}|${!!think}|${variants.length}`;
    for (let i = goodVariant[key] || 0; i < variants.length; i++) {
      const left = TOTAL_MS - (Date.now() - start);
      if (left < 5000) break;
      const flow = Boolean(stream) && canStream && !mute;
      try {
        last = await callOnce(baseUrl, apiKey, {
          model: name, max_tokens: big ? 16000 : stream ? 1200 : 4000, ...variants[i]
        }, Math.min(big ? ATTEMPT_LONG_MS : ATTEMPT_MS, left), onText, flow);
      } catch (e) {
        last = { status: 504, error: `${name} : ${e.message}` };
        if (open) return finish({ error: last.error, code: 'surcharge' });
        break;
      }
      if (open && refused) goodVariant[key] = i;
      if (flow && !open && last.status === 200) mute = true;
      if (open && mute) canStream = false;
      // Une fois le premier mot envoyé, on ne peut plus changer de modèle : on termine avec ce qu'on a.
      if (open) return finish(last.status === 200 ? { done: true, model: name, usage: last.usage, variant: i } : { error: last.error, code: 'surcharge' });
      if (last.status === 200 && last.reply) {
        if (refused) goodVariant[key] = i; // réglage non supporté : inutile de le retenter à chaque message
        return res.status(200).json({
          reply: last.reply + (last.cut ? '\n\n(réponse coupée, trop longue)' : ''),
          model: name, usage: last.usage, variant: i
        });
      }
      const code = errorCode(last.status, last.error);
      if (code === 'cle' || code === 'credits') return res.status(502).json({ error: last.error, code });
      // Réglage refusé ou réponse vide : on essaie le réglage suivant. Sinon, modèle suivant.
      if (last.status === 400) refused = true;
      else if (last.status !== 200) break;
    }
  }

  return res.status(502).json({ error: last.error, code: errorCode(last.status, last.error) });
}
