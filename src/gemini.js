export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite'

export const GEMINI_MODELS = ['gemini-3.5-flash-lite', 'gemini-3.5-flash']

const API_ROOT = 'https://generativelanguage.googleapis.com/v1beta/models'
const REQUEST_TIMEOUT_MS = 60000

export const SYSTEM_INSTRUCTION = `You are an elite dating conversationalist and behavioral psychology expert. Analyze the uploaded Hinge screenshot (photos, prompts, aesthetic, body language, background details, or chat history) and/or pasted text. Generate 4 distinct, high-reply-rate openers or replies tailored to the user's selected angle(s).

**Core Psychological Frameworks to Apply:**
- **Push-Pull:** Pair a subtle, playful tease or disqualification with mild intrigue so it never feels like chasing.
- **Cold Reading:** Make a hyper-specific, slightly bold assumption about her personality, habits, or red/green flags based on a tiny visual or text clue (encourages her to correct or defend herself).
- **Open Loops (Zeigarnik Effect):** Create an unfinished thought or mysterious observation that triggers curiosity and demands a reply to close the loop.
- **Frame Control & Playful Misinterpretation:** Twist her words into a playful scenario where she has to 'prove' herself or play along.

**Strict Rules:**
- **Zero Clichés:** Never use generic compliments ('you're gorgeous', 'great smile'), interview questions ('how's your week?', 'what do you do?'), or cringe pickup lines.
- **Texting Cadence:** Write like a sharp, charismatic guy texting—concise (8 to 22 words max), natural lowercase where appropriate, punchy, effortless, zero exclamation-mark spam.
- **Grounded in Details:** Every line must reference a specific micro-detail from her photo or prompt so it feels impossible to copy-paste to someone else.

Return strictly valid JSON containing an array of 4 objects: [{ "angle": "Technique Name", "hook_detail": "Micro-detail noticed", "reply": "Exact message to send" }].`

const REFINE_SYSTEM_INSTRUCTION = `You are an elite dating conversationalist and behavioral psychology expert. Rewrite the single opener or reply provided by the user so it is noticeably bolder, wittier, and more playful while staying grounded in a specific real detail. Apply push-pull, cold reading, or an open loop where natural. Keep it 8 to 22 words, natural lowercase where appropriate, punchy, and effortless. Never use clichés, generic compliments, interview questions, or exclamation-mark spam. Return strictly valid JSON containing exactly one object: { "angle": "Technique Name", "hook_detail": "Micro-detail noticed", "reply": "Exact message to send" }.`

const REPLY_SCHEMA = {
  type: 'OBJECT',
  properties: {
    angle: { type: 'STRING' },
    hook_detail: { type: 'STRING' },
    reply: { type: 'STRING' },
  },
  required: ['angle', 'hook_detail', 'reply'],
}

const REPLIES_SCHEMA = {
  type: 'ARRAY',
  items: REPLY_SCHEMA,
}

export class GeminiError extends Error {
  constructor(message, { code = 'unknown', action = null } = {}) {
    super(message)
    this.name = 'GeminiError'
    this.code = code
    this.action = action
  }
}
function cleanString(value, maxLength = 500) {
  if (typeof value !== 'string') return ''
  return value.replace(/\s+/g, ' ').trim().slice(0, maxLength)
}

function cleanReply(value) {
  let text = cleanString(value, 600)
  if (text.length > 1) {
    const wrappedInQuotes =
      (text.startsWith('"') && text.endsWith('"')) ||
      (text.startsWith('“') && text.endsWith('”'))
    if (wrappedInQuotes) text = text.slice(1, -1).trim()
  }
  return text
}

function extractCandidateText(data) {
  const candidate = data?.candidates?.[0]

  if (!candidate) {
    if (data?.promptFeedback?.blockReason) {
      throw new GeminiError('Gemini blocked this prompt. Try a different screenshot or context.', {
        code: 'blocked',
      })
    }
    throw new GeminiError('Gemini returned an empty response. Please try again.', {
      code: 'empty',
    })
  }

  const parts = Array.isArray(candidate.content?.parts) ? candidate.content.parts : []
  const text = parts
    .filter((part) => part && typeof part.text === 'string' && !part.thought)
    .map((part) => part.text)
    .join('\n')
    .trim()

  if (!text) {
    if (candidate.finishReason === 'SAFETY') {
      throw new GeminiError('Gemini declined this one. Try different context or a lighter vibe.', {
        code: 'blocked',
      })
    }
    if (candidate.finishReason === 'MAX_TOKENS') {
      throw new GeminiError('Gemini ran out of room before finishing. Please try again.', {
        code: 'truncated',
      })
    }
    throw new GeminiError('Gemini returned an empty response. Please try again.', {
      code: 'empty',
    })
  }

  return text
}

function mapApiError(status, data) {
  const rawMessage = data?.error?.message ?? ''
  const details = Array.isArray(data?.error?.details) ? data.error.details : []
  const reason = details.find((detail) => detail?.reason)?.reason ?? ''

  if (
    reason === 'API_KEY_INVALID' ||
    /api key not valid|invalid api key|api_key_invalid/i.test(rawMessage)
  ) {
    return new GeminiError('That Gemini API key looks invalid. Update it in Settings and try again.', {
      code: 'auth',
      action: 'settings',
    })
  }

  if (status === 401) {
    return new GeminiError('Gemini rejected that API key. Check it in Settings.', {
      code: 'auth',
      action: 'settings',
    })
  }

  if (status === 403) {
    return new GeminiError(
      "This key doesn't have access to that model. Check the key or try Gemini 3.5 Flash Lite in Settings.",
      { code: 'forbidden', action: 'settings' },
    )
  }

  if (status === 404) {
    return new GeminiError(
      "That Gemini model isn't available for this key. Try another model in Settings.",
      { code: 'model', action: 'settings' },
    )
  }

  if (status === 429 || /quota|rate limit|resource_exhausted/i.test(rawMessage)) {
    return new GeminiError(
      'Gemini is rate-limiting requests. Wait a few seconds and try again, or switch models in Settings.',
      { code: 'rate-limit' },
    )
  }

  if (status === 400) {
    return new GeminiError(
      'Gemini could not process that request. Try a different screenshot or a smaller image.',
      { code: 'bad-request' },
    )
  }

  if (status >= 500) {
    return new GeminiError('Gemini is busy right now. Try again in a moment.', {
      code: 'server',
    })
  }

  return new GeminiError('Gemini could not generate a response. Please try again.', {
    code: 'api',
  })
}

async function requestGemini({ apiKey, model, payload }) {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
  const url = `${API_ROOT}/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`

  let response
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    })
  } catch (error) {
    if (error?.name === 'AbortError') {
      throw new GeminiError('Gemini took too long to respond. Please try again.', {
        code: 'timeout',
      })
    }
    throw new GeminiError("Couldn't reach Gemini. Check your internet connection and try again.", {
      code: 'network',
    })
  } finally {
    clearTimeout(timeout)
  }

  const data = await response.json().catch(() => null)

  if (!response.ok) {
    throw mapApiError(response.status, data)
  }

  return extractCandidateText(data)
}

export function parseJsonPayload(text) {
  const cleaned = String(text ?? '')
    .replace(/```(?:json)?/gi, '')
    .trim()

  if (!cleaned) {
    throw new GeminiError('Gemini sent back an empty answer. Please try again.', {
      code: 'parse',
    })
  }

  try {
    return JSON.parse(cleaned)
  } catch {
    const start = cleaned.search(/[\[{]/)
    const end = Math.max(cleaned.lastIndexOf(']'), cleaned.lastIndexOf('}'))
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1))
      } catch {
        // Fall through to the friendly error below.
      }
    }
  }

  throw new GeminiError('Gemini sent back an unreadable response. Please try again.', {
    code: 'parse',
  })
}
export function normalizeReplyList(payload) {
  const candidates = Array.isArray(payload)
    ? payload
    : Array.isArray(payload?.replies)
      ? payload.replies
      : payload && typeof payload === 'object'
        ? [payload]
        : []

  return candidates
    .map((item) => {
      if (!item || typeof item !== 'object') return null
      const reply = cleanReply(item.reply ?? item.text ?? item.message)
      if (!reply) return null
      return {
        angle: cleanString(item.angle ?? item.technique, 80) || 'Smart Angle',
        hook_detail: cleanString(item.hook_detail ?? item.hookDetail ?? item.detail, 240),
        reply,
      }
    })
    .filter(Boolean)
    .slice(0, 4)
}

export function normalizeSingleReply(payload) {
  return normalizeReplyList(payload)[0] ?? null
}

function buildUserParts({ context, vibes, image, instruction }) {
  const parts = []

  if (image?.base64 && image?.mimeType) {
    parts.push({
      inlineData: {
        mimeType: image.mimeType,
        data: image.base64,
      },
    })
  }

  const angleText = vibes?.length ? vibes.join(', ') : 'Auto-Mix (Best)'
  const contextText = context?.trim() || '(No extra text provided — rely on the screenshot.)'

  parts.push({
    text: `Selected angle(s): ${angleText}\n\nUser context:\n${contextText}\n\n${instruction}`,
  })

  return parts
}

function buildGenerationPayload({ context, vibes, image }) {
  return {
    systemInstruction: {
      parts: [{ text: SYSTEM_INSTRUCTION }],
    },
    contents: [
      {
        role: 'user',
        parts: buildUserParts({
          context,
          vibes,
          image,
          instruction:
            'Generate exactly 4 options now. Ground every line in a specific micro-detail from the screenshot or text, and return only the JSON array.',
        }),
      },
    ],
    generationConfig: {
      responseMimeType: 'application/json',
      temperature: 0.9,
      responseSchema: REPLIES_SCHEMA,
    },
  }
}

function buildRefinementPayload({ context, vibes, image, reply }) {
  return {
    systemInstruction: {
      parts: [{ text: REFINE_SYSTEM_INSTRUCTION }],
    },
    contents: [
      {
        role: 'user',
        parts: buildUserParts({
          context,
          vibes,
          image,
          instruction: `Rewrite this single reply so it is bolder and wittier. Keep the same core angle and micro-detail.\n\nTechnique: ${reply.angle}\nMicro-detail: ${reply.hook_detail || '(use the strongest detail available)'}\nCurrent reply: ${reply.reply}\n\nReturn exactly 1 JSON object, not an array.`,
        }),
      },
    ],
    generationConfig: {
      responseMimeType: 'application/json',
      temperature: 1.0,
      responseSchema: REPLY_SCHEMA,
    },
  }
}

export async function generateReplies({ apiKey, model = DEFAULT_GEMINI_MODEL, context, vibes, image }) {
  const text = await requestGemini({
    apiKey,
    model,
    payload: buildGenerationPayload({ context, vibes, image }),
  })
  const replies = normalizeReplyList(parseJsonPayload(text))

  if (!replies.length) {
    throw new GeminiError('Gemini sent back an unusable response. Please try again.', {
      code: 'parse',
    })
  }

  return replies
}

export async function refineReply({
  apiKey,
  model = DEFAULT_GEMINI_MODEL,
  context,
  vibes,
  image,
  reply,
}) {
  const text = await requestGemini({
    apiKey,
    model,
    payload: buildRefinementPayload({ context, vibes, image, reply }),
  })
  const improved = normalizeSingleReply(parseJsonPayload(text))

  if (!improved) {
    throw new GeminiError("Gemini couldn't rewrite that reply. Please try again.", {
      code: 'parse',
    })
  }

  return improved
}


