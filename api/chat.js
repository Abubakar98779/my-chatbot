// Fastest active model first, then backups
export const maxDuration = 60;
const MODELS = ['gemini-3.5-flash-lite', 'gemini-3.6-flash', 'gemini-3.8-flash'];

export default async function handler(req, res) {
  if (req.method !== 'POST') {export const maxDuration = 60;

// Fastest active model first, then backups
const MODELS = ['gemini-3.5-flash-lite', 'gemini-3.6-flash', 'gemini-3.8-flash'];

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: 'Server is missing GEMINI_API_KEY.' });
  }

  const systemPrompt = (
    process.env.SYSTEM_PROMPT ||
    'You are Zoryn, a fast, sharp, and helpful AI assistant. You can analyze images, PDFs, code, and documents.'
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

  // Build Gemini-formatted parts (supports text + uploaded images/PDFs/text files)
  const contents = rawHistory
    .slice(-10)
    .filter((msg) => msg?.role === 'user' || msg?.role === 'model')
    .map((msg) => {
      const parts = [];

      if (Array.isArray(msg.attachments)) {
        for (const file of msg.attachments) {
          if (file?.kind === 'inline' && file.mimeType && file.data) {
            parts.push({
              inline_data: {
                mime_type: file.mimeType,
                data: file.data,
              },
            });
          } else if (file?.kind === 'text' && file.content) {
            parts.push({
              text: `[Attached file: ${file.name || 'document'}]\n${file.content}`,
            });
          }
        }
      }

      if (typeof msg.text === 'string' && msg.text.trim().length > 0) {
        parts.push({ text: msg.text.trim() });
      }

      return { role: msg.role, parts };
    })
    .filter((msg) => msg.parts.length > 0);

  if (contents.length === 0 || contents[contents.length - 1].role !== 'user') {
    return res
      .status(400)
      .json({ error: 'Please enter a message or attach a file.' });
  }

  const payload = {
    contents,
    generationConfig: {
      thinkingConfig: {
        thinkingLevel: 'low',
      },
      maxOutputTokens: 8192,
    },
    ...(systemPrompt && {
      system_instruction: {
        parts: [{ text: systemPrompt }],
      },
    }),
  };

  try {
    let lastStatus = 500;

    for (const model of MODELS) {
      const apiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${model}:streamGenerateContent?alt=sse`;

      const geminiRes = await fetch(apiUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify(payload),
      });

      lastStatus = geminiRes.status;

      if (geminiRes.status === 503 || geminiRes.status === 429) {
        continue;
      }

      if (!geminiRes.ok) {
        const errData = await geminiRes.json().catch(() => ({}));
        console.error(`Gemini API error (${model}):`, geminiRes.status, errData);
        return res.status(geminiRes.status).json({
          error: 'Something went wrong while generating a reply. Please try again.',
        });
      }

      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('X-Accel-Buffering', 'no');

      const reader = geminiRes.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const line of lines) {
          if (!line.startsWith('data: ')) continue;
          const jsonStr = line.slice(6).trim();
          if (!jsonStr || jsonStr === '[DONE]') continue;

          try {
            const parsed = JSON.parse(jsonStr);
            const parts = parsed?.candidates?.[0]?.content?.parts || [];
            const chunk = parts
              .filter((p) => typeof p.text === 'string' && !p.thought)
              .map((p) => p.text)
              .join('');
            if (chunk) res.write(chunk);
          } catch {
            // Skip incomplete SSE line
          }
        }
      }

      return res.end();
    }

    return res.status(lastStatus).json({
      error: "I'm getting a lot of messages right now—please try again in a few seconds.",
    });
  } catch (err) {
    console.error('Server error:', err);
    return res
      .status(500)
      .json({ error: 'Unable to reach the AI service. Please try again.' });
  }
}
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: 'Server is missing GEMINI_API_KEY.' });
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
  // Keep only the last 10 messages so long chats stay fast
  const contents = rawHistory
    .slice(-10)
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
    generationConfig: {
      thinkingConfig: {
        thinkingLevel: 'low', // Lowest latency while keeping solid chat quality
      },
    },
    ...(systemPrompt && {
      system_instruction: {
        parts: [{ text: systemPrompt }],
      },
    }),
  };

  try {
    let lastStatus = 500;

    for (const model of MODELS) {
      const apiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${model}:streamGenerateContent?alt=sse`;

      const geminiRes = await fetch(apiUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify(payload),
      });

      lastStatus = geminiRes.status;

      if (geminiRes.status === 503 || geminiRes.status === 429) {
        continue;
      }

      if (!geminiRes.ok) {
        const errData = await geminiRes.json().catch(() => ({}));
        console.error(`Gemini API error (${model}):`, geminiRes.status, errData);
        return res.status(geminiRes.status).json({
          error: 'Something went wrong while generating a reply. Please try again.',
        });
      }

      // Stream text chunks straight to the browser as they arrive
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('X-Accel-Buffering', 'no');

      const reader = geminiRes.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const line of lines) {
          if (!line.startsWith('data: ')) continue;
          const jsonStr = line.slice(6).trim();
          if (!jsonStr || jsonStr === '[DONE]') continue;

          try {
            const parsed = JSON.parse(jsonStr);
            const parts = parsed?.candidates?.[0]?.content?.parts || [];
            const chunk = parts
              .filter((p) => typeof p.text === 'string' && !p.thought)
              .map((p) => p.text)
              .join('');
            if (chunk) res.write(chunk);
          } catch {
            // Skip incomplete SSE line
          }
        }
      }

      return res.end();
    }

    return res.status(lastStatus).json({
      error: "I'm getting a lot of messages right now—please try again in a few seconds.",
    });
  } catch (err) {
    console.error('Server error:', err);
    return res
      .status(500)
      .json({ error: 'Unable to reach the AI service. Please try again.' });
  }
}
