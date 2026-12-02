import { useCallback, useEffect, useRef, useState } from 'react'
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpRight,
  Check,
  ChevronDown,
  ClipboardPaste,
  Copy,
  Flame,
  Heart,
  History as HistoryIcon,
  ImagePlus,
  Loader2,
  MessagesSquare,
  Plus,
  RefreshCw,
  Settings as SettingsIcon,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Trash2,
  UserPlus,
  Wand2,
  X,
} from 'lucide-react'
import SettingsModal from './SettingsModal'
import {
  DEFAULT_GEMINI_MODEL,
  GEMINI_MODELS,
  generateReplies as fetchGeminiReplies,
  refineReply as fetchRefinedReply,
} from './gemini'

const VIBES = [
  { id: 'auto', label: 'Auto-Mix (Best)' },
  { id: 'push-pull', label: 'Push-Pull' },
  { id: 'cold-read', label: 'Cold Read' },
  { id: 'open-loop', label: 'Open Loop' },
  { id: 'playful-challenge', label: 'Playful Challenge' },
  { id: 'direct-smooth', label: 'Direct & Smooth' },
]

const HISTORY_KEY = 'rizzcraft_history'
const HISTORY_LIMIT = 15
const CHATS_KEY = 'rizzcraft_chats'
const CHAT_LIMIT = 40
const CHAT_MESSAGE_LIMIT = 200
const CHAT_BATCH_LIMIT = 25
const CHAT_NAME_LIMIT = 48
const MESSAGE_LIMIT = 600
const MAX_IMAGES = 6
const MAX_IMAGE_BYTES = 8 * 1024 * 1024
const MAX_TOTAL_IMAGE_BYTES = 14 * 1024 * 1024

const MATCH_MODES = [
  {
    id: 'matched',
    label: 'We matched',
    hint: 'Move the chat forward',
    icon: Heart,
  },
  {
    id: 'not-matched',
    label: 'Not matched yet',
    hint: 'Earn the match',
    icon: UserPlus,
  },
]

const historyDateFormatter = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
})

function createId(prefix) {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

function formatBytes(bytes = 0) {
  if (!bytes) return ''
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function copyWithFallback(text) {
  try {
    const el = document.createElement('textarea')
    el.value = text
    el.setAttribute('readonly', '')
    el.style.position = 'fixed'
    el.style.top = '-9999px'
    el.style.opacity = '0'
    document.body.appendChild(el)
    el.select()
    const ok = document.execCommand('copy')
    document.body.removeChild(el)
    return ok
  } catch {
    return false
  }
}

function formatHistoryDate(value) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'Recent batch'
  return historyDateFormatter.format(date)
}

const MODEL_LABELS = {
  'gemini-3.5-flash-lite': '3.5 Flash Lite',
  'gemini-3.5-flash': '3.5 Flash',
  'gemini-2.5-flash': '2.5 Flash',
  'gemini-2.5-pro': '2.5 Pro',
}

function modelLabel(model) {
  return MODEL_LABELS[model] ?? model.replace(/^gemini-/, '')
}

function readLocalSettings() {
  try {
    const apiKey = (localStorage.getItem('gemini_api_key') ?? '').trim()
    const storedModel = localStorage.getItem('gemini_model')
    const model = GEMINI_MODELS.includes(storedModel) ? storedModel : DEFAULT_GEMINI_MODEL
    return { apiKey, model }
  } catch {
    return { apiKey: '', model: DEFAULT_GEMINI_MODEL }
  }
}

function readHistory() {
  try {
    const parsed = JSON.parse(localStorage.getItem(HISTORY_KEY) ?? '[]')
    if (!Array.isArray(parsed)) return []

    return parsed
      .filter((batch) => batch && typeof batch === 'object' && Array.isArray(batch.replies))
      .map((batch) => {
        const replies = batch.replies
          .filter((reply) => reply && typeof reply.reply === 'string' && reply.reply.trim())
          .map((reply) => ({
            id: typeof reply.id === 'string' ? reply.id : createId('history-reply'),
            angle: typeof reply.angle === 'string' ? reply.angle : 'Smart Angle',
            hook_detail: typeof reply.hook_detail === 'string' ? reply.hook_detail : '',
            reply: reply.reply.trim(),
          }))

        return {
          id: typeof batch.id === 'string' ? batch.id : createId('batch'),
          createdAt:
            typeof batch.createdAt === 'string' ? batch.createdAt : new Date().toISOString(),
          model: typeof batch.model === 'string' ? batch.model : DEFAULT_GEMINI_MODEL,
          vibes: Array.isArray(batch.vibes)
            ? batch.vibes.filter((vibe) => typeof vibe === 'string').slice(0, 4)
            : [],
          context: typeof batch.context === 'string' ? batch.context : '',
          hasImage: Boolean(batch.hasImage) || Number(batch.imageCount) > 0,
          imageCount: Number.isFinite(batch.imageCount)
            ? Math.max(0, Math.floor(batch.imageCount))
            : batch.hasImage
              ? 1
              : 0,
          matchStatus:
            batch.matchStatus === 'matched' || batch.matchStatus === 'not-matched'
              ? batch.matchStatus
              : null,
          replies,
        }
      })
      .filter((batch) => batch.replies.length > 0)
      .slice(0, HISTORY_LIMIT)
  } catch {
    return []
  }
}

function selectedVibeLabels(vibeIds) {
  return VIBES.filter((vibe) => vibeIds.includes(vibe.id)).map((vibe) => vibe.label)
}

function createChat() {
  const now = new Date().toISOString()
  return {
    id: createId('chat'),
    name: '',
    matchStatus: 'not-matched',
    notes: '',
    messages: [],
    batches: [],
    createdAt: now,
    updatedAt: now,
  }
}

function chatIsEmpty(chat) {
  if (!chat || typeof chat !== 'object') return true
  return (
    !(chat.name ?? '').trim() &&
    !(chat.notes ?? '').trim() &&
    !(chat.messages ?? []).length &&
    !(chat.batches ?? []).length
  )
}

function chatPreview(chat) {
  const messages = chat?.messages ?? []
  const last = messages[messages.length - 1]
  if (last) return `${last.role === 'me' ? 'You' : 'Her'}: ${last.text}`

  const batch = (chat?.batches ?? [])[0]
  if (batch?.replies?.length) return `Suggested: ${batch.replies[0].reply}`
  if ((chat?.notes ?? '').trim()) return chat.notes.trim()
  return 'No messages yet'
}

function normalizeChatMessage(message) {
  if (!message || typeof message !== 'object') return null
  const text = typeof message.text === 'string' ? message.text.trim().slice(0, MESSAGE_LIMIT) : ''
  if (!text) return null

  return {
    id: typeof message.id === 'string' ? message.id : createId('message'),
    role: message.role === 'me' ? 'me' : 'her',
    text,
    at: typeof message.at === 'string' ? message.at : new Date().toISOString(),
  }
}

function normalizeChatBatch(batch) {
  if (!batch || typeof batch !== 'object' || !Array.isArray(batch.replies)) return null

  const replies = batch.replies
    .filter((reply) => reply && typeof reply.reply === 'string' && reply.reply.trim())
    .map((reply) => ({
      id: typeof reply.id === 'string' ? reply.id : createId('chat-reply'),
      angle: typeof reply.angle === 'string' ? reply.angle : 'Smart Angle',
      hook_detail: typeof reply.hook_detail === 'string' ? reply.hook_detail : '',
      reply: reply.reply.trim(),
    }))

  if (!replies.length) return null

  return {
    id: typeof batch.id === 'string' ? batch.id : createId('batch'),
    createdAt: typeof batch.createdAt === 'string' ? batch.createdAt : new Date().toISOString(),
    model: typeof batch.model === 'string' ? batch.model : DEFAULT_GEMINI_MODEL,
    vibes: Array.isArray(batch.vibes)
      ? batch.vibes.filter((vibe) => typeof vibe === 'string').slice(0, 4)
      : [],
    context: typeof batch.context === 'string' ? batch.context : '',
    imageCount: Number.isFinite(batch.imageCount)
      ? Math.max(0, Math.floor(batch.imageCount))
      : 0,
    matchStatus: batch.matchStatus === 'matched' ? 'matched' : 'not-matched',
    replies,
  }
}

function normalizeChat(chat) {
  if (!chat || typeof chat !== 'object') return null

  const messages = Array.isArray(chat.messages)
    ? chat.messages.map(normalizeChatMessage).filter(Boolean).slice(-CHAT_MESSAGE_LIMIT)
    : []
  const batches = Array.isArray(chat.batches)
    ? chat.batches.map(normalizeChatBatch).filter(Boolean).slice(0, CHAT_BATCH_LIMIT)
    : []
  const name = typeof chat.name === 'string' ? chat.name.trim().slice(0, CHAT_NAME_LIMIT) : ''
  const notes = typeof chat.notes === 'string' ? chat.notes.slice(0, 2000) : ''

  if (!name && !notes.trim() && !messages.length && !batches.length) return null

  const createdAt =
    typeof chat.createdAt === 'string' ? chat.createdAt : new Date().toISOString()

  return {
    id: typeof chat.id === 'string' ? chat.id : createId('chat'),
    name,
    matchStatus: chat.matchStatus === 'matched' ? 'matched' : 'not-matched',
    notes,
    messages,
    batches,
    createdAt,
    updatedAt: typeof chat.updatedAt === 'string' ? chat.updatedAt : createdAt,
  }
}

function readChats() {
  try {
    const parsed = JSON.parse(localStorage.getItem(CHATS_KEY) ?? '[]')
    if (!Array.isArray(parsed)) return []

    return parsed
      .map(normalizeChat)
      .filter(Boolean)
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
      .slice(0, CHAT_LIMIT)
  } catch {
    return []
  }
}

function persistChats(chats) {
  const prepared = chats
    .filter((chat) => !chatIsEmpty(chat))
    .slice()
    .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
    .slice(0, CHAT_LIMIT)
    .map((chat) => ({
      ...chat,
      messages: chat.messages.slice(-CHAT_MESSAGE_LIMIT),
      batches: chat.batches.slice(0, CHAT_BATCH_LIMIT),
    }))

  try {
    localStorage.setItem(CHATS_KEY, JSON.stringify(prepared))
  } catch {
    try {
      localStorage.setItem(CHATS_KEY, JSON.stringify(prepared.slice(0, 10)))
    } catch {
      // A blocked localStorage should never break the app.
    }
  }
}

function readImageFile(file) {
  return new Promise((resolve, reject) => {
    if (!file || !file.type?.startsWith('image/')) {
      reject(new Error('type'))
      return
    }
    if (file.size > MAX_IMAGE_BYTES) {
      reject(new Error('size'))
      return
    }

    const reader = new FileReader()
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : ''
      const comma = dataUrl.indexOf(',')
      if (comma === -1) {
        reject(new Error('read'))
        return
      }

      const header = dataUrl.slice(0, comma)
      const base64 = dataUrl.slice(comma + 1)
      const mimeType = header.match(/^data:([^;]+)/)?.[1] || file.type || 'image/png'

      resolve({
        id: createId('image'),
        dataUrl,
        base64,
        mimeType,
        name: file.name || 'Pasted screenshot',
        size: file.size,
      })
    }
    reader.onerror = () => reject(new Error('read'))
    reader.readAsDataURL(file)
  })
}

function LoadingGrid() {
  return (
    <div className="grid gap-3 sm:grid-cols-2" aria-hidden="true">
      {[0, 1, 2, 3].map((item) => (
        <div key={item} className="card animate-pulse p-4 sm:p-5">
          <div className="flex items-center justify-between">
            <div className="h-5 w-24 rounded-full bg-white/[0.06]" />
            <div className="h-3 w-5 rounded-full bg-white/[0.04]" />
          </div>
          <div className="mt-5 space-y-2.5">
            <div className="h-3 w-4/5 rounded-full bg-white/[0.05]" />
            <div className="h-3.5 w-full rounded-full bg-white/[0.06]" />
            <div className="h-3.5 w-11/12 rounded-full bg-white/[0.06]" />
            <div className="h-3.5 w-3/5 rounded-full bg-white/[0.06]" />
          </div>
          <div className="mt-6 flex gap-2">
            <div className="h-10 flex-1 rounded-xl bg-white/[0.04]" />
            <div className="h-10 flex-1 rounded-xl bg-amber-400/[0.04]" />
          </div>
        </div>
      ))}
    </div>
  )
}

function ErrorBanner({ error, onDismiss, onOpenSettings }) {
  if (!error) return null

  return (
    <div
      role="alert"
      className="mt-4 flex animate-fade-in items-start gap-3 rounded-2xl border border-rose-400/25 bg-rose-500/[0.07] p-3.5"
    >
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
      <div className="min-w-0 flex-1">
        <p className="text-[12px] font-semibold text-rose-100">{error.title}</p>
        <p className="mt-1 text-[11px] leading-relaxed text-rose-100/70">{error.message}</p>
        {error.action === 'settings' && (
          <button
            type="button"
            onClick={onOpenSettings}
            className="mt-2 inline-flex h-8 items-center gap-1 rounded-lg border border-rose-300/20 bg-rose-400/10 px-2.5 text-[11px] font-medium text-rose-100 transition hover:bg-rose-400/15"
          >
            Open settings
            <ArrowUpRight className="h-3 w-3" />
          </button>
        )}
      </div>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss error"
        className="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-rose-200/60 transition hover:bg-white/[0.06] hover:text-white"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  )
}

function ReplyCard({ reply, index, copied, spicing, busy, onCopy, onSpice }) {
  return (
    <article className="card flex flex-col p-4 transition-colors duration-200 hover:border-white/[0.14] sm:p-5">
      <div className="flex items-center justify-between gap-3">
        <span className="inline-flex min-w-0 items-center gap-1.5 rounded-full border border-white/[0.08] bg-white/[0.03] px-2.5 py-1 text-[10px] font-medium text-neutral-300">
          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-gradient-to-r from-[#ff8a5b] to-[#ff3d8b]" />
          <span className="truncate">{reply.angle}</span>
        </span>
        <span className="shrink-0 text-[10px] tabular-nums tracking-wider text-muted">
          {String(index + 1).padStart(2, '0')}
        </span>
      </div>

      {reply.hook_detail && (
        <p className="mt-3 text-[11px] leading-relaxed text-muted">
          <span className="font-medium text-neutral-400">Spotted:</span> {reply.hook_detail}
        </p>
      )}

      <p className="mt-3 flex-1 text-[15px] font-semibold leading-relaxed text-white">
        {reply.reply}
      </p>

      <div className="mt-4 flex gap-2 border-t border-white/[0.06] pt-3">
        <button
          type="button"
          onClick={() => onCopy(reply)}
          className={`inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl border text-[11px] font-medium transition active:scale-[0.99] ${
            copied
              ? 'border-emerald-400/30 bg-emerald-400/10 text-emerald-300'
              : 'border-white/10 bg-white/[0.04] text-neutral-200 hover:border-white/20 hover:bg-white/[0.07]'
          }`}
        >
          {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
          {copied ? 'Copied!' : 'Copy'}
        </button>

        <button
          type="button"
          onClick={() => onSpice(reply)}
          disabled={busy}
          className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl border border-amber-400/20 bg-amber-400/[0.06] text-[11px] font-medium text-amber-200 transition hover:border-amber-400/35 hover:bg-amber-400/10 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50"
        >
          {spicing ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Flame className="h-3.5 w-3.5" />
          )}
          {spicing ? 'Spicing…' : 'Spicier / Retry'}
        </button>
      </div>
    </article>
  )
}

function HistoryDrawer({ history, open, onToggle, onClear, onCopy, copiedId }) {
  return (
    <section className="mt-8 sm:mt-10" aria-label="Recent history">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        aria-controls="recent-history"
        className="card flex w-full items-center justify-between gap-3 p-4 text-left transition hover:border-white/[0.12] active:scale-[0.995]"
      >
        <span className="flex items-center gap-2.5">
          <span className="grid h-9 w-9 place-items-center rounded-xl border border-white/10 bg-white/[0.03] text-neutral-300">
            <HistoryIcon className="h-4 w-4" />
          </span>
          <span>
            <span className="block text-sm font-medium text-white">Recent History</span>
            <span className="mt-0.5 block text-[11px] text-muted">
              {history.length
                ? `${history.length} saved ${history.length === 1 ? 'batch' : 'batches'} · last 15 kept`
                : 'Your last 15 batches live here'}
            </span>
          </span>
        </span>

        <span className="flex items-center gap-2">
          {history.length > 0 && (
            <span className="rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[10px] font-medium tabular-nums text-neutral-300">
              {history.length}
            </span>
          )}
          <ChevronDown
            className={`h-4 w-4 text-muted transition-transform duration-200 ${
              open ? 'rotate-180' : ''
            }`}
          />
        </span>
      </button>

      {open && (
        <div id="recent-history" className="card mt-2 animate-fade-in p-4">
          <div className="flex items-center justify-between gap-3">
            <p className="text-[11px] text-muted">Saved on this device. Only the last 15 are kept.</p>
            <button
              type="button"
              onClick={onClear}
              disabled={!history.length}
              className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-2.5 text-[10px] font-medium text-neutral-300 transition hover:border-rose-400/30 hover:text-rose-200 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Trash2 className="h-3 w-3" />
              Clear History
            </button>
          </div>

          {history.length === 0 ? (
            <div className="mt-3 flex flex-col items-center rounded-2xl border border-dashed border-white/10 bg-black/20 px-4 py-8 text-center">
              <HistoryIcon className="h-5 w-5 text-neutral-600" />
              <p className="mt-2 text-xs font-medium text-neutral-300">No saved batches yet</p>
              <p className="mt-1 text-[11px] text-muted">
                Your generated replies will show up here.
              </p>
            </div>
          ) : (
            <div className="mt-3 space-y-2">
              {history.map((batch) => (
                <details
                  key={batch.id}
                  className="group overflow-hidden rounded-2xl border border-white/[0.06] bg-black/25"
                >
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-3 p-3 [&::-webkit-details-marker]:hidden">
                    <span className="min-w-0">
                      <span className="flex items-center gap-2">
                        <span className="text-[12px] font-medium text-neutral-200">
                          {formatHistoryDate(batch.createdAt)}
                        </span>
                        <span className="text-[10px] text-muted">{modelLabel(batch.model)}</span>
                      </span>
                      <span className="mt-0.5 block truncate text-[10px] text-muted">
                        {batch.matchStatus === 'matched'
                          ? 'matched chat'
                          : batch.matchStatus === 'not-matched'
                            ? 'profile opener'
                            : 'saved batch'}
                        {batch.vibes.length ? ` · ${batch.vibes.join(' · ')}` : ''}
                        {batch.imageCount
                          ? ` · ${batch.imageCount} screenshot${batch.imageCount === 1 ? '' : 's'}`
                          : ''}
                      </span>
                    </span>
                    <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted transition-transform group-open:rotate-180" />
                  </summary>

                  <div className="space-y-3 border-t border-white/[0.06] p-3">
                    {batch.context && (
                      <p className="line-clamp-2 rounded-lg bg-white/[0.02] px-2.5 py-2 text-[11px] leading-relaxed text-muted">
                        “{batch.context}”
                      </p>
                    )}

                    {batch.replies.map((reply) => (
                      <div
                        key={reply.id}
                        className="border-b border-white/[0.05] pb-3 last:border-0 last:pb-0"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex min-w-0 items-center gap-1.5 rounded-full border border-white/[0.08] bg-white/[0.03] px-2 py-0.5 text-[9px] font-medium text-neutral-300">
                            <span className="h-1 w-1 shrink-0 rounded-full bg-gradient-to-r from-[#ff8a5b] to-[#ff3d8b]" />
                            <span className="truncate">{reply.angle}</span>
                          </span>
                          <button
                            type="button"
                            onClick={() => onCopy(reply)}
                            className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md px-1.5 text-[10px] font-medium text-muted transition hover:bg-white/[0.05] hover:text-white"
                          >
                            {copiedId === reply.id ? (
                              <Check className="h-3 w-3 text-emerald-400" />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                            {copiedId === reply.id ? 'Copied' : 'Copy'}
                          </button>
                        </div>

                        {reply.hook_detail && (
                          <p className="mt-1.5 text-[10px] leading-relaxed text-muted">
                            Spotted: {reply.hook_detail}
                          </p>
                        )}
                        <p className="mt-1.5 text-[13px] leading-relaxed text-neutral-100">
                          {reply.reply}
                        </p>
                      </div>
                    ))}
                  </div>
                </details>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  )
}

function ChatsDrawer({ open, onClose, chats, activeId, onOpen, onNew, onDelete }) {
  useEffect(() => {
    if (!open) return undefined

    const onKeyDown = (event) => {
      if (event.key === 'Escape') onClose()
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, onClose])

  if (!open) return null

  const saved = chats
    .filter((chat) => !chatIsEmpty(chat))
    .slice()
    .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-label="Saved chats"
    >
      <button
        type="button"
        aria-label="Close saved chats"
        onClick={onClose}
        className="absolute inset-0 bg-black/75 backdrop-blur-sm"
      />

      <div className="relative z-10 flex max-h-[86dvh] w-full max-w-md flex-col overflow-hidden rounded-t-3xl border border-white/10 bg-[#101010] shadow-2xl sm:rounded-3xl">
        <div className="flex items-start justify-between gap-3 border-b border-white/[0.06] p-4">
          <div>
            <h2 className="text-base font-semibold tracking-tight text-white">Your chats</h2>
            <p className="mt-0.5 text-[11px] text-muted">
              {saved.length
                ? `${saved.length} saved conversation${saved.length === 1 ? '' : 's'}`
                : 'Saved on this device'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="grid h-8 w-8 place-items-center rounded-lg border border-white/10 bg-white/[0.03] text-neutral-400 transition hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-3">
          {saved.length === 0 ? (
            <div className="flex flex-col items-center rounded-2xl border border-dashed border-white/10 bg-black/20 px-4 py-10 text-center">
              <MessagesSquare className="h-5 w-5 text-neutral-600" />
              <p className="mt-2 text-xs font-medium text-neutral-300">No saved chats yet</p>
              <p className="mt-1 max-w-[250px] text-[11px] leading-relaxed text-muted">
                Add her name and a message, then generate. The transcript stays here so you can
                pick it up when she replies.
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              {saved.map((chat) => {
                const active = chat.id === activeId
                const messages = chat.messages ?? []
                const batches = chat.batches ?? []

                return (
                  <div
                    key={chat.id}
                    className={`flex items-center gap-1 rounded-2xl border transition ${
                      active
                        ? 'border-rose-400/30 bg-rose-400/[0.07]'
                        : 'border-white/[0.07] bg-black/25'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onOpen(chat)}
                      className="min-w-0 flex-1 p-3 text-left"
                    >
                      <span className="flex items-center justify-between gap-2">
                        <span className="truncate text-[13px] font-medium text-white">
                          {chat.name.trim() || 'Untitled chat'}
                        </span>
                        <span className="shrink-0 text-[9px] text-muted">
                          {formatHistoryDate(chat.updatedAt)}
                        </span>
                      </span>
                      <span className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px] text-muted">
                        <span>{chat.matchStatus === 'matched' ? 'matched' : 'not matched'}</span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {messages.length} msg{messages.length === 1 ? '' : 's'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {batches.length} batch{batches.length === 1 ? '' : 'es'}
                        </span>
                      </span>
                      <span className="mt-1 block truncate text-[11px] text-neutral-400">
                        {chatPreview(chat)}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onDelete(chat.id)}
                      aria-label={`Delete ${chat.name.trim() || 'untitled chat'}`}
                      className="mr-2 grid h-8 w-8 shrink-0 place-items-center rounded-lg text-muted transition hover:bg-rose-400/10 hover:text-rose-300"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )
              })}
            </div>
          )}
        </div>

        <div className="border-t border-white/[0.06] p-3">
          <p className="mb-2 text-center text-[10px] leading-relaxed text-muted">
            Transcripts and generated messages are saved in this browser. Screenshots stay in the
            current session.
          </p>
          <button
            type="button"
            onClick={onNew}
            className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#ff9a5b] via-[#ff5c7c] to-[#ff3d8b] text-[13px] font-semibold text-[#1a060d] transition hover:brightness-105 active:scale-[0.995]"
          >
            <Plus className="h-4 w-4" strokeWidth={2.5} />
            New chat
          </button>
        </div>
      </div>
    </div>
  )
}

export default function App() {
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [images, setImages] = useState([])
  const [chats, setChats] = useState(readChats)
  const [activeChatId, setActiveChatId] = useState(null)
  const [chatsOpen, setChatsOpen] = useState(false)
  const [messageDraft, setMessageDraft] = useState('')
  const [messageRole, setMessageRole] = useState('her')
  const [resultMode, setResultMode] = useState('not-matched')
  const [vibes, setVibes] = useState(['auto'])
  const [isDragging, setIsDragging] = useState(false)
  const [isGenerating, setIsGenerating] = useState(false)
  const [replies, setReplies] = useState([])
  const [copiedId, setCopiedId] = useState(null)
  const [toast, setToast] = useState(null)
  const [error, setError] = useState(null)
  const [spicingId, setSpicingId] = useState(null)
  const [history, setHistory] = useState(readHistory)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [currentBatchId, setCurrentBatchId] = useState(null)

  const fileInputRef = useRef(null)
  const resultsRef = useRef(null)
  const imagesRef = useRef([])
  const activeChatIdRef = useRef(null)
  const chatsRef = useRef(chats)
  const dragDepth = useRef(0)
  const toastTimer = useRef(null)
  const copyTimer = useRef(null)

  const activeChat = chats.find((chat) => chat.id === activeChatId) ?? null
  const chatName = activeChat?.name ?? ''
  const chatNotes = activeChat?.notes ?? ''
  const chatMessages = activeChat?.messages ?? []
  const matchStatus = activeChat?.matchStatus ?? 'not-matched'
  const savedChats = chats.filter((chat) => !chatIsEmpty(chat))

  useEffect(() => {
    return () => {
      if (toastTimer.current) clearTimeout(toastTimer.current)
      if (copyTimer.current) clearTimeout(copyTimer.current)
    }
  }, [])

  useEffect(() => {
    imagesRef.current = images
  }, [images])

  useEffect(() => {
    activeChatIdRef.current = activeChatId
  }, [activeChatId])

  useEffect(() => {
    chatsRef.current = chats
  }, [chats])

  useEffect(() => {
    const flush = () => persistChats(chatsRef.current)
    window.addEventListener('pagehide', flush)
    return () => window.removeEventListener('pagehide', flush)
  }, [])

  // Reopen the most recent conversation on load so a returning chat is ready to continue.
  useEffect(() => {
    if (activeChatIdRef.current || !chats.length) return

    const first = chats[0]
    activeChatIdRef.current = first.id
    setActiveChatId(first.id)

    const latest = first.batches[0]
    if (latest) {
      setReplies(latest.replies.map((reply) => ({ ...reply })))
      setCurrentBatchId(latest.id)
      setResultMode(latest.matchStatus)
    }
    // Runs once against the chats loaded from storage.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const timer = setTimeout(() => persistChats(chats), 250)
    return () => clearTimeout(timer)
  }, [chats])

  useEffect(() => {
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(history))
    } catch {
      // A full or blocked localStorage should never break generation.
    }
  }, [history])

  const closeSettings = useCallback(() => setSettingsOpen(false), [])

  const showToast = useCallback((message, tone = 'success') => {
    if (toastTimer.current) clearTimeout(toastTimer.current)
    setToast({ message, tone, id: Date.now() })
    toastTimer.current = setTimeout(() => setToast(null), 2800)
  }, [])

  const handleImageFiles = useCallback(
    async (fileList) => {
      const files = Array.from(fileList ?? []).filter(Boolean)
      if (!files.length) return

      const imageFiles = files.filter((file) => file.type.startsWith('image/'))
      if (!imageFiles.length) {
        showToast('Those files are not images', 'error')
        return
      }

      const current = imagesRef.current
      if (current.length >= MAX_IMAGES) {
        showToast(`You can add up to ${MAX_IMAGES} screenshots`, 'error')
        return
      }

      const results = await Promise.all(
        imageFiles.map(async (file) => {
          try {
            return { image: await readImageFile(file) }
          } catch (error) {
            return { error: error?.message || 'read' }
          }
        }),
      )
      const prepared = results.filter((item) => item.image).map((item) => item.image)
      const failed = results.filter((item) => item.error)

      if (!prepared.length) {
        const sizeFailed = failed.some((item) => item.error === 'size')
        showToast(
          sizeFailed
            ? `Each screenshot must be under ${formatBytes(MAX_IMAGE_BYTES)}`
            : 'Could not read one of those images',
          'error',
        )
        return
      }

      const next = [...current]
      let totalBytes = current.reduce((sum, item) => sum + item.size, 0)
      let skipped = failed.length

      for (const item of prepared) {
        if (next.length >= MAX_IMAGES || totalBytes + item.size > MAX_TOTAL_IMAGE_BYTES) {
          skipped += 1
          continue
        }
        next.push(item)
        totalBytes += item.size
      }

      const added = next.length - current.length
      if (!added) {
        showToast('Those screenshots are too large together — remove one and retry', 'error')
        return
      }

      imagesRef.current = next
      setImages(next)

      if (skipped) {
        showToast(
          `Added ${added}; ${skipped} skipped (max ${MAX_IMAGES} shots / ${formatBytes(MAX_TOTAL_IMAGE_BYTES)})`,
          'error',
        )
      } else {
        showToast(`${added} screenshot${added === 1 ? '' : 's'} added`)
      }
    },
    [showToast],
  )

  const removeImage = (id) => {
    const next = imagesRef.current.filter((item) => item.id !== id)
    imagesRef.current = next
    setImages(next)
  }

  const clearImages = () => {
    imagesRef.current = []
    setImages([])
  }

  const ensureActiveChat = () => {
    const currentId = activeChatIdRef.current
    if (currentId) return currentId

    const chat = createChat()
    activeChatIdRef.current = chat.id
    setActiveChatId(chat.id)
    setChats((previous) => [chat, ...previous])
    return chat.id
  }

  const updateActiveChat = (mutator) => {
    const id = ensureActiveChat()
    const now = new Date().toISOString()

    setChats((previous) =>
      previous.map((chat) =>
        chat.id === id ? { ...mutator(chat), id: chat.id, updatedAt: now } : chat,
      ),
    )
  }

  const changeChatName = (value) =>
    updateActiveChat((chat) => ({ ...chat, name: value.slice(0, CHAT_NAME_LIMIT) }))

  const changeChatNotes = (value) =>
    updateActiveChat((chat) => ({ ...chat, notes: value.slice(0, 2000) }))

  const changeMatchStatus = (status) =>
    updateActiveChat((chat) => ({ ...chat, matchStatus: status }))

  const addChatMessage = () => {
    const text = messageDraft.trim()
    if (!text) return

    const id = ensureActiveChat()
    const now = new Date().toISOString()
    const message = {
      id: createId('message'),
      role: messageRole,
      text: text.slice(0, MESSAGE_LIMIT),
      at: now,
    }

    setChats((previous) =>
      previous.map((chat) =>
        chat.id === id
          ? {
              ...chat,
              messages: [...chat.messages, message].slice(-CHAT_MESSAGE_LIMIT),
              updatedAt: now,
            }
          : chat,
      ),
    )
    setMessageDraft('')
  }

  const removeChatMessage = (messageId) =>
    updateActiveChat((chat) => ({
      ...chat,
      messages: chat.messages.filter((message) => message.id !== messageId),
    }))

  const clearChatMessages = () =>
    updateActiveChat((chat) => ({ ...chat, messages: [] }))

  const openChat = (chat) => {
    if (!chat) return

    activeChatIdRef.current = chat.id
    setActiveChatId(chat.id)
    setChatsOpen(false)
    imagesRef.current = []
    setImages([])
    setError(null)
    setCopiedId(null)
    setMessageDraft('')

    const latest = chat.batches[0]
    setReplies(latest ? latest.replies.map((reply) => ({ ...reply })) : [])
    setCurrentBatchId(latest?.id ?? null)
    setResultMode(latest?.matchStatus ?? chat.matchStatus)
    showToast(`Opened ${chat.name.trim() || 'Untitled chat'}`)
  }

  const startNewChat = () => {
    const current = chats.find((chat) => chat.id === activeChatIdRef.current)

    setChatsOpen(false)
    setMessageDraft('')
    setError(null)
    setCopiedId(null)
    setReplies([])
    setCurrentBatchId(null)
    setResultMode('not-matched')
    imagesRef.current = []
    setImages([])

    if (current && chatIsEmpty(current)) {
      showToast('Ready for a new chat')
      return
    }

    const chat = createChat()
    activeChatIdRef.current = chat.id
    setActiveChatId(chat.id)
    setChats((previous) => [chat, ...previous])
    showToast('New chat started')
  }

  const deleteChat = (id) => {
    const chat = chats.find((item) => item.id === id)
    const label = chat?.name.trim() || 'this chat'
    if (typeof window !== 'undefined' && !window.confirm(`Delete ${label} and its saved messages?`)) {
      return
    }

    const remaining = chats.filter((item) => item.id !== id)
    setChats(remaining)

    if (activeChatIdRef.current === id) {
      const next = remaining.find((item) => !chatIsEmpty(item)) ?? null
      const latest = next?.batches[0]
      activeChatIdRef.current = next?.id ?? null
      setActiveChatId(next?.id ?? null)
      imagesRef.current = []
      setImages([])
      setReplies(latest ? latest.replies.map((reply) => ({ ...reply })) : [])
      setCurrentBatchId(latest?.id ?? null)
      setResultMode(latest?.matchStatus ?? next?.matchStatus ?? 'not-matched')
    }

    showToast('Chat deleted')
  }

  // Paste screenshots straight from the clipboard anywhere on the page.
  useEffect(() => {
    const onPaste = (event) => {
      const items = event.clipboardData?.items
      if (!items?.length) return

      const files = Array.from(items)
        .filter((item) => item.type.startsWith('image/'))
        .map((item) => item.getAsFile())
        .filter(Boolean)

      if (!files.length) return
      event.preventDefault()
      handleImageFiles(files)
    }

    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [handleImageFiles])

  const handleDragEnter = (event) => {
    event.preventDefault()
    dragDepth.current += 1
    setIsDragging(true)
  }

  const handleDragOver = (event) => {
    event.preventDefault()
    event.dataTransfer.dropEffect = 'copy'
  }

  const handleDragLeave = (event) => {
    event.preventDefault()
    dragDepth.current = Math.max(0, dragDepth.current - 1)
    if (dragDepth.current === 0) setIsDragging(false)
  }

  const handleDrop = (event) => {
    event.preventDefault()
    dragDepth.current = 0
    setIsDragging(false)
    const files = event.dataTransfer.files
    if (files?.length) handleImageFiles(files)
  }

  const toggleVibe = (id) => {
    setVibes((current) => {
      if (id === 'auto') return ['auto']
      const withoutAuto = current.filter((vibe) => vibe !== 'auto')
      if (withoutAuto.includes(id)) {
        const next = withoutAuto.filter((vibe) => vibe !== id)
        return next.length ? next : ['auto']
      }
      return [...withoutAuto, id]
    })
  }

  const handleGenerate = async () => {
    if (isGenerating || spicingId) return

    const { apiKey, model } = readLocalSettings()
    if (!apiKey) {
      setSettingsOpen(true)
      showToast('Add your Gemini API key to generate replies.', 'error')
      return
    }

    if (!images.length && !chatNotes.trim() && !chatMessages.length) {
      showToast('Add a screenshot, a message, or some notes first.', 'error')
      return
    }

    const trimmedNotes = chatNotes.trim()
    const vibeLabels = selectedVibeLabels(vibes)
    const imagePayload = images.map((item) => ({
      mimeType: item.mimeType,
      base64: item.base64,
    }))
    const mode = matchStatus
    const messagePayload = chatMessages.slice(-40).map(({ role, text }) => ({ role, text }))
    const previousReplies = (activeChat?.batches?.[0]?.replies ?? []).map((item) => item.reply)
    const chatId = ensureActiveChat()

    setError(null)
    setCopiedId(null)
    setIsGenerating(true)
    setReplies([])
    setResultMode(mode)

    try {
      const generated = await fetchGeminiReplies({
        apiKey,
        model,
        context: trimmedNotes,
        vibes: vibeLabels,
        images: imagePayload,
        matchStatus: mode,
        messages: messagePayload,
        previousReplies,
      })

      const nextReplies = generated.map((item) => ({ ...item, id: createId('reply') }))
      const batchId = createId('batch')
      const batch = {
        id: batchId,
        createdAt: new Date().toISOString(),
        model,
        vibes: vibeLabels,
        context: trimmedNotes.slice(0, 400),
        hasImage: imagePayload.length > 0,
        imageCount: imagePayload.length,
        matchStatus: mode,
        replies: nextReplies,
      }

      setHistory((previous) => [batch, ...previous].slice(0, HISTORY_LIMIT))
      setChats((previous) =>
        previous.map((chat) =>
          chat.id === chatId
            ? {
                ...chat,
                batches: [batch, ...chat.batches].slice(0, CHAT_BATCH_LIMIT),
                updatedAt: new Date().toISOString(),
              }
            : chat,
        ),
      )
      if (activeChatIdRef.current === chatId) {
        setReplies(nextReplies)
        setCurrentBatchId(batchId)
        setTimeout(() => {
          resultsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
        }, 80)
      }
    } catch (err) {
      setError({
        title: "Couldn't generate replies",
        message: err?.message || 'Something went wrong. Please try again.',
        action: err?.action ?? null,
      })
    } finally {
      setIsGenerating(false)
    }
  }

  const handleSpice = async (reply) => {
    if (isGenerating || spicingId) return

    const { apiKey, model } = readLocalSettings()
    if (!apiKey) {
      setSettingsOpen(true)
      showToast('Add your Gemini API key to spice this reply.', 'error')
      return
    }

    const vibeLabels = selectedVibeLabels(vibes)
    const imagePayload = images.map((item) => ({
      mimeType: item.mimeType,
      base64: item.base64,
    }))
    const chatId = activeChatIdRef.current

    setError(null)
    setCopiedId(null)
    setSpicingId(reply.id)

    try {
      const improved = await fetchRefinedReply({
        apiKey,
        model,
        context: chatNotes.trim(),
        vibes: vibeLabels,
        images: imagePayload,
        matchStatus: resultMode,
        messages: chatMessages.slice(-40).map(({ role, text }) => ({ role, text })),
        reply,
      })

      const nextReply = { ...reply, ...improved, id: reply.id }
      if (activeChatIdRef.current === chatId) {
        setReplies((current) =>
          current.map((item) => (item.id === reply.id ? nextReply : item)),
        )
      }

      if (currentBatchId) {
        setHistory((current) =>
          current.map((batch) =>
            batch.id === currentBatchId
              ? {
                  ...batch,
                  replies: batch.replies.map((item) =>
                    item.id === reply.id ? nextReply : item,
                  ),
                }
              : batch,
          ),
        )

        setChats((current) =>
          current.map((chat) =>
            chat.id === chatId
              ? {
                  ...chat,
                  batches: chat.batches.map((batch) =>
                    batch.id === currentBatchId
                      ? {
                          ...batch,
                          replies: batch.replies.map((item) =>
                            item.id === reply.id ? nextReply : item,
                          ),
                        }
                      : batch,
                  ),
                  updatedAt: new Date().toISOString(),
                }
              : chat,
          ),
        )
      }

      showToast('Made it spicier')
    } catch (err) {
      const message = err?.message || 'Something went wrong. Please try again.'
      setError({
        title: "Couldn't refresh that reply",
        message,
        action: err?.action ?? null,
      })
      showToast(message, 'error')
    } finally {
      setSpicingId(null)
    }
  }

  const handleCopy = async (reply) => {
    let copied = false
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(reply.reply)
        copied = true
      } else {
        copied = copyWithFallback(reply.reply)
      }
    } catch {
      copied = copyWithFallback(reply.reply)
    }

    if (!copied) {
      showToast('Could not copy — press and hold to copy', 'error')
      return
    }

    setCopiedId(reply.id)
    showToast('Copied to clipboard')
    if (copyTimer.current) clearTimeout(copyTimer.current)
    copyTimer.current = setTimeout(() => setCopiedId(null), 2000)
  }

  const handleClearHistory = () => {
    setHistory([])
    showToast('History cleared')
  }

  const vibeSummary = vibes.includes('auto')
    ? 'Auto-Mix balancing all angles'
    : `${vibes.length} ${vibes.length === 1 ? 'vibe' : 'vibes'} selected`
  const totalImageBytes = images.reduce((sum, item) => sum + item.size, 0)
  const isMatched = matchStatus === 'matched'
  const resultIsMatched = resultMode === 'matched'

  const busy = isGenerating || Boolean(spicingId)

  return (
    <div className="relative min-h-dvh overflow-x-hidden bg-[#0a0a0a]">
      {/* Ambient glow */}
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-0 overflow-hidden">
        <div className="absolute -top-40 left-1/2 h-[440px] w-[560px] -translate-x-1/2 rounded-full bg-[radial-gradient(ellipse_at_center,rgba(255,92,124,0.13),transparent_68%)] blur-2xl" />
        <div className="absolute -bottom-24 -right-24 h-[320px] w-[320px] rounded-full bg-[radial-gradient(circle,rgba(255,154,91,0.07),transparent_70%)] blur-2xl" />
      </div>

      <header className="sticky top-0 z-30 border-b border-white/[0.06] bg-[#0a0a0a]/80 backdrop-blur-xl">
        <div className="mx-auto flex h-16 w-full max-w-3xl items-center justify-between px-4 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-[#ff9a5b] via-[#ff5c7c] to-[#ff3d8b] text-[#1a060d] shadow-[0_0_24px_-4px_rgba(255,61,139,0.5)]">
              <Sparkles className="h-[18px] w-[18px]" strokeWidth={2.5} />
            </div>
            <div className="flex items-center gap-2">
              <span className="text-[17px] font-semibold tracking-[-0.02em] text-white">RizzCraft</span>
              <span className="rounded-full border border-white/10 bg-white/[0.04] px-1.5 py-0.5 text-[9px] font-medium uppercase tracking-wider text-neutral-400">
                beta
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setChatsOpen(true)}
              aria-label="Open saved chats"
              className="relative grid h-10 w-10 place-items-center rounded-xl border border-white/[0.08] bg-white/[0.03] text-neutral-400 transition hover:border-white/15 hover:text-white active:scale-95"
            >
              <MessagesSquare className="h-[18px] w-[18px]" />
              {savedChats.length > 0 && (
                <span className="absolute -right-1 -top-1 grid h-4 min-w-4 place-items-center rounded-full border border-[#0a0a0a] bg-rose-500 px-1 text-[9px] font-semibold text-white">
                  {savedChats.length > 9 ? '9+' : savedChats.length}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              aria-label="Open settings"
              className="grid h-10 w-10 place-items-center rounded-xl border border-white/[0.08] bg-white/[0.03] text-neutral-400 transition hover:border-white/15 hover:text-white active:scale-95"
            >
              <SettingsIcon className="h-[18px] w-[18px]" />
            </button>
          </div>
        </div>
      </header>

      <main className="relative z-10 mx-auto w-full max-w-3xl px-4 pb-2 sm:px-6">
        <section className="pt-8 sm:pt-12">
          <div className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.08] bg-white/[0.03] px-3 py-1.5 text-[11px] font-medium text-neutral-300">
            <Sparkles className="h-3 w-3 text-rose-400" />
            Hinge profile &amp; chat copilot
          </div>

          <h1 className="mt-4 max-w-xl text-[32px] font-semibold leading-[1.06] tracking-[-0.035em] text-white sm:text-5xl">
            Turn her profile into <span className="text-gradient">your next move.</span>
          </h1>

          <p className="mt-3 max-w-md text-[15px] leading-relaxed text-neutral-400">
            Add profile photos, prompts, and chat screenshots. We&apos;ll find the details that
            get a reply — or keep the conversation moving.
          </p>
        </section>

        <section className="mt-7 animate-fade-up sm:mt-9">
          <div className="card p-4 sm:p-5">
            <div className="mb-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <span className="grid h-6 w-6 place-items-center rounded-full border border-white/10 bg-white/[0.03] text-[10px] font-semibold text-neutral-400">
                  01
                </span>
                <h2 className="text-sm font-medium text-white">The evidence</h2>
              </div>
              <span className="text-[11px] text-muted">
                {images.length ? `${images.length}/${MAX_IMAGES} screenshots` : 'Profile + chat'}
              </span>
            </div>

            <div className="mb-3 flex items-center gap-2 rounded-2xl border border-white/[0.08] bg-white/[0.02] p-2">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-white/10 bg-white/[0.03] text-neutral-300">
                <MessagesSquare className="h-4 w-4" />
              </span>
              <div className="min-w-0 flex-1">
                <input
                  value={chatName}
                  onChange={(event) => changeChatName(event.target.value)}
                  placeholder="Her name"
                  aria-label="Chat label"
                  maxLength={CHAT_NAME_LIMIT}
                  className="w-full bg-transparent text-[13px] font-medium text-white placeholder:text-muted outline-none"
                />
                <p className="mt-0.5 truncate text-[10px] text-muted">
                  {chatMessages.length
                    ? `${chatMessages.length} msg${chatMessages.length === 1 ? '' : 's'}`
                    : 'New chat'}
                  {' · '}
                  {isMatched ? 'matched' : 'not matched'}
                </p>
              </div>
              <button
                type="button"
                onClick={startNewChat}
                className="inline-flex h-9 shrink-0 items-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 text-[11px] font-medium text-neutral-300 transition hover:border-white/20 hover:text-white"
              >
                <Plus className="h-3.5 w-3.5" />
                New
              </button>
              <button
                type="button"
                onClick={() => setChatsOpen(true)}
                aria-label="Open saved chats"
                className="inline-flex h-9 shrink-0 items-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 text-[11px] font-medium text-neutral-300 transition hover:border-rose-400/30 hover:text-white"
              >
                <MessagesSquare className="h-3.5 w-3.5" />
                {savedChats.length > 1 ? savedChats.length : 'Chats'}
              </button>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              aria-label="Upload Hinge screenshots"
              onChange={(event) => {
                const files = Array.from(event.target.files ?? [])
                if (files.length) handleImageFiles(files)
                event.target.value = ''
              }}
            />

            <div
              onDragEnter={handleDragEnter}
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
            >
              {images.length > 0 ? (
                <div
                  className={`rounded-2xl border p-3 transition ${
                    isDragging
                      ? 'border-rose-400/60 bg-rose-500/[0.06]'
                      : 'border-white/10 bg-black/30'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-[10px] font-medium uppercase tracking-wider text-muted">
                        {images.length} of {MAX_IMAGES} screenshots
                      </p>
                      <p className="mt-1 text-[11px] leading-relaxed text-muted">
                        Profile photos first, then prompts and chats.{' '}
                        {formatBytes(totalImageBytes)} total.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={clearImages}
                      className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 text-[11px] font-medium text-neutral-300 transition hover:border-rose-400/30 hover:text-rose-300"
                    >
                      <Trash2 className="h-3 w-3" />
                      Clear all
                    </button>
                  </div>

                  <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-4">
                    {images.map((item, index) => (
                      <div
                        key={item.id}
                        className="group relative overflow-hidden rounded-xl border border-white/10 bg-black/40"
                      >
                        <img
                          src={item.dataUrl}
                          alt={`Screenshot ${index + 1}: ${item.name}`}
                          className="aspect-[9/16] w-full object-cover"
                        />
                        <span className="absolute left-1.5 top-1.5 grid h-5 min-w-5 place-items-center rounded-md bg-black/70 px-1 text-[9px] font-semibold text-white backdrop-blur">
                          {index + 1}
                        </span>
                        <button
                          type="button"
                          onClick={() => removeImage(item.id)}
                          aria-label={`Remove screenshot ${index + 1}`}
                          className="absolute right-1.5 top-1.5 grid h-6 w-6 place-items-center rounded-md bg-black/70 text-neutral-300 backdrop-blur transition hover:bg-rose-500/80 hover:text-white"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </div>
                    ))}

                    {images.length < MAX_IMAGES && (
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="flex aspect-[9/16] flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-white/15 bg-white/[0.02] text-muted transition hover:border-rose-400/40 hover:text-white"
                      >
                        <ImagePlus className="h-4 w-4" />
                        <span className="text-[10px] font-medium">Add</span>
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className={`group flex w-full flex-col items-center justify-center rounded-2xl border border-dashed px-4 py-8 text-center transition ${
                    isDragging
                      ? 'border-rose-400/60 bg-rose-500/[0.06]'
                      : 'border-white/15 bg-black/30 hover:border-white/25 hover:bg-white/[0.03]'
                  }`}
                >
                  <span
                    className={`grid h-11 w-11 place-items-center rounded-2xl border transition ${
                      isDragging
                        ? 'border-rose-400/30 bg-rose-400/10 text-rose-300'
                        : 'border-white/10 bg-white/[0.04] text-neutral-300 group-hover:text-white'
                    }`}
                  >
                    <ImagePlus className="h-5 w-5" />
                  </span>
                  <span className="mt-3 text-sm font-medium text-white">
                    Add her profile screenshots
                  </span>
                  <span className="mt-1 inline-flex flex-wrap items-center justify-center gap-1 text-xs text-muted">
                    Upload multiple, drag &amp; drop, or paste
                    <ClipboardPaste className="h-3.5 w-3.5" />
                    <kbd className="rounded border border-white/10 bg-white/[0.05] px-1 py-0.5 font-sans text-[10px] text-neutral-400">
                      Ctrl/⌘ + V
                    </kbd>
                  </span>
                  <span className="mt-1 text-[10px] text-muted">
                    Up to {MAX_IMAGES} images · profile photos, prompts &amp; chats
                  </span>
                </button>
              )}
            </div>

            <div className="mt-4">
              <div className="flex items-center justify-between gap-3">
                <p className="text-xs font-medium text-neutral-300">
                  Conversation <span className="font-normal text-muted">(saved)</span>
                </p>
                <div className="flex items-center gap-2">
                  <span className="text-[10px] tabular-nums text-muted">
                    {chatMessages.length} {chatMessages.length === 1 ? 'line' : 'lines'}
                  </span>
                  {chatMessages.length > 0 && (
                    <button
                      type="button"
                      onClick={clearChatMessages}
                      className="inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-[10px] font-medium text-muted transition hover:bg-white/[0.05] hover:text-rose-300"
                    >
                      <Trash2 className="h-2.5 w-2.5" />
                      Clear
                    </button>
                  )}
                </div>
              </div>

              <div className="mt-2 max-h-56 space-y-2 overflow-y-auto rounded-2xl border border-white/10 bg-black/30 p-3">
                {chatMessages.length === 0 ? (
                  <p className="py-2 text-center text-[11px] leading-relaxed text-muted">
                    Paste her last message below, or add what you already sent. This chat stays
                    saved on this device.
                  </p>
                ) : (
                  chatMessages.map((message) => (
                    <div
                      key={message.id}
                      className={`flex ${message.role === 'me' ? 'justify-end' : 'justify-start'}`}
                    >
                      <div
                        className={`relative max-w-[86%] rounded-2xl border px-3 py-2 ${
                          message.role === 'me'
                            ? 'border-rose-400/20 bg-rose-400/[0.08]'
                            : 'border-white/10 bg-white/[0.04]'
                        }`}
                      >
                        <p className="whitespace-pre-wrap break-words text-[12px] leading-relaxed text-neutral-100">
                          {message.text}
                        </p>
                        <p
                          className={`mt-1 text-[9px] uppercase tracking-wider ${
                            message.role === 'me' ? 'text-rose-200/50' : 'text-muted'
                          }`}
                        >
                          {message.role === 'me' ? 'You' : 'Her'}
                        </p>
                        <button
                          type="button"
                          onClick={() => removeChatMessage(message.id)}
                          aria-label="Remove message"
                          className="absolute -right-1.5 -top-1.5 grid h-5 w-5 place-items-center rounded-full border border-white/10 bg-[#111] text-muted transition hover:text-rose-300"
                        >
                          <X className="h-2.5 w-2.5" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>

              <div className="mt-2 flex items-center gap-1.5">
                <div className="flex shrink-0 rounded-xl border border-white/10 bg-white/[0.02] p-0.5">
                  {[
                    { id: 'her', label: 'Her' },
                    { id: 'me', label: 'You' },
                  ].map((role) => (
                    <button
                      key={role.id}
                      type="button"
                      aria-pressed={messageRole === role.id}
                      onClick={() => setMessageRole(role.id)}
                      className={`h-8 rounded-lg px-2.5 text-[11px] font-medium transition ${
                        messageRole === role.id
                          ? 'bg-white/[0.09] text-white'
                          : 'text-muted hover:text-neutral-200'
                      }`}
                    >
                      {role.label}
                    </button>
                  ))}
                </div>

                <input
                  value={messageDraft}
                  onChange={(event) => setMessageDraft(event.target.value.slice(0, MESSAGE_LIMIT))}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && !event.shiftKey) {
                      event.preventDefault()
                      addChatMessage()
                    }
                  }}
                  maxLength={MESSAGE_LIMIT}
                  placeholder={messageRole === 'her' ? 'Paste her new message…' : 'What did you send?'}
                  aria-label={messageRole === 'her' ? 'Her new message' : 'Your message'}
                  className="h-10 min-w-0 flex-1 rounded-xl border border-white/10 bg-black/40 px-3 text-[13px] text-white placeholder:text-muted outline-none transition focus:border-rose-400/50 focus:ring-2 focus:ring-rose-500/10"
                />

                <button
                  type="button"
                  onClick={addChatMessage}
                  disabled={!messageDraft.trim()}
                  aria-label="Add message to chat"
                  className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-rose-400/25 bg-rose-400/10 text-rose-200 transition hover:bg-rose-400/15 active:scale-95 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Plus className="h-4 w-4" strokeWidth={2.5} />
                </button>
              </div>
              <p className="mt-1.5 text-[10px] text-muted">
                Saved automatically for this chat. Screenshots stay in this session.
              </p>
            </div>

            <div className="mt-4">
              <div className="flex items-center justify-between gap-3">
                <label htmlFor="context" className="text-xs font-medium text-neutral-300">
                  Notes <span className="font-normal text-muted">(optional)</span>
                </label>
                <span className="text-[10px] tabular-nums text-muted">{chatNotes.length}/2000</span>
              </div>
              <textarea
                id="context"
                value={chatNotes}
                onChange={(event) => changeChatNotes(event.target.value)}
                rows={2}
                placeholder="Her prompt, bio, or anything worth remembering…"
                className="mt-2 w-full resize-none rounded-2xl border border-white/10 bg-black/40 px-3.5 py-3 text-[14px] leading-relaxed text-white placeholder:text-muted outline-none transition focus:border-rose-400/50 focus:ring-2 focus:ring-rose-500/10"
              />
            </div>
          </div>
        </section>
        <section className="mt-4">
          <div className="card p-4 sm:p-5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <span className="grid h-6 w-6 place-items-center rounded-full border border-white/10 bg-white/[0.03] text-[10px] font-semibold text-neutral-400">
                  02
                </span>
                <h2 className="text-sm font-medium text-white">Set the vibe</h2>
              </div>
              <span className="text-[11px] text-muted">
                {isMatched ? 'Matched chat' : 'Unmatched profile'}
              </span>
            </div>

            <div className="mt-3 rounded-2xl border border-white/[0.06] bg-black/20 p-3">
              <div className="flex items-center justify-between gap-3">
                <p className="text-xs font-medium text-neutral-300">Where are you with her?</p>
                <span className="text-[10px] text-muted">
                  {isMatched ? 'Advance the chat' : 'Earn the match'}
                </span>
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2">
                {MATCH_MODES.map((mode) => {
                  const active = matchStatus === mode.id
                  const Icon = mode.icon
                  return (
                    <button
                      key={mode.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => changeMatchStatus(mode.id)}
                      className={`flex items-start gap-2 rounded-xl border p-2.5 text-left transition active:scale-[0.99] ${
                        active
                          ? 'border-rose-400/35 bg-rose-400/10 text-rose-100'
                          : 'border-white/10 bg-white/[0.02] text-neutral-400 hover:border-white/20 hover:text-neutral-200'
                      }`}
                    >
                      <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <span className="min-w-0">
                        <span className="block text-[12px] font-medium">{mode.label}</span>
                        <span className="mt-0.5 block text-[10px] leading-snug opacity-70">
                          {mode.hint}
                        </span>
                      </span>
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="mt-4 flex items-center justify-between gap-3">
              <p className="text-xs font-medium text-neutral-300">Angles to use</p>
              <span className="text-[11px] text-muted">{vibeSummary}</span>
            </div>

            <div className="mt-2 flex flex-wrap gap-2">
              {VIBES.map((vibe) => {
                const active = vibes.includes(vibe.id)
                return (
                  <button
                    key={vibe.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => toggleVibe(vibe.id)}
                    className={`inline-flex h-10 items-center gap-1.5 rounded-full border px-3.5 text-[12.5px] font-medium transition active:scale-[0.97] ${
                      active
                        ? 'border-rose-400/35 bg-rose-400/10 text-rose-100 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]'
                        : 'border-white/10 bg-white/[0.02] text-neutral-400 hover:border-white/20 hover:text-neutral-200'
                    }`}
                  >
                    {active ? (
                      <Check className="h-3.5 w-3.5" strokeWidth={2.5} />
                    ) : (
                      <span className="h-1 w-1 rounded-full bg-neutral-600" />
                    )}
                    {vibe.label}
                  </button>
                )
              })}
            </div>
          </div>
        </section>
        <div className="mt-5">
          <button
            type="button"
            onClick={handleGenerate}
            disabled={busy}
            className="flex h-14 w-full items-center justify-center gap-2.5 rounded-2xl bg-gradient-to-r from-[#ff9a5b] via-[#ff5c7c] to-[#ff3d8b] text-[15px] font-semibold text-[#1a060d] shadow-[0_12px_44px_-14px_rgba(255,61,139,0.7)] transition hover:brightness-105 active:scale-[0.995] disabled:cursor-not-allowed disabled:opacity-80"
          >
            {isGenerating ? (
              <>
                <Loader2 className="h-5 w-5 animate-spin" />
                Reading her profile…
              </>
            ) : (
              <>
                <Wand2 className="h-[18px] w-[18px]" />
                {isMatched ? 'Generate Next Messages' : 'Generate Openers'}
                <span className="ml-1 rounded-full bg-black/15 px-2 py-0.5 text-[10px] font-semibold tracking-wide">
                  4
                </span>
              </>
            )}
          </button>

          <p className="mt-3 flex flex-wrap items-center justify-center gap-1.5 text-center text-[11px] text-muted">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-400/70" />
            <span>Powered by Gemini. Your key stays in this browser.</span>
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="font-medium text-neutral-300 underline decoration-white/20 underline-offset-2 transition hover:text-white"
            >
              Settings
            </button>
          </p>

          <ErrorBanner
            error={error}
            onDismiss={() => setError(null)}
            onOpenSettings={() => {
              setError(null)
              setSettingsOpen(true)
            }}
          />
        </div>
        {(isGenerating || replies.length > 0) && (
          <section ref={resultsRef} className="mt-8 scroll-mt-24 sm:mt-10">
            <div className="mb-3 flex items-end justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="grid h-6 w-6 place-items-center rounded-full border border-white/10 bg-white/[0.03] text-[10px] font-semibold text-neutral-400">
                    03
                  </span>
                  <h2 className="text-lg font-semibold tracking-tight text-white">
                    {resultIsMatched ? 'Keep it moving' : 'Open strong'}
                  </h2>
                  {!isGenerating && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/20 bg-emerald-400/10 px-2 py-0.5 text-[9px] font-medium uppercase tracking-wider text-emerald-300/90">
                      <span className="h-1 w-1 rounded-full bg-emerald-400" />
                      Live
                    </span>
                  )}
                </div>
                <p className="mt-1 pl-8 text-xs text-muted">
                  {isGenerating
                    ? 'Reading the room…'
                    : resultIsMatched
                      ? 'Next messages built from the chat.'
                      : 'Profile comments built to earn the match.'}
                </p>
              </div>

              {!isGenerating && (
                <button
                  type="button"
                  onClick={handleGenerate}
                  disabled={busy}
                  className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.03] px-3 text-[11px] font-medium text-neutral-300 transition hover:border-white/20 hover:text-white active:scale-95 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Try again
                </button>
              )}
            </div>

            {isGenerating ? (
              <LoadingGrid />
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                {replies.map((reply, index) => (
                  <ReplyCard
                    key={reply.id}
                    reply={reply}
                    index={index}
                    copied={copiedId === reply.id}
                    spicing={spicingId === reply.id}
                    busy={busy}
                    onCopy={handleCopy}
                    onSpice={handleSpice}
                  />
                ))}
              </div>
            )}
          </section>
        )}
        <HistoryDrawer
          history={history}
          open={historyOpen}
          onToggle={() => setHistoryOpen((current) => !current)}
          onClear={handleClearHistory}
          onCopy={handleCopy}
          copiedId={copiedId}
        />

        <footer className="mt-10 border-t border-white/[0.06] pb-[calc(2rem+env(safe-area-inset-bottom))] pt-6">
          <div className="flex items-start gap-2.5 text-[11px] leading-relaxed text-muted">
            <Smartphone className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <p>
              Make it feel like an app: open RizzCraft in Safari or Chrome, then choose{' '}
              <span className="text-neutral-400">Add to Home Screen</span>. Screenshots go straight
              from your browser to Gemini with your key — no RizzCraft server, no account.
            </p>
          </div>
          <p className="mt-4 text-[10px] uppercase tracking-[0.18em] text-muted">
            RizzCraft · Built for better first messages
          </p>
        </footer>
      </main>

      <SettingsModal open={settingsOpen} onClose={closeSettings} />

      <ChatsDrawer
        open={chatsOpen}
        onClose={() => setChatsOpen(false)}
        chats={chats}
        activeId={activeChatId}
        onOpen={openChat}
        onNew={startNewChat}
        onDelete={deleteChat}
      />

      {toast && (
        <div className="pointer-events-none fixed inset-x-0 bottom-[calc(1.5rem+env(safe-area-inset-bottom))] z-[60] flex justify-center px-4">
          <div
            key={toast.id}
            role="status"
            className="flex animate-toast-in items-center gap-2 rounded-full border border-white/10 bg-white px-4 py-2.5 text-[13px] font-medium text-[#0a0a0a] shadow-2xl"
          >
            {toast.tone === 'error' ? (
              <AlertCircle className="h-4 w-4 text-rose-600" />
            ) : (
              <Check className="h-4 w-4 text-emerald-600" strokeWidth={3} />
            )}
            {toast.message}
          </div>
        </div>
      )}
    </div>
  )
}



