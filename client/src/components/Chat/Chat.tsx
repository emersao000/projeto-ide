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
      <div className={clsx('overflow-hidden cursor-pointer transition-all bg-[#fbfaf7] border border-[#e6e2d6] rounded-xl shadow-sm', isOpen && 'ring-2 ring-[#2d2a26]/10 border-[#2d2a26]/20')}>
        <button
          onClick={() => canPreview && setIsOpen(v => !v)}
          className={clsx('w-full flex items-center gap-3 px-4 py-3', canPreview && 'hover:bg-[#f5f5f0]')}
        >
          <div className="w-4 h-4 relative shrink-0">
            {card.isStreaming ? (
              <div className="absolute inset-0 rounded-full border-2 border-[#d6d2c9] border-t-[#2d2a26] animate-spin" />
            ) : (
              <CheckCircle2 className={clsx('w-4 h-4', config.icon)} />
            )}
          </div>
          <div className="flex-1 min-w-0 text-left">
            <p className={clsx('text-[13px] font-semibold truncate', card.isStreaming ? 'text-[#2d2a26]' : 'text-[#5c574f]')}>
              {card.isStreaming ? config.action : config.done}
            </p>
            <p className="text-[10px] font-mono text-[#8c8579] truncate mt-0.5 opacity-70">{card.path}</p>
          </div>
          {canPreview && (
            <ChevronDown className={clsx('w-4 h-4 text-[#a6a095] transition-transform shrink-0', isOpen && 'rotate-180')} />
          )}
        </button>

        {isOpen && canPreview && (
          <div className="border-t border-[#e6e2d6] bg-[#f5f5f0]">
            <div className="flex items-center gap-2 px-4 py-2 border-b border-[#e6e2d6] bg-[#efeee8]">
              <div className="flex gap-1.5">
                {['#e5e2d6', '#d6d2c9', '#c9c4b7'].map(c => (
                  <div key={c} className="w-2.5 h-2.5 rounded-full border border-[#2d2a26]/5" style={{ background: c }} />
                ))}
              </div>
              <span className="text-[10px] font-bold uppercase tracking-widest ml-auto text-[#8c8579]">{lang}</span>
            </div>
            <div className="overflow-y-auto py-2" style={{ maxHeight: card.isStreaming ? 180 : 260 }}>
              {card.content ? (
                highlightCode(card.content, card.changedLines)
              ) : (
                <div className="flex items-center gap-2 px-4 py-3">
                  <div className="flex gap-0.5">
                    {[0, 80, 160].map(d => (
                      <span key={d} className="w-1 h-1 rounded-full animate-bounce bg-[#8c8579]" style={{ animationDelay: `${d}ms` }} />
                    ))}
                  </div>
                  <span className="text-xs font-mono text-[#8c8579]">waiting for code…</span>
                </div>
              )}
              {card.isStreaming && (
                <div className="flex items-center gap-1 px-2 mt-0.5">
                  <span className="select-none w-7 text-right mr-3 shrink-0 text-xs text-[#a6a095]">&nbsp;</span>
                  <span className="text-xs font-mono animate-pulse text-[#2d2a26]">▋</span>
                </div>
              )}
              <div ref={codeEndRef} />
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

function PlanBlock({ plan }: { plan: PlanStep[] }) {
  return (
    <div className="overflow-hidden bg-[#fbfaf7] border border-[#e6e2d6] rounded-xl shadow-sm">
      <div className="flex items-center gap-2 px-4 py-2.5 border-b border-[#e6e2d6] bg-[#f5f5f0]">
        <div className="p-1 rounded bg-[#efeee8]">
          <ListTodo size={12} className="text-[#5c574f] shrink-0" />
        </div>
        <span className="text-[10px] font-bold uppercase tracking-wider text-[#8c8579]">Execution Plan</span>
      </div>
      <div className="px-4 py-3">
        <div className="space-y-2.5">
          {plan.slice(0, 10).map(step => (
            <div key={step.id} className="flex items-start gap-3">
              <div className="shrink-0 mt-0.5">
                {step.status === 'done' && <CheckCircle2 size={16} className="text-green-500" />}
                {step.status === 'running' && <Loader2 size={16} className="text-[#2d2a26] animate-spin" />}
                {step.status === 'error' && <AlertTriangle size={16} className="text-red-400" />}
                {step.status === 'pending' && <div className="w-4 h-4 rounded-full border-2 border-[#d6d2c9]" />}
              </div>
              <span className={clsx('text-sm leading-snug flex-1',
                step.status === 'done' && 'text-[#a6a095] line-through',
                step.status === 'running' && 'text-[#2d2a26] font-medium',
                step.status === 'pending' && 'text-[#5c574f]',
                step.status === 'error' && 'text-red-600',
              )}>
                {step.label}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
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
        <div className="max-w-[85%] bg-[#2d2a26] text-[#fbfaf7] rounded-2xl rounded-tr-sm px-4 py-3 text-sm leading-relaxed shadow-md border border-[#2d2a26]">
          {message.content}
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-3 max-w-[98%] msg-in">
      {message.content?.trim() && (
        <div className="bg-[#fbfaf7] border border-[#e6e2d6] rounded-2xl rounded-tl-sm px-4 py-3 text-sm text-[#4a453e] leading-relaxed shadow-sm">
          {message.content}
        </div>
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
    <div className="py-10 px-4">
      <div className="text-center mb-10">
        <div className="w-16 h-16 rounded-[24px] mx-auto mb-5 flex items-center justify-center bg-gradient-to-br from-[#3d3a35] to-[#24221f] shadow-xl ring-4 ring-[#efeee8]">
          <Sparkles size={28} className="text-[#fbfaf7]" />
        </div>
        <p className="font-bold text-xl text-[#2d2a26] tracking-tight">What are we building?</p>
        <p className="text-sm text-[#8c8579] mt-2 font-medium">Describe your idea and I'll build it for you</p>
      </div>
      <div className="space-y-3">
        {suggestions.map(s => (
          <button
            key={s.text}
            onClick={() => onSend(s.text)}
            className="w-full flex items-center gap-4 px-5 py-4 rounded-2xl border border-[#e6e2d6] bg-white text-left text-sm text-[#4a453e] hover:bg-[#fbfaf7] hover:border-[#2d2a26]/20 transition-all shadow-sm hover:shadow-md group"
          >
            <span className="text-xl shrink-0 group-hover:scale-110 transition-transform">{s.icon}</span>
            <span className="leading-snug font-medium">{s.text}</span>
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
    if (textareaRef.current) {
      textareaRef.current.style.height = '48px'
    }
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
    <div className="flex flex-col h-full bg-[#fbfaf7]">
      {/* Tabs */}
      <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as 'chat' | 'history')} className="flex flex-col h-full">
        <div className="flex items-center justify-between h-12 border-b border-[#e6e2d6] shrink-0 px-2">
          <TabsList className="gap-0 border-b-0 bg-transparent">
            <TabsTrigger value="chat" className="border-b-0 data-[state=active]:bg-[#fbfaf7] data-[state=active]:text-[#2d2a26]">
              <span>Chat</span>
            </TabsTrigger>
            <TabsTrigger value="history" className="border-b-0 data-[state=active]:bg-[#fbfaf7] data-[state=active]:text-[#2d2a26]">
              <History size={14} />
              <span>History</span>
            </TabsTrigger>
          </TabsList>
        </div>

        {/* Messages */}
        <TabsContent value="chat" className="flex-1 flex flex-col overflow-hidden">
          <div
            ref={scrollerRef}
            className="flex-1 overflow-y-auto px-4 py-4 space-y-4"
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
              <div key={msg.id}>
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
            <div ref={messagesEndRef} />
          </div>

          {/* Input */}
          <div className="px-4 pb-4 pt-3 border-t border-[#e6e2d6] shrink-0 bg-[#fbfaf7]">
            <div className="rounded-2xl border border-[#e6e2d6] bg-white focus-within:border-[#2d2a26]/30 focus-within:ring-4 focus-within:ring-[#2d2a26]/5 transition-all overflow-hidden shadow-sm">
              {attachments.length > 0 && (
                <div className="px-4 pt-3 flex flex-wrap gap-2 border-b border-[#e6e2d6] bg-[#f5f5f0]">
                  {attachments.map(a => (
                    <div key={a.id} className="group relative rounded-lg overflow-hidden shrink-0 border border-[#e6e2d6] shadow-sm">
                      {a.kind === 'image' && a.previewUrl ? (
                        <img src={a.previewUrl} alt={a.file.name} className="w-12 h-12 object-cover rounded-md" />
                      ) : (
                        <div className="w-12 h-12 flex items-center justify-center text-xs font-semibold text-[#5c574f] bg-[#efeee8] rounded-md">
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
                className="w-full bg-transparent resize-none focus:outline-none px-4 pt-4 pb-3 text-[14px] text-[#2d2a26] placeholder:text-[#a6a095] font-medium leading-relaxed"
                style={{ minHeight: 48, maxHeight: 200 }}
                onInput={e => {
                  const el = e.currentTarget
                  el.style.height = 'auto'
                  el.style.height = `${Math.min(el.scrollHeight, 200)}px`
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
                    className="w-8 h-8 flex items-center justify-center rounded-lg text-[#8c8579] hover:bg-[#f5f5f0] hover:text-[#2d2a26] transition-all"
                  >
                    <ImagePlus size={18} strokeWidth={1.5} />
                  </button>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-[10px] text-[#a6a095] font-bold uppercase tracking-widest hidden sm:block">Press Enter</span>
                  {isLoading ? (
                    <button
                      onClick={stop}
                      className="flex items-center justify-center w-9 h-9 rounded-xl text-white bg-red-500 hover:bg-red-600 transition-all shadow-md active:scale-95"
                    >
                      <StopCircle size={18} strokeWidth={1.5} />
                    </button>
                  ) : (
                    <button
                      onClick={handleSubmit}
                      disabled={!input.trim()}
                      className={clsx(
                        'flex items-center justify-center w-9 h-9 rounded-xl font-semibold transition-all shadow-md active:scale-95',
                        input.trim()
                          ? 'bg-[#2d2a26] text-[#fbfaf7] hover:bg-[#3d3a35]'
                          : 'bg-[#efeee8] text-[#a6a095] cursor-not-allowed shadow-none'
                      )}
                    >
                      <Send size={18} strokeWidth={1.5} />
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
