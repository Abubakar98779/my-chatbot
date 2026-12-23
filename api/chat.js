// Models to try in order if one is overloaded (503) or rate-limited (429)
const MODELS = ['gemini-3.8-flash', 'gemini-2.5-flash', 'gemini-2.5-flash-lite'];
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
    let lastStatus = 500;

    for (const model of MODELS) {
      const apiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;

      const geminiRes = await fetch(apiUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify(payload),
      });

      lastStatus = geminiRes.status;

      // If this model is overloaded or rate-limited, try the next one
      if (geminiRes.status === 503 || geminiRes.status === 429) {
        console.warn(`Model ${model} returned ${geminiRes.status}, trying fallback...`);
        continue;
      }

      const data = await geminiRes.json();

      if (!geminiRes.ok) {
        console.error(`Gemini API error (${model}):`, geminiRes.status, data);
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
    }

    // All models were busy/overloaded
    return res.status(lastStatus).json({ error: RATE_LIMIT_MSG });
  } catch (err) {
    console.error('Server error:', err);
    return res
      .status(500)
      .json({ error: 'Unable to reach the AI service. Please try again.' });
  }
}
