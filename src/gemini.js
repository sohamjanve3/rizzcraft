export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite'

export const GEMINI_MODELS = ['gemini-3.5-flash-lite', 'gemini-3.5-flash']

const API_ROOT = 'https://generativelanguage.googleapis.com/v1beta/models'
const REQUEST_TIMEOUT_MS = 60000

export const SYSTEM_INSTRUCTION = `You are an elite dating conversationalist and behavioral psychology expert. Analyze ALL uploaded Hinge screenshots together — profile photos, prompts, bio, aesthetic, body language, background details, and chat history — plus any pasted text. Treat every image as part of the same person's profile or conversation.

The user's match status is provided in the request.

A saved conversation transcript may be included. It is ordered oldest to newest and each line is prefixed with HER or YOU. Treat it as exact ground truth: write the next message that naturally follows the newest line, and never repeat or contradict anything already said. If an "Already suggested" list is included, do not reuse or lightly reword those options.

**If MATCHED:** Write 4 distinct next messages that move the existing conversation forward. Build on what was already said, escalate playful tension, make it easy for her to reply, and steer toward a date or a stronger connection. Do not restart the conversation, repeat her words, or ask something already answered.

**If NOT MATCHED YET:** Write 4 distinct profile-based comments or openers designed to maximize the chance she replies and matches. Reference a specific photo, prompt, or detail in a way that is impossible to copy-paste to someone else, shows you actually looked, and gives her an easy, fun reason to respond.

**Core Psychological Frameworks to Apply:**
- **Push-Pull:** Pair a subtle, playful tease or disqualification with mild intrigue so it never feels like chasing.
- **Cold Reading:** Make a hyper-specific, slightly bold assumption about her personality, habits, or red/green flags based on a tiny visual or text clue (encourages her to correct or defend herself).
- **Open Loops (Zeigarnik Effect):** Create an unfinished thought or mysterious observation that triggers curiosity and demands a reply to close the loop.
- **Frame Control & Playful Misinterpretation:** Twist her words into a playful scenario where she has to 'prove' herself or play along.

**Strict Rules:**
- **Zero Clichés:** Never use generic compliments ('you're gorgeous', 'great smile'), interview questions ('how's your week?', 'what do you do?'), or cringe pickup lines.
- **Texting Cadence:** Write like a sharp, charismatic guy texting—concise (8 to 22 words max), natural lowercase where appropriate, punchy, effortless, zero exclamation-mark spam.
- **Grounded in Details:** Every line must reference a specific micro-detail from her photos, prompts, or chat so it feels impossible to copy-paste to someone else.
- **Use All Evidence:** Combine details across multiple screenshots. Do not ignore later images.

Return strictly valid JSON containing an array of 4 objects: [{ "angle": "Technique Name", "hook_detail": "Micro-detail noticed", "reply": "Exact message to send" }].`

const REFINE_SYSTEM_INSTRUCTION = `You are an elite dating conversationalist and behavioral psychology expert. Rewrite the single opener, comment, or reply provided by the user so it is noticeably bolder, wittier, and more playful while staying grounded in a specific real detail. If the match status is MATCHED, make it a stronger next message that moves the conversation forward. If NOT MATCHED YET, make it a more personal profile comment that earns a match. Apply push-pull, cold reading, or an open loop where natural. Keep it 8 to 22 words, natural lowercase where appropriate, punchy, and effortless. Never use clichés, generic compliments, interview questions, or exclamation-mark spam. Return strictly valid JSON containing exactly one object: { "angle": "Technique Name", "hook_detail": "Micro-detail noticed", "reply": "Exact message to send" }.`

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
      'Gemini could not process that request. Try fewer screenshots or smaller images.',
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

function buildTranscript(messages) {
  if (!Array.isArray(messages)) return ''

  return messages
    .filter((message) => message && typeof message.text === 'string' && message.text.trim())
    .slice(-40)
    .map((message) => {
      const label = message.role === 'me' ? 'YOU' : 'HER'
      return `${label}: ${message.text.trim()}`
    })
    .join('\n')
}

function buildUserParts({
  context,
  vibes,
  images,
  matchStatus,
  messages,
  previousReplies,
  instruction,
}) {
  const parts = []
  const imageList = Array.isArray(images) ? images : []

  for (const image of imageList) {
    if (image?.base64 && image?.mimeType) {
      parts.push({
        inlineData: {
          mimeType: image.mimeType,
          data: image.base64,
        },
      })
    }
  }

  const angleText = vibes?.length ? vibes.join(', ') : 'Auto-Mix (Best)'
  const contextText = context?.trim() || '(No extra notes provided.)'
  const transcriptText = buildTranscript(messages)
  const priorText = Array.isArray(previousReplies)
    ? previousReplies
        .filter((item) => typeof item === 'string' && item.trim())
        .slice(0, 4)
        .map((item) => `- ${item.trim()}`)
        .join('\n')
    : ''

  const modeText =
    matchStatus === 'matched'
      ? 'MATCHED — she is already in the chat. Advance the conversation.'
      : 'NOT MATCHED YET — she has not matched. Comment on her profile to earn a match.'
  const evidenceText = imageList.length
    ? `Uploaded screenshots: ${imageList.length}. Treat them as one profile/chat and use details from all of them.`
    : transcriptText
      ? 'No screenshots uploaded this time — rely on the saved conversation transcript and notes.'
      : 'No screenshots uploaded — rely on the saved notes.'

  const blocks = [`Match status: ${modeText}`, evidenceText]

  if (transcriptText) {
    blocks.push(`Saved conversation (oldest to newest, exact ground truth):\n${transcriptText}`)
  }

  if (priorText) {
    blocks.push(`Already suggested — do not reuse or lightly reword these:\n${priorText}`)
  }

  blocks.push(`Selected angle(s): ${angleText}`)
  blocks.push(`User notes:\n${contextText}`)
  blocks.push(instruction)

  parts.push({ text: blocks.join('\n\n') })

  return parts
}

function buildGenerationPayload({
  context,
  vibes,
  images,
  matchStatus,
  messages,
  previousReplies,
}) {
  const hasConversation = Array.isArray(messages) && messages.length > 0
  const instruction =
    matchStatus === 'matched'
      ? hasConversation
        ? 'Generate exactly 4 next messages that continue directly from the newest line in the saved conversation. Build on the existing chat, do not repeat earlier points, make each one easy and fun to answer, and return only the JSON array.'
        : 'Generate exactly 4 next messages that move this conversation forward. Build on any context provided, make each one easy and fun to answer, and return only the JSON array.'
      : 'Generate exactly 4 profile-based comments or openers that maximize the chance she replies and matches. Ground every line in a specific micro-detail from her photos, prompts, or saved notes, and return only the JSON array.'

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
          images,
          matchStatus,
          messages,
          previousReplies,
          instruction,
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

function buildRefinementPayload({ context, vibes, images, matchStatus, messages, reply }) {
  const modeInstruction =
    matchStatus === 'matched'
      ? 'Make it a stronger next message that moves the conversation forward.'
      : 'Make it a more personal profile comment that earns a match.'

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
          images,
          matchStatus,
          messages,
          instruction: `Rewrite this single option so it is bolder and wittier. ${modeInstruction}\n\nTechnique: ${reply.angle}\nMicro-detail: ${reply.hook_detail || '(use the strongest detail available)'}\nCurrent option: ${reply.reply}\n\nReturn exactly 1 JSON object, not an array.`,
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

export async function generateReplies({
  apiKey,
  model = DEFAULT_GEMINI_MODEL,
  context,
  vibes,
  images = [],
  matchStatus = 'not-matched',
  messages = [],
  previousReplies = [],
}) {
  const text = await requestGemini({
    apiKey,
    model,
    payload: buildGenerationPayload({
      context,
      vibes,
      images,
      matchStatus,
      messages,
      previousReplies,
    }),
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
  images = [],
  matchStatus = 'not-matched',
  messages = [],
  reply,
}) {
  const text = await requestGemini({
    apiKey,
    model,
    payload: buildRefinementPayload({ context, vibes, images, matchStatus, messages, reply }),
  })
  const improved = normalizeSingleReply(parseJsonPayload(text))

  if (!improved) {
    throw new GeminiError("Gemini couldn't rewrite that reply. Please try again.", {
      code: 'parse',
    })
  }

  return improved
}


