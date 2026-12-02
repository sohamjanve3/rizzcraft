import { useEffect, useRef, useState } from 'react'
import {
  ArrowUpRight,
  Check,
  ChevronDown,
  Eye,
  EyeOff,
  KeyRound,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react'

const MODEL_OPTIONS = [
  {
    value: 'gemini-3.5-flash-lite',
    label: 'Gemini 3.5 Flash Lite',
    hint: 'Fast and reliable — recommended for quick openers and replies.',
  },
  {
    value: 'gemini-3.5-flash',
    label: 'Gemini 3.5 Flash',
    hint: 'Stronger when available, but can be busy during peak demand.',
  },
]

const DEFAULT_MODEL = 'gemini-3.5-flash-lite'

export default function SettingsModal({ open, onClose }) {
  const [apiKey, setApiKey] = useState('')
  const [model, setModel] = useState(DEFAULT_MODEL)
  const [showKey, setShowKey] = useState(false)
  const [status, setStatus] = useState('idle')
  const statusTimer = useRef(null)

  useEffect(() => {
    if (!open) return

    let storedKey = ''
    let storedModel = DEFAULT_MODEL

    try {
      storedKey = localStorage.getItem('gemini_api_key') ?? ''
      const savedModel = localStorage.getItem('gemini_model')
      if (MODEL_OPTIONS.some((option) => option.value === savedModel)) {
        storedModel = savedModel
      }
    } catch {
      // localStorage can be blocked in private browsing; the form still works.
    }

    setApiKey(storedKey)
    setModel(storedModel)
    setShowKey(false)
    setStatus('idle')
  }, [open])

  useEffect(() => {
    if (!open) return

    const onKeyDown = (event) => {
      if (event.key === 'Escape') onClose()
    }

    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    document.addEventListener('keydown', onKeyDown)

    return () => {
      document.body.style.overflow = previousOverflow
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open, onClose])

  useEffect(() => {
    return () => {
      if (statusTimer.current) clearTimeout(statusTimer.current)
    }
  }, [])

  if (!open) return null

  const selectedModel = MODEL_OPTIONS.find((option) => option.value === model) ?? MODEL_OPTIONS[0]

  const handleSave = (event) => {
    event.preventDefault()

    try {
      const trimmedKey = apiKey.trim()
      if (trimmedKey) {
        localStorage.setItem('gemini_api_key', trimmedKey)
      } else {
        localStorage.removeItem('gemini_api_key')
      }
      localStorage.setItem('gemini_model', model)
      setApiKey(trimmedKey)
      setStatus('saved')
      if (statusTimer.current) clearTimeout(statusTimer.current)
      statusTimer.current = setTimeout(() => setStatus('idle'), 2200)
    } catch {
      setStatus('error')
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-title"
    >
      <div
        className="absolute inset-0 animate-fade-in bg-black/70 backdrop-blur-sm"
        onClick={onClose}
        aria-hidden="true"
      />

      <div className="relative w-full max-w-md animate-sheet-up rounded-t-[28px] border border-white/[0.08] bg-[#121212] p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-[0_30px_80px_-20px_rgba(0,0,0,0.9)] sm:rounded-[28px] sm:p-6">
        <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-white/15 sm:hidden" />

        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-[#ff9a5b] via-[#ff5c7c] to-[#ff3d8b] text-[#1a060d] shadow-[0_0_24px_-6px_rgba(255,61,139,0.55)]">
              <Sparkles className="h-4 w-4" strokeWidth={2.5} />
            </span>
            <div>
              <h2 id="settings-title" className="text-[16px] font-semibold tracking-tight text-white">
                Settings
              </h2>
              <p className="text-[11px] text-muted">Connect Gemini to go live</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="grid h-9 w-9 place-items-center rounded-xl border border-white/[0.08] bg-white/[0.03] text-neutral-400 transition hover:border-white/15 hover:text-white active:scale-95"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSave} className="mt-5">
          <div className="flex items-center justify-between gap-3">
            <label htmlFor="gemini-key" className="text-xs font-medium text-neutral-300">
              Google AI Studio API key
            </label>
            {apiKey && (
              <button
                type="button"
                onClick={() => {
                  setApiKey('')
                  setShowKey(false)
                  setStatus('idle')
                }}
                className="text-[11px] text-muted transition hover:text-white"
              >
                Clear
              </button>
            )}
          </div>

          <div className="relative mt-2">
            <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
            <input
              id="gemini-key"
              type={showKey ? 'text' : 'password'}
              value={apiKey}
              onChange={(event) => {
                setApiKey(event.target.value)
                if (status !== 'idle') setStatus('idle')
              }}
              placeholder="Paste your Gemini API key"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              className="h-12 w-full rounded-xl border border-white/10 bg-black/40 pl-10 pr-12 text-sm text-white outline-none transition placeholder:text-muted focus:border-rose-400/50 focus:ring-2 focus:ring-rose-500/10"
            />
            <button
              type="button"
              onClick={() => setShowKey((current) => !current)}
              aria-label={showKey ? 'Hide API key' : 'Show API key'}
              className="absolute right-1.5 top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-lg text-muted transition hover:bg-white/[0.04] hover:text-white"
            >
              {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>

          <a
            href="https://aistudio.google.com/apikey"
            target="_blank"
            rel="noopener noreferrer"
            className="mt-2 inline-flex items-center gap-1 text-[11px] font-medium text-rose-300/90 transition hover:text-rose-200"
          >
            Get a free key from Google AI Studio
            <ArrowUpRight className="h-3 w-3" />
          </a>

          <div className="mt-5">
            <label htmlFor="gemini-model" className="text-xs font-medium text-neutral-300">
              Model
            </label>
            <div className="relative mt-2">
              <select
                id="gemini-model"
                value={model}
                onChange={(event) => {
                  setModel(event.target.value)
                  if (status !== 'idle') setStatus('idle')
                }}
                className="h-12 w-full appearance-none rounded-xl border border-white/10 bg-black/40 px-3.5 pr-10 text-sm text-white outline-none transition focus:border-rose-400/50 focus:ring-2 focus:ring-rose-500/10"
              >
                {MODEL_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value} className="bg-[#141414] text-white">
                    {option.label}
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
            </div>
            <p className="mt-2 text-[11px] text-muted">{selectedModel.hint}</p>
          </div>

          <div className="mt-5 flex gap-2.5 rounded-xl border border-white/[0.06] bg-white/[0.02] p-3">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400/80" />
            <p className="text-[11px] leading-relaxed text-muted">
              Your key is saved only in this browser's local storage and is never uploaded to a
              server. RizzCraft is fully static.
            </p>
          </div>

          {status === 'error' && (
            <p className="mt-3 text-[11px] text-rose-400">
              Could not save — storage is blocked in this browser.
            </p>
          )}

          <div className="mt-5 flex gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="h-12 w-[38%] shrink-0 rounded-xl border border-white/10 bg-white/[0.03] text-sm font-medium text-neutral-300 transition hover:border-white/20 hover:text-white active:scale-[0.99]"
            >
              Cancel
            </button>
            <button
              type="submit"
              className={`flex h-12 flex-1 items-center justify-center gap-2 rounded-xl text-sm font-semibold transition active:scale-[0.99] ${
                status === 'saved'
                  ? 'bg-emerald-400 text-emerald-950'
                  : 'bg-gradient-to-r from-[#ff9a5b] via-[#ff5c7c] to-[#ff3d8b] text-[#1a060d] shadow-[0_10px_36px_-14px_rgba(255,61,139,0.65)]'
              }`}
            >
              {status === 'saved' ? (
                <>
                  <Check className="h-4 w-4" strokeWidth={3} />
                  Saved
                </>
              ) : (
                'Save settings'
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
