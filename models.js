export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');

  const apiKey = process.env.ANTHROPIC_API_KEY || process.env.api;
  if (!apiKey) return res.status(500).json({ error: 'API key not configured' });

  const baseUrl = process.env.API_BASE_URL || 'https://api.anthropic.com';

  try {
    // Try OpenAI-compatible /v1/models endpoint
    const response = await fetch(`${baseUrl}/v1/models`, {
      headers: {
        'x-api-key': apiKey,
        'Authorization': `Bearer ${apiKey}`,
        'anthropic-version': '2023-06-01'
      }
    });
    const data = await response.json();
    return res.status(200).json(data);
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
}
