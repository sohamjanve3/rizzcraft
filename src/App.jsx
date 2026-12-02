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
  History as HistoryIcon,
  ImagePlus,
  Loader2,
  RefreshCw,
  Settings as SettingsIcon,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Trash2,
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
          hasImage: Boolean(batch.hasImage),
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
                        {batch.vibes.length ? batch.vibes.join(' · ') : 'Auto-Mix (Best)'}
                        {batch.hasImage ? ' · screenshot' : ''}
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

export default function App() {
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [image, setImage] = useState(null)
  const [context, setContext] = useState('')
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
  const dragDepth = useRef(0)
  const toastTimer = useRef(null)
  const copyTimer = useRef(null)

  useEffect(() => {
    return () => {
      if (toastTimer.current) clearTimeout(toastTimer.current)
      if (copyTimer.current) clearTimeout(copyTimer.current)
    }
  }, [])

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

  const handleImageFile = useCallback(
    (file) => {
      if (!file) return
      if (!file.type.startsWith('image/')) {
        showToast('That file is not an image', 'error')
        return
      }
      if (file.size > 10 * 1024 * 1024) {
        showToast('Image is over 10MB — try a smaller screenshot', 'error')
        return
      }

      const reader = new FileReader()
      reader.onload = () => {
        const dataUrl = typeof reader.result === 'string' ? reader.result : ''
        const comma = dataUrl.indexOf(',')
        if (comma === -1) {
          showToast('Could not read that image', 'error')
          return
        }

        const header = dataUrl.slice(0, comma)
        const base64 = dataUrl.slice(comma + 1)
        const mimeType = header.match(/^data:([^;]+)/)?.[1] || file.type || 'image/png'

        setImage({
          dataUrl,
          base64,
          mimeType,
          name: file.name || 'Pasted screenshot',
          size: file.size,
        })
        showToast('Screenshot added')
      }
      reader.onerror = () => showToast('Could not read that image', 'error')
      reader.readAsDataURL(file)
    },
    [showToast],
  )

  // Paste screenshots straight from the clipboard anywhere on the page.
  useEffect(() => {
    const onPaste = (event) => {
      const items = event.clipboardData?.items
      if (!items?.length) return

      const imageItem = Array.from(items).find((item) => item.type.startsWith('image/'))
      if (!imageItem) return

      const file = imageItem.getAsFile()
      if (file) {
        event.preventDefault()
        handleImageFile(file)
      }
    }

    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [handleImageFile])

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
    const file = event.dataTransfer.files?.[0]
    if (file) handleImageFile(file)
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

    if (!image && !context.trim()) {
      showToast('Add a screenshot or some context first.', 'error')
      return
    }

    const trimmedContext = context.trim()
    const vibeLabels = selectedVibeLabels(vibes)
    const imagePayload = image
      ? { mimeType: image.mimeType, base64: image.base64 }
      : null

    setError(null)
    setCopiedId(null)
    setIsGenerating(true)
    setReplies([])

    try {
      const generated = await fetchGeminiReplies({
        apiKey,
        model,
        context: trimmedContext,
        vibes: vibeLabels,
        image: imagePayload,
      })

      const nextReplies = generated.map((item) => ({ ...item, id: createId('reply') }))
      const batchId = createId('batch')
      const batch = {
        id: batchId,
        createdAt: new Date().toISOString(),
        model,
        vibes: vibeLabels,
        context: trimmedContext.slice(0, 400),
        hasImage: Boolean(imagePayload),
        replies: nextReplies,
      }

      setReplies(nextReplies)
      setCurrentBatchId(batchId)
      setHistory((previous) => [batch, ...previous].slice(0, HISTORY_LIMIT))
      setTimeout(() => {
        resultsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      }, 80)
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
    const imagePayload = image
      ? { mimeType: image.mimeType, base64: image.base64 }
      : null

    setError(null)
    setCopiedId(null)
    setSpicingId(reply.id)

    try {
      const improved = await fetchRefinedReply({
        apiKey,
        model,
        context: context.trim(),
        vibes: vibeLabels,
        image: imagePayload,
        reply,
      })

      const nextReply = { ...reply, ...improved, id: reply.id }
      setReplies((current) =>
        current.map((item) => (item.id === reply.id ? nextReply : item)),
      )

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

          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            aria-label="Open settings"
            className="grid h-10 w-10 place-items-center rounded-xl border border-white/[0.08] bg-white/[0.03] text-neutral-400 transition hover:border-white/15 hover:text-white active:scale-95"
          >
            <SettingsIcon className="h-[18px] w-[18px]" />
          </button>
        </div>
      </header>

      <main className="relative z-10 mx-auto w-full max-w-3xl px-4 pb-2 sm:px-6">
        <section className="pt-8 sm:pt-12">
          <div className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.08] bg-white/[0.03] px-3 py-1.5 text-[11px] font-medium text-neutral-300">
            <Sparkles className="h-3 w-3 text-rose-400" />
            Hinge opener &amp; reply studio
          </div>

          <h1 className="mt-4 max-w-xl text-[32px] font-semibold leading-[1.06] tracking-[-0.035em] text-white sm:text-5xl">
            Turn a screenshot into <span className="text-gradient">a great reply.</span>
          </h1>

          <p className="mt-3 max-w-md text-[15px] leading-relaxed text-neutral-400">
            Drop a Hinge profile, prompt, or chat. Get four angles that sound human — not
            like a copy-paste line.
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
              <span className="text-[11px] text-muted">Screenshot + context</span>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              aria-label="Upload a Hinge screenshot"
              onChange={(event) => {
                const file = event.target.files?.[0]
                if (file) handleImageFile(file)
                event.target.value = ''
              }}
            />

            <div
              onDragEnter={handleDragEnter}
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
            >
              {image ? (
                <div
                  className={`relative flex items-center gap-3 rounded-2xl border p-3 transition ${
                    isDragging
                      ? 'border-rose-400/60 bg-rose-500/[0.06]'
                      : 'border-white/10 bg-black/30'
                  }`}
                >
                  <img
                    src={image.dataUrl}
                    alt="Uploaded Hinge screenshot preview"
                    className="h-20 w-20 shrink-0 rounded-xl object-cover ring-1 ring-white/10"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-[10px] font-medium uppercase tracking-wider text-muted">
                      Screenshot attached
                    </p>
                    <p className="mt-1 truncate text-sm font-medium text-white">{image.name}</p>
                    <p className="mt-0.5 text-[11px] text-muted">{formatBytes(image.size)}</p>
                    <div className="mt-2 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="inline-flex h-8 items-center rounded-lg border border-white/10 bg-white/[0.04] px-2.5 text-[11px] font-medium text-neutral-300 transition hover:border-white/20 hover:text-white"
                      >
                        Replace
                      </button>
                      <button
                        type="button"
                        onClick={() => setImage(null)}
                        className="inline-flex h-8 items-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 text-[11px] font-medium text-neutral-300 transition hover:border-rose-400/30 hover:text-rose-300"
                      >
                        <X className="h-3 w-3" />
                        Remove
                      </button>
                    </div>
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
                  <span className="mt-3 text-sm font-medium text-white">Add a Hinge screenshot</span>
                  <span className="mt-1 inline-flex items-center gap-1 text-xs text-muted">
                    Tap to upload, drag &amp; drop, or paste
                    <ClipboardPaste className="h-3.5 w-3.5" />
                    <kbd className="rounded border border-white/10 bg-white/[0.05] px-1 py-0.5 font-sans text-[10px] text-neutral-400">
                      Ctrl/⌘ + V
                    </kbd>
                  </span>
                </button>
              )}
            </div>

            <div className="mt-4">
              <div className="flex items-center justify-between gap-3">
                <label htmlFor="context" className="text-xs font-medium text-neutral-300">
                  More context <span className="font-normal text-muted">(optional)</span>
                </label>
                <span className="text-[10px] tabular-nums text-muted">{context.length}/2000</span>
              </div>
              <textarea
                id="context"
                value={context}
                onChange={(event) => setContext(event.target.value.slice(0, 2000))}
                rows={3}
                placeholder="Paste their prompt, bio, or last message… add anything you know."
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
              <span className="text-[11px] text-muted">{vibeSummary}</span>
            </div>

            <div className="mt-3 flex flex-wrap gap-2">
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
                Crafting replies…
              </>
            ) : (
              <>
                <Wand2 className="h-[18px] w-[18px]" />
                Generate Replies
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
                  <h2 className="text-lg font-semibold tracking-tight text-white">Ready to send</h2>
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
                    : 'Fresh angles. Pick your favorite and make it yours.'}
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



