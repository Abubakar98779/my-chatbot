export const maxDuration = 60;

// Active Gemini image generation models (fastest first, with fallbacks)
const IMAGE_MODELS = [
  'gemini-3.1-flash-lite-image',
  'gemini-nano-banana-2.1',
  'gemini-2.5-flash-image',
];

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: 'Server is missing GEMINI_API_KEY.' });
  }

  let body = req.body;
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body);
    } catch {
      return res.status(400).json({ error: 'Invalid JSON body.' });
    }
  }

  const prompt = typeof body?.prompt === 'string' ? body.prompt.trim() : '';
  if (!prompt) {
    return res.status(400).json({ error: 'Please describe the image you want to generate.' });
  }

  const payload = {
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    generationConfig: {
      responseModalities: ['TEXT', 'IMAGE'],
    },
  };

  try {
    let lastError = 'Image generation is currently busy. Please try again.';

    for (const model of IMAGE_MODELS) {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;

      const geminiRes = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify(payload),
      });

      const data = await geminiRes.json().catch(() => ({}));

      if (!geminiRes.ok) {
        console.warn(`Image model ${model} failed (${geminiRes.status}):`, data?.error?.message);
        lastError = data?.error?.message || lastError;
        continue;
      }

      const parts = data?.candidates?.[0]?.content?.parts || [];
      let imageDataUrl = null;
      let caption = '';

      for (const part of parts) {
        const inline = part.inlineData || part.inline_data;
        if (inline?.data) {
          const mime = inline.mimeType || inline.mime_type || 'image/png';
          imageDataUrl = `data:${mime};base64,${inline.data}`;
        } else if (typeof part.text === 'string' && !part.thought) {
          caption += part.text;
        }
      }

      if (imageDataUrl) {
        return res.status(200).json({
          image: imageDataUrl,
          text: caption.trim(),
        });
      }
    }

    return res.status(503).json({
      error: `Could not generate image: ${lastError}`,
    });
  } catch (err) {
    console.error('Image API error:', err);
    return res.status(500).json({ error: 'Unable to reach the image service.' });
  }
}
