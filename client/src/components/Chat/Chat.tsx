import { useState, useRef, useEffect, useCallback, memo } from 'react'
import { useAI } from '../../hooks/useAI'
import { useAutoFix } from '../../hooks/useAutoFix'
import { useDepsInstaller } from '../../hooks/useDepsInstaller'
import { eventBus, IDE_EVENTS } from '../../core/eventBus'
import { useIdeStore } from '../../store/ideStore'
import { useExecutionStore, useExecutionState, useIsBuilding } from '../../store/executionStore'
import type { ChatMessage, FileChange, FileChatCard, PlanStep, LiveActivity, AppBlueprint } from '../../types/ai'
import { clsx } from 'clsx'
import {
  Send, StopCircle, ImagePlus, CheckCircle2, Loader2, ChevronDown,
  Pencil, Sparkles, Brain, Code2, ListTodo, FileCode, Search,
  Terminal, Package, Wrench, AlertTriangle, CheckCheck, History, Eye, EyeOff,
  ServerCrash, Map, Layers, Globe, LayoutDashboard, Database, Zap, Activity, Monitor,
} from 'lucide-react'
import { Tabs, TabsList, TabsTrigger, TabsContent, Badge, Card, CardContent } from '../ui'

type PendingAttachment = { id: string; file: File; kind: 'image' | 'text' | 'binary'; previewUrl?: string }
type PreparedAttachment = { name: string; type: string; size: number; kind: 'image' | 'text' | 'binary'; content?: string; dataUrl?: string }

function detectLanguage(path: string) {
  const ext = path.split('.').pop()?.toLowerCase() ?? ''
  return (['tsx', 'ts', 'jsx', 'js', 'css', 'html', 'json', 'md', 'yaml'] as const).includes(ext as any) ? ext : 'text'
}

function highlightCode(code: string, changedLines?: number[]): React.ReactNode[] {
  const keywordRegex = /^(import|export|from|const|let|var|function|return|if|else|for|while|class|interface|type|extends|implements|async|await|default|new|typeof|null|undefined|true|false|=>)$/
  const stringRegex = /^(['"`]).*\1$/s
  const changed = changedLines && changedLines.length > 0 ? new Set(changedLines) : null

  return code.split('\n').map((line, i) => {
    const commentIndex = line.indexOf('//')
    const comment = commentIndex >= 0 ? line.slice(commentIndex) : null
    const rest = comment ? line.slice(0, commentIndex) : line
    const tokens = rest.split(/((['"`])(?:[^\\]|\\.)*?\2|(?:import|export|from|const|let|var|function|return|if|else|for|while|class|interface|type|extends|implements|async|await|default|new|typeof|null|undefined|true|false|=>)\b|\b\d+\.?\d*\b)/)

    const parts: React.ReactNode[] = tokens.map((t, j) => {
      if (!t) return null
      if (keywordRegex.test(t)) return <span key={j} className="text-purple-700 font-bold">{t}</span>
      if (stringRegex.test(t)) return <span key={j} className="text-emerald-700">{t}</span>
      if (/^\d/.test(t)) return <span key={j} className="text-orange-700">{t}</span>
      return <span key={j} className="text-slate-700">{t}</span>
    })

    if (comment) parts.push(<span key="c" className="text-slate-500 italic">{comment}</span>)

    const isChanged = changed ? changed.has(i + 1) : false
    return (
      <div key={i} className={clsx('flex px-1 rounded', isChanged ? 'bg-red-50 ring-1 ring-red-100' : 'hover:bg-slate-50')}>
        <span className="select-none w-7 text-right mr-3 shrink-0 leading-5 text-xs text-slate-400">{i + 1}</span>
        <span className="flex-1 whitespace-pre leading-5 text-xs font-mono">{parts.length ? parts : <span>&nbsp;</span>}</span>
      </div>
    )
  })
}

function FileCard({ card, index }: { card: FileChatCard; index: number }) {
  const [isOpen, setIsOpen] = useState(false)
  const codeEndRef = useRef<HTMLDivElement>(null)
  const lang = detectLanguage(card.path)
  const fileName = card.path.split('/').pop() ?? card.path
  const canPreview = card.type !== 'delete'

  useEffect(() => {
    if (isOpen && card.isStreaming) codeEndRef.current?.scrollIntoView({ behavior: 'instant', block: 'nearest' })
  }, [card.content, card.isStreaming, isOpen])

  const config = {
    create: { action: `Creating ${fileName}`, done: `Created ${fileName}`, icon: 'text-green-600', dot: 'bg-green-400' },
    update: { action: `Updating ${fileName}`, done: `Updated ${fileName}`, icon: 'text-amber-600', dot: 'bg-amber-400' },
    delete: { action: `Deleting ${fileName}`, done: `Deleted ${fileName}`, icon: 'text-red-600', dot: 'bg-red-400' },
  }[card.type]

  return (
    <div className="file-card-in" style={{ animationDelay: `${index * 45}ms` }}>
      <Card variant="default" className={clsx('overflow-hidden cursor-pointer transition-colors', isOpen && 'ring-2 ring-slate-400')}>
        <button
          onClick={() => canPreview && setIsOpen(v => !v)}
          className={clsx('w-full flex items-center gap-3 px-4 py-3', canPreview && 'hover:bg-slate-50')}
        >
          <div className="w-4 h-4 relative shrink-0">
            {card.isStreaming ? (
              <div className="absolute inset-0 rounded-full border-2 border-slate-300 border-t-slate-900 animate-spin" />
            ) : (
              <CheckCircle2 className={clsx('w-4 h-4', config.icon)} />
            )}
          </div>
          <div className="flex-1 min-w-0 text-left">
            <p className={clsx('text-sm font-medium truncate', card.isStreaming ? 'text-slate-900' : 'text-slate-600')}>
              {card.isStreaming ? config.action : config.done}
            </p>
            <p className="text-xs font-mono text-slate-500 truncate mt-0.5">{card.path}</p>
          </div>
          {canPreview && (
            <ChevronDown className={clsx('w-4 h-4 text-slate-400 transition-transform shrink-0', isOpen && 'rotate-180')} />
          )}
        </button>

        {isOpen && canPreview && (
          <div className="border-t border-slate-200 bg-slate-50">
            <div className="flex items-center gap-2 px-4 py-2 border-b border-slate-200 bg-slate-100">
              <div className="flex gap-1">
                {['#ff5f57', '#febc2e', '#28c840'].map(c => (
                  <div key={c} className="w-2.5 h-2.5 rounded-full" style={{ background: c }} />
                ))}
              </div>
              <span className="text-xs font-mono ml-auto text-slate-600">{lang}</span>
            </div>
            <div className="overflow-y-auto py-2" style={{ maxHeight: card.isStreaming ? 180 : 260 }}>
              {card.content ? (
                highlightCode(card.content, card.changedLines)
              ) : (
                <div className="flex items-center gap-2 px-4 py-3">
                  <div className="flex gap-0.5">
                    {[0, 80, 160].map(d => (
                      <span key={d} className="w-1 h-1 rounded-full animate-bounce bg-purple-400" style={{ animationDelay: `${d}ms` }} />
                    ))}
                  </div>
                  <span className="text-xs font-mono text-slate-500">waiting for code…</span>
                </div>
              )}
              {card.isStreaming && (
                <div className="flex items-center gap-1 px-2 mt-0.5">
                  <span className="select-none w-7 text-right mr-3 shrink-0 text-xs text-slate-400">&nbsp;</span>
                  <span className="text-xs font-mono animate-pulse text-purple-700">▋</span>
                </div>
              )}
              <div ref={codeEndRef} />
            </div>
          </div>
        )}
      </Card>
    </div>
  )
}

function PlanBlock({ plan }: { plan: PlanStep[] }) {
  return (
    <Card variant="default" className="overflow-hidden">
      <div className="flex items-center gap-2 px-4 py-3 border-b border-slate-200 bg-slate-50">
        <ListTodo size={14} className="text-slate-500 shrink-0" />
        <span className="text-xs font-semibold uppercase tracking-wider text-slate-600">Execution Plan</span>
      </div>
      <CardContent className="px-4 py-3">
        <div className="space-y-2">
          {plan.slice(0, 8).map(step => (
            <div key={step.id} className="flex items-start gap-3">
              <div className="shrink-0 mt-0.5">
                {step.status === 'done' && <CheckCircle2 size={16} className="text-green-500" />}
                {step.status === 'running' && <Loader2 size={16} className="text-slate-900 animate-spin" />}
                {step.status === 'error' && <AlertTriangle size={16} className="text-red-400" />}
                {step.status === 'pending' && <div className="w-4 h-4 rounded-full border-2 border-slate-300" />}
              </div>
              <span className={clsx('text-sm leading-snug flex-1',
                step.status === 'done' && 'text-slate-500 line-through',
                step.status === 'running' && 'text-slate-900 font-medium',
                step.status === 'pending' && 'text-slate-600',
                step.status === 'error' && 'text-red-600',
              )}>
                {step.label}
              </span>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  )
}

function MessageBubble({ message, showThinking, onToggleThinking, onPickSuggestion }: {
  message: ChatMessage
  showThinking: boolean
  onToggleThinking: () => void
  onPickSuggestion?: (m: string) => void
}) {
  const msg = message as any

  if (message.role === 'user') {
    return (
      <div className="flex justify-end msg-in">
        <div className="max-w-[82%] bg-slate-900 text-white rounded-2xl rounded-tr-sm px-4 py-2.5 text-sm leading-relaxed shadow-sm">
          {message.content}
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-2 max-w-[96%] msg-in">
      {message.content?.trim() && (
        <Card variant="default" className="px-4 py-3">
          <CardContent className="text-sm text-slate-700 leading-relaxed">
            {message.content}
          </CardContent>
        </Card>
      )}
      {(message.fileCards?.length ?? 0) > 0 && (
        <div className="space-y-2">
          {message.fileCards!.map((card, i) => (
            <FileCard key={card.path} card={card} index={i} />
          ))}
        </div>
      )}
      {(message.plan?.length ?? 0) > 0 && <PlanBlock plan={message.plan!} />}
    </div>
  )
}

function WelcomeScreen({ onSend }: { onSend: (m: string) => void }) {
  const suggestions = [
    { icon: '🚀', text: 'Create a complete SaaS dashboard with sidebar, charts and dark mode' },
    { icon: '🛒', text: 'Create an e-commerce app with product listing, cart and checkout' },
    { icon: '📋', text: 'Create a task management system like Trello with kanban' },
    { icon: '🏠', text: 'Create a landing page with hero section and CTA' },
  ]

  return (
    <div className="py-8 px-4">
      <div className="text-center mb-6">
        <div className="w-12 h-12 rounded-2xl mx-auto mb-3 flex items-center justify-center bg-gradient-to-br from-slate-800 to-slate-900 shadow-md">
          <Sparkles size={20} className="text-white" />
        </div>
        <p className="font-semibold text-base text-slate-900 tracking-tight">What are we building?</p>
        <p className="text-sm text-slate-600 mt-1">Describe your idea and I'll build it for you</p>
      </div>
      <div className="space-y-2">
        {suggestions.map(s => (
          <button
            key={s.text}
            onClick={() => onSend(s.text)}
            className="w-full flex items-center gap-3 px-4 py-3 rounded-lg border border-slate-200 bg-white text-left text-sm text-slate-700 hover:bg-slate-50 hover:border-slate-300 transition-all"
          >
            <span className="text-base shrink-0">{s.icon}</span>
            <span className="leading-snug">{s.text}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

export function Chat() {
  const [input, setInput] = useState('')
  const [expandedThinking, setExpandedThinking] = useState<Record<string, boolean>>({})
  const [activeTab, setActiveTab] = useState<'chat' | 'history'>('chat')
  const messagesEndRef = useRef<HTMLDivElement>(null)
  const scrollerRef = useRef<HTMLDivElement>(null)
  const [stickToBottom, setStickToBottom] = useState(true)
  const [unseenCount, setUnseenCount] = useState(0)
  const isProgrammaticScroll = useRef(false)
  const uploadInputRef = useRef<HTMLInputElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const [attachments, setAttachments] = useState<PendingAttachment[]>([])

  const removeAttachment = useCallback((id: string) => {
    setAttachments(prev => {
      const attachment = prev.find(a => a.id === id)
      if (attachment?.previewUrl) URL.revokeObjectURL(attachment.previewUrl)
      return prev.filter(a => a.id !== id)
    })
  }, [])

  const handleFilesSelected = useCallback((list: FileList | null) => {
    if (!list) return
    const newAttachments: PendingAttachment[] = Array.from(list)
      .slice(0, 20)
      .map(f => {
        const type = f.type || ''
        const isImage = type.startsWith('image/')
        const isText = type.startsWith('text/') || /\.(tsx?|jsx?|css|html|json|md|txt|yml|yaml|env)$/i.test(f.name)
        return {
          id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
          file: f,
          kind: isImage ? 'image' : isText ? 'text' : 'binary',
          previewUrl: isImage ? URL.createObjectURL(f) : undefined,
        }
      })
    setAttachments(prev => [...prev, ...newAttachments].slice(0, 20))
    if (uploadInputRef.current) uploadInputRef.current.value = ''
  }, [])

  const prepareAttachments = useCallback(async (): Promise<PreparedAttachment[] | null> => {
    if (!attachments.length) return null
    try {
      const form = new FormData()
      attachments.slice(0, 20).forEach(a => form.append('files', a.file))
      const response = await fetch(`${import.meta.env.VITE_SERVER_URL || 'http://localhost:3001'}/api/uploads/prepare`, {
        method: 'POST',
        body: form,
      })
      if (!response.ok) throw new Error()
      return ((await response.json()) as { attachments: PreparedAttachment[] }).attachments || []
    } catch {
      return null
    }
  }, [attachments])

  const { messages, isLoading, sendMessage, stop } = useAI()
  const executionState = useExecutionState()
  const { permissions } = useExecutionStore()
  const { autopilotEnabled } = useIdeStore()

  useAutoFix(
    autopilotEnabled,
    useCallback((_msg: any) => {
      eventBus.emit(IDE_EVENTS.AUTOFIX_PROGRESS, {
        step: _msg.success ? 'done' : 'failed',
        changes: _msg.changes,
        error: _msg.error,
      })
    }, []),
    () => isLoading
  )
  useDepsInstaller()

  useEffect(() => {
    if (!isLoading) return
    let alive = true
    let rafId: number
    let lastTime = 0

    const loop = () => {
      if (!alive) return
      rafId = requestAnimationFrame(loop)
      if (!stickToBottom || !scrollerRef.current) return
      const now = Date.now()
      if (now - lastTime < 100) return
      lastTime = now
      const el = scrollerRef.current
      if (el.scrollHeight - el.scrollTop - el.clientHeight > 40) {
        isProgrammaticScroll.current = true
        el.scrollTop = el.scrollHeight
        requestAnimationFrame(() => {
          isProgrammaticScroll.current = false
        })
      }
    }

    rafId = requestAnimationFrame(loop)
    return () => {
      alive = false
      cancelAnimationFrame(rafId)
    }
  }, [isLoading, stickToBottom])

  const handleSubmit = useCallback(async () => {
    const text = input.trim()
    if (!text || !permissions.acceptInput) return

    let message = text
    const prepared = await prepareAttachments()
    if (prepared?.length) {
      message +=
        '\n\n[ATTACHMENTS]' +
        prepared
          .map(a =>
            a.kind === 'text' && a.content
              ? `\n\n[FILE: ${a.name}]\n${a.content}`
              : a.kind === 'image' && a.dataUrl
                ? `\n\n[IMAGE: ${a.name}] ${a.dataUrl.slice(0, 96)}...`
                : `\n\n[ATTACHMENT: ${a.name}] (${a.type}, ${Math.round(a.size / 1024)}kb)`
          )
          .join('')
    }

    setInput('')
    setStickToBottom(true)
    if (textareaRef.current) textareaRef.current.style.height = 'auto'
    await sendMessage(message)
    setAttachments(prev => {
      prev.forEach(a => a.previewUrl && URL.revokeObjectURL(a.previewUrl))
      return []
    })
  }, [input, sendMessage, prepareAttachments, permissions.acceptInput])

  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      handleSubmit()
    }
  }, [handleSubmit])

  return (
    <div className="flex flex-col h-full bg-white border-l border-slate-200">
      {/* Tabs */}
      <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as 'chat' | 'history')} className="flex flex-col h-full">
        <div className="flex items-center justify-between h-12 border-b border-slate-200 shrink-0 px-2">
          <TabsList className="gap-0 border-b-0">
            <TabsTrigger value="chat" className="border-b-0">
              <span>Chat</span>
            </TabsTrigger>
            <TabsTrigger value="history" className="border-b-0">
              <History size={14} />
              <span>History</span>
            </TabsTrigger>
          </TabsList>
        </div>

        {/* Messages */}
        <TabsContent value="chat" className="flex-1 flex flex-col overflow-hidden">
          <div
            ref={scrollerRef}
            className="flex-1 overflow-y-auto px-4 py-4"
            onScroll={e => {
              if (isProgrammaticScroll.current) return
              const el = e.currentTarget
              const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 80
              setStickToBottom(atBottom)
              if (atBottom && unseenCount) setUnseenCount(0)
            }}
          >
            {messages.length === 0 && <WelcomeScreen onSend={sendMessage} />}
            {messages.map((msg, idx) => (
              <div key={msg.id} className="mt-4">
                <MessageBubble
                  message={msg}
                  showThinking={expandedThinking[msg.id] ?? false}
                  onToggleThinking={() =>
                    setExpandedThinking(prev => ({ ...prev, [msg.id]: !prev[msg.id] }))
                  }
                  onPickSuggestion={m => sendMessage(m)}
                />
              </div>
            ))}
            {unseenCount > 0 && (
              <button
                onClick={() => {
                  setStickToBottom(true)
                  setUnseenCount(0)
                  messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
                }}
                className="sticky bottom-3 ml-auto mr-0 flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-slate-200 bg-white shadow-sm text-xs text-slate-600 hover:bg-slate-50 transition-colors"
              >
                ↓ {unseenCount} new{unseenCount === 1 ? '' : 's'}
              </button>
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Input */}
          <div className="px-4 pb-4 pt-3 border-t border-slate-200 shrink-0">
            <div className="rounded-lg border border-slate-200 bg-white focus-within:border-slate-400 focus-within:ring-2 focus-within:ring-slate-200 transition-all overflow-hidden">
              {attachments.length > 0 && (
                <div className="px-4 pt-3 flex flex-wrap gap-2 border-b border-slate-200 bg-slate-50">
                  {attachments.map(a => (
                    <div key={a.id} className="group relative rounded-lg overflow-hidden shrink-0 border border-slate-200 shadow-sm">
                      {a.kind === 'image' && a.previewUrl ? (
                        <img src={a.previewUrl} alt={a.file.name} className="w-12 h-12 object-cover rounded-md" />
                      ) : (
                        <div className="w-12 h-12 flex items-center justify-center text-xs font-semibold text-slate-600 bg-slate-100 rounded-md">
                          {a.file.name.split('.').pop()?.toUpperCase() || 'FILE'}
                        </div>
                      )}
                      <button
                        onClick={() => removeAttachment(a.id)}
                        className="absolute -top-1 -right-1 w-5 h-5 rounded-full bg-red-500 text-white text-[10px] flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity shadow-sm font-bold"
                      >
                        ×
                      </button>
                    </div>
                  ))}
                  <span className="text-xs font-medium text-slate-500 flex items-center px-1">{attachments.length}/20</span>
                </div>
              )}
              <textarea
                ref={textareaRef}
                value={input}
                onChange={e => setInput(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="Describe what you want to create…"
                rows={1}
                disabled={!permissions.acceptInput}
                className="w-full bg-transparent resize-none focus:outline-none px-4 pt-4 pb-3 text-sm text-slate-900 placeholder:text-slate-400 font-medium"
                style={{ minHeight: 48, maxHeight: 160, lineHeight: 1.5 }}
                onInput={e => {
                  const el = e.currentTarget
                  el.style.height = 'auto'
                  el.style.height = `${Math.min(el.scrollHeight, 160)}px`
                }}
              />
              <div className="flex items-center justify-between px-4 pb-3">
                <div className="flex items-center gap-1">
                  <input
                    ref={uploadInputRef}
                    type="file"
                    multiple
                    className="hidden"
                    onChange={e => handleFilesSelected(e.target.files)}
                  />
                  <button
                    onClick={() => uploadInputRef.current?.click()}
                    className="w-8 h-8 flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-700 transition-all"
                  >
                    <ImagePlus size={16} strokeWidth={1.8} />
                  </button>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-slate-400 font-medium">Enter</span>
                  {isLoading ? (
                    <button
                      onClick={stop}
                      className="flex items-center justify-center w-8 h-8 rounded-lg text-white bg-red-500 hover:bg-red-600 transition-all shadow-sm"
                    >
                      <StopCircle size={16} strokeWidth={1.8} />
                    </button>
                  ) : (
                    <button
                      onClick={handleSubmit}
                      disabled={!input.trim()}
                      className={clsx(
                        'flex items-center justify-center w-8 h-8 rounded-lg font-semibold transition-all shadow-sm',
                        input.trim()
                          ? 'bg-slate-900 text-white hover:bg-slate-800 scale-100'
                          : 'bg-slate-200 text-slate-400 cursor-not-allowed'
                      )}
                    >
                      <Send size={16} strokeWidth={2} />
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </TabsContent>

        {/* History */}
        <TabsContent value="history" className="flex-1 flex items-center justify-center">
          <div className="flex flex-col items-center gap-3 text-slate-500">
            <History size={32} className="opacity-30" />
            <p className="text-sm font-medium">History coming soon</p>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  )
}
