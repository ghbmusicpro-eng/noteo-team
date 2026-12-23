// Voix « Chirp 3 HD » de Google, actives seulement si la clé GOOGLE_TTS_KEY existe sur Vercel.
// GET : dit si la clé est là. POST { text, voice, rate } : renvoie le son en MP3.
const VOICE_NAME = /^fr-FR-Chirp3-HD-[A-Za-z]{2,30}$/;
const MAX_TEXT = 700;

export default async function handler(req, res) {
  const key = process.env.GOOGLE_TTS_KEY;
  if (req.method === 'GET') return res.status(200).json({ ready: Boolean(key) });
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  if (!key) return res.status(404).json({ error: 'Clé GOOGLE_TTS_KEY absente sur Vercel' });

  const { text, voice, rate } = req.body || {};
  if (typeof text !== 'string' || !text.trim() || text.length > MAX_TEXT || !VOICE_NAME.test(voice)) {
    return res.status(400).json({ error: 'Demande invalide' });
  }
  try {
    const answer = await fetch('https://texttospeech.googleapis.com/v1/text:synthesize', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key },
      body: JSON.stringify({
        input: { text },
        voice: { languageCode: 'fr-FR', name: voice },
        audioConfig: { audioEncoding: 'MP3', speakingRate: Math.min(1.5, Math.max(0.7, Number(rate) || 1)) }
      }),
      signal: AbortSignal.timeout(20000)
    });
    const data = await answer.json().catch(() => ({}));
    if (!answer.ok || !data.audioContent) return res.status(502).json({ error: data.error?.message || `Google a répondu ${answer.status}` });
    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).send(Buffer.from(data.audioContent, 'base64'));
  } catch (e) {
    return res.status(502).json({ error: e.message });
  }
}
