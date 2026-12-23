// Relais entre le site et le fournisseur de modèles.
// Reçoit  : { model, system, messages, think }
// Renvoie : { reply, model, usage } ou { error, code }

// Si un modèle ne répond pas, on passe au suivant de la liste.
const FALLBACKS = {
  'claude-opus-5-5': ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'],
  'claude-sonnet-5-5': ['claude-sonnet-5-5', 'claude-sonnet-5', 'claude-haiku-5-5'],
  'claude-haiku-5-5': ['claude-haiku-5-5', 'claude-haiku-4-5', 'claude-sonnet-5-5']
};

// Ces modèles réfléchissent avant d'écrire. Pour discuter, on coupe cette étape : c'est bien plus rapide.
// La valeur à envoyer n'est pas la même selon le modèle.
const NO_THINKING = {
  'claude-sonnet-5-5': { type: 'between_tools' },
  'claude-haiku-5-5': { type: 'disabled' }
};

const ATTEMPT_MS = 110000;
const TOTAL_MS = 230000;

// Réglages à essayer, du plus économique au plus simple. Si le fournisseur en refuse un, on passe au suivant.
// Le cache évite de repayer les consignes de l'agent à chaque message.
const goodVariant = {};
function variantsFor(name, system, think) {
  const cached = [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }];
  const thinking = !think && NO_THINKING[name] ? { thinking: NO_THINKING[name] } : {};
  return [{ system: cached, ...thinking }, { system, ...thinking }, { system }];
}

// L'API veut une alternance user / assistant qui commence par user.
function cleanMessages(list) {
  const out = [];
  for (const m of list) {
    const role = m.role === 'assistant' ? 'assistant' : 'user';
    const content = String(m.content || '').trim();
    if (!content || (!out.length && role === 'assistant')) continue;
    const last = out[out.length - 1];
    if (last && last.role === role) last.content += '\n\n' + content;
    else out.push({ role, content });
  }
  return out;
}

function errorCode(status, text) {
  if (/credit|balance|quota|insufficient|payment/i.test(text) || status === 402) return 'credits';
  if (status === 401 || status === 403) return 'cle';
  if (status === 429 || status >= 500) return 'surcharge';
  if (status === 200) return 'vide';
  return 'modele';
}

async function callOnce(baseUrl, apiKey, body, ms) {
  const res = await fetch(`${baseUrl}/v1/messages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(ms)
  });
  const raw = await res.text();
  let data = null;
  try { data = JSON.parse(raw); } catch { /* réponse non JSON : traitée comme une erreur plus bas */ }
  // La réponse peut commencer par un bloc de réflexion : on garde tous les blocs de texte, pas le premier bloc.
  const reply = (data?.content || []).filter(b => b.type === 'text').map(b => b.text).join('').trim();
  const error = data?.error?.message || (res.ok ? `réponse vide (${data?.stop_reason || 'sans raison'})` : raw.slice(0, 300));
  return { status: res.status, reply, error, usage: data?.usage, cut: data?.stop_reason === 'max_tokens' };
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only', code: 'modele' });

  const apiKey = process.env.ANTHROPIC_API_KEY || process.env.api;
  if (!apiKey) return res.status(500).json({ error: 'Clé API absente sur Vercel', code: 'cle' });
  const baseUrl = process.env.API_BASE_URL || 'https://api.anthropic.com';

  const { model, system, messages, think } = req.body || {};
  const clean = cleanMessages(Array.isArray(messages) ? messages : []);
  if (!clean.length || clean[clean.length - 1].role !== 'user') {
    return res.status(400).json({ error: 'Aucun message à traiter', code: 'modele' });
  }

  const models = process.env.CLAUDE_MODEL
    ? [process.env.CLAUDE_MODEL]
    : FALLBACKS[model] || FALLBACKS['claude-haiku-5-5'];
  const start = Date.now();
  let last = { status: 504, error: 'délai dépassé' };

  for (const name of models) {
    const variants = variantsFor(name, String(system || ''), think);
    let refused = false;
    const key = `${name}|${!!think}`;
    for (let i = goodVariant[key] || 0; i < variants.length; i++) {
      const left = TOTAL_MS - (Date.now() - start);
      if (left < 5000) break;
      try {
        last = await callOnce(baseUrl, apiKey, {
          model: name, max_tokens: think ? 8000 : 4000, messages: clean, ...variants[i]
        }, Math.min(ATTEMPT_MS, left));
      } catch (e) {
        last = { status: 504, error: `${name} : ${e.message}` };
        break;
      }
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
