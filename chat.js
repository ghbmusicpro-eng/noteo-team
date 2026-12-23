export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });

  const apiKey = process.env.ANTHROPIC_API_KEY || process.env.api;
  if (!apiKey) return res.status(500).json({ error: 'API key not configured' });

  const baseUrl = process.env.API_BASE_URL || 'https://api.anthropic.com';

  const { agent, message, history, preferredModel } = req.body;
  if (!agent || !message) return res.status(400).json({ error: 'Missing agent or message' });

  const systemPrompt = agent.systemPrompt || `Tu es ${agent.name}, ${agent.role} pour Noteo. Réponds de façon naturelle, comme un collègue ami. Sois concis et simple.`;

  const messages = [];
  if (history && Array.isArray(history)) {
    for (const h of history.slice(-10)) {
      messages.push({ role: h.role, content: h.content });
    }
  }
  messages.push({ role: 'user', content: message });

  // Model selection: use preferredModel from frontend (per-agent tier), env override, or fallback list
  let modelsToTry;
  if (process.env.CLAUDE_MODEL) {
    modelsToTry = [process.env.CLAUDE_MODEL];
  } else if (preferredModel) {
    // Agent-specific model with fallbacks
    modelsToTry = preferredModel === 'claude-sonnet-5-5'
      ? ['claude-sonnet-5-5', 'claude-sonnet-5', 'claude-haiku-5-5']
      : ['claude-haiku-5-5', 'claude-haiku-4-5', 'claude-sonnet-5-5'];
  } else {
    modelsToTry = ['claude-haiku-5-5', 'claude-sonnet-5-5', 'claude-haiku-4-5', 'claude-sonnet-5', 'claude-opus-5-5'];
  }

  let lastError = '';
  for (const model of modelsToTry) {
    try {
      const response = await fetch(`${baseUrl}/v1/messages`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01'
        },
        body: JSON.stringify({
          model,
          max_tokens: 2048,
          system: systemPrompt,
          messages
        })
      });

      if (response.ok) {
        const data = await response.json();
        const reply = data.content?.[0]?.text || 'Pas de réponse.';
        return res.status(200).json({ reply, model });
      }

      const errText = await response.text();
      if (errText.includes('does not exist') || errText.includes('not found') || errText.includes('not available')) {
        lastError = `${model}: ${errText}`;
        continue;
      }
      return res.status(response.status).json({ error: errText });
    } catch (e) {
      lastError = `${model}: ${e.message}`;
      continue;
    }
  }

  return res.status(400).json({ error: `No working model found. Last error: ${lastError}` });
}
