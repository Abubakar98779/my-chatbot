const MODEL = 'gemini-3.8-flash';
const API_URL = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`;
const RATE_LIMIT_MSG =
  "I'm getting a lot of messages right now—please try again in a few seconds.";

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res
      .status(500)
      .json({ error: 'Server is missing GEMINI_API_KEY.' });
  }

  const systemPrompt = (
    process.env.SYSTEM_PROMPT || 'You are a helpful, concise assistant.'
  ).trim();

  let body = req.body;
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body);
    } catch {
      return res.status(400).json({ error: 'Invalid JSON body.' });
    }
  }

  const rawHistory = Array.isArray(body?.history) ? body.history : [];

  // Keep only valid, non-empty turns in Gemini's expected format
  const contents = rawHistory
    .filter(
      (msg) =>
        (msg?.role === 'user' || msg?.role === 'model') &&
        typeof msg?.text === 'string' &&
        msg.text.trim().length > 0
    )
    .map((msg) => ({
      role: msg.role,
      parts: [{ text: msg.text.trim() }],
    }));

  // Gemini 3.8 Flash requires history to end with a "user" turn
  if (contents.length === 0 || contents[contents.length - 1].role !== 'user') {
    return res
      .status(400)
      .json({ error: 'Conversation must end with a non-empty user message.' });
  }

  const payload = {
    contents,
    ...(systemPrompt && {
      system_instruction: {
        parts: [{ text: systemPrompt }],
      },
    }),
  };

  try {
    const geminiRes = await fetch(API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify(payload),
    });

    if (geminiRes.status === 429) {
      return res.status(429).json({ error: RATE_LIMIT_MSG });
    }

    const data = await geminiRes.json();

    if (!geminiRes.ok) {
      console.error('Gemini API error:', geminiRes.status, data);
      return res.status(geminiRes.status).json({
        error: 'Something went wrong while generating a reply. Please try again.',
      });
    }

    const parts = data?.candidates?.[0]?.content?.parts || [];
    const reply = parts
      .filter((part) => typeof part.text === 'string' && !part.thought)
      .map((part) => part.text)
      .join('')
      .trim();

    if (!reply) {
      return res.status(502).json({
        error: 'No response was returned. Please try rephrasing your message.',
      });
    }

    return res.status(200).json({ reply });
  } catch (err) {
    console.error('Server error:', err);
    return res
      .status(500)
      .json({ error: 'Unable to reach the AI service. Please try again.' });
  }
}
