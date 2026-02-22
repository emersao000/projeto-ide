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

// ─── Types ───────────────────────────────────────────────────
type PendingAttachment  = { id: string; file: File; kind: 'image'|'text'|'binary'; previewUrl?: string }
type PreparedAttachment = { name: string; type: string; size: number; kind: 'image'|'text'|'binary'; content?: string; dataUrl?: string }

// ─── Helpers ─────────────────────────────────────────────────
function detectLang(path: string) {
  const ext = path.split('.').pop()?.toLowerCase() ?? ''
  return ({ tsx:'tsx',ts:'typescript',jsx:'jsx',js:'javascript',css:'css',html:'html',json:'json',md:'markdown',yaml:'yaml' } as Record<string,string>)[ext] ?? 'text'
}

function highlight(code: string, changedLines?: number[]): React.ReactNode[] {
  const kwRe = /^(import|export|from|const|let|var|function|return|if|else|for|while|class|interface|type|extends|implements|async|await|default|new|typeof|null|undefined|true|false|=>)$/
  const strRe = /^(['"`]).*\1$/s
  const changed = changedLines && changedLines.length > 0 ? new Set(changedLines) : null
  return code.split('\n').map((line, i) => {
    const ci = line.indexOf('//')
    const comment = ci >= 0 ? line.slice(ci) : null
    const rest = comment ? line.slice(0, ci) : line
    const tokens = rest.split(/((['"`])(?:[^\\]|\\.)*?\2|(?:import|export|from|const|let|var|function|return|if|else|for|while|class|interface|type|extends|implements|async|await|default|new|typeof|null|undefined|true|false|=>)\b|\b\d+\.?\d*\b)/)
    const parts: React.ReactNode[] = tokens.map((t, j) => {
      if (!t) return null
      if (kwRe.test(t))  return <span key={j} style={{ color: '#6d28d9', fontWeight: 600 }}>{t}</span>
      if (strRe.test(t)) return <span key={j} style={{ color: '#047857' }}>{t}</span>
      if (/^\d/.test(t)) return <span key={j} style={{ color: '#c2410c' }}>{t}</span>
      return <span key={j} style={{ color: '#374151' }}>{t}</span>
    })
    if (comment) parts.push(<span key="c" style={{ color: '#9ca3af', fontStyle: 'italic' }}>{comment}</span>)
    const isChanged = changed ? changed.has(i + 1) : false
    return (
      <div key={i} className={clsx('flex px-1 rounded', isChanged ? 'bg-red-50 ring-1 ring-red-100' : 'hover:bg-accent-bg/40')}>
        <span className="select-none w-7 text-right mr-3 shrink-0 leading-5 text-[11px] text-ink-4">{i + 1}</span>
        <span className="flex-1 whitespace-pre leading-5 text-[12px] font-mono">{parts.length ? parts : <span>&nbsp;</span>}</span>
      </div>
    )
  })
}

// ─── FileChatCard ─────────────────────────────────────────────
function FileChatCardInner({ card, index }: { card: FileChatCard; index: number }) {
  const [open, setOpen] = useState(false)
  const codeEndRef = useRef<HTMLDivElement>(null)
  const lang = detectLang(card.path)
  const fileName = card.path.split('/').pop() ?? card.path
  const canPreview = card.type !== 'delete'

  useEffect(() => {
    if (open && card.isStreaming) codeEndRef.current?.scrollIntoView({ behavior: 'instant', block: 'nearest' })
  }, [card.content, card.isStreaming, open])

  const cfg = {
    create: { action: `Criando ${fileName}`,     done: `Criado ${fileName}`,     spin: 'border-t-emerald-500', icon: 'text-emerald-600', dot: 'bg-emerald-400' },
    update: { action: `Atualizando ${fileName}`, done: `Atualizado ${fileName}`, spin: 'border-t-amber-500',   icon: 'text-emerald-600', dot: 'bg-amber-400'   },
    delete: { action: `Removendo ${fileName}`,   done: `Removido ${fileName}`,   spin: 'border-t-red-400',     icon: 'text-emerald-600', dot: 'bg-red-400'     },
  }[card.type]

  return (
    <div className="file-card-in" style={{ animationDelay: `${index * 45}ms` }}>
      <div className={clsx('rounded-xl border bg-surface shadow-xs overflow-hidden transition-colors', open ? 'border-accent-border' : 'border-line')}>
        {/* Header */}
        <div onClick={() => canPreview && setOpen(v => !v)}
          className={clsx('flex items-center gap-3 px-3 py-2.5', canPreview && 'cursor-pointer hover:bg-panel transition-colors')}>
          <div className="w-4 h-4 relative shrink-0">
            {card.isStreaming
              ? <div className={clsx('absolute inset-0 rounded-full border-2 border-line animate-spin', cfg.spin)} />
              : <CheckCircle2 className={clsx('w-4 h-4', cfg.icon)} />}
          </div>
          <div className="flex-1 min-w-0">
            <p className={clsx('text-[12px] font-medium truncate', card.isStreaming ? 'text-ink' : 'text-ink-2')}>
              {card.isStreaming ? cfg.action : cfg.done}
            </p>
            <p className="text-[10px] font-mono text-ink-3 truncate mt-0.5">{card.path}</p>
          </div>
          {canPreview && (
            <ChevronDown className={clsx('w-4 h-4 text-ink-4 transition-transform shrink-0', open && 'rotate-180')} />
          )}
        </div>
        {/* Code viewer */}
        {open && canPreview && (
          <div className="border-t border-accent-border">
            <div className="flex items-center gap-2 px-3 py-1.5 border-b" style={{ background: '#eeecfc', borderColor: '#e2e0f0' }}>
              <div className="flex gap-1.5">
                {['#ff5f57','#febc2e','#28c840'].map(c => <div key={c} className="w-2.5 h-2.5 rounded-full" style={{ background: c }} />)}
              </div>
              <span className="text-[10px] font-mono ml-auto text-ink-3">{lang}</span>
            </div>
            <div className="overflow-y-auto py-2" style={{ maxHeight: card.isStreaming ? 180 : 260, background: '#f5f4ff' }}>
              {card.content ? highlight(card.content, card.changedLines) : (
                <div className="flex items-center gap-2 px-4 py-3">
                  <div className="flex gap-0.5">
                    {[0,80,160].map(d => <span key={d} className="w-1 h-1 rounded-full animate-bounce" style={{ background: '#a78bfa', animationDelay: `${d}ms` }} />)}
                  </div>
                  <span className="text-[11px] font-mono text-ink-3">aguardando código…</span>
                </div>
              )}
              {card.isStreaming && (
                <div className="flex items-center gap-1 px-2 mt-0.5">
                  <span className="select-none w-7 text-right mr-3 shrink-0 text-[11px] text-ink-4">&nbsp;</span>
                  <span className="text-[12px] font-mono animate-pulse" style={{ color: '#7c3aed' }}>▋</span>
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
const FileChatCardMemo = memo(FileChatCardInner)

// ─── PlanBlock ────────────────────────────────────────────────
function PlanBlockInner({ plan }: { plan: PlanStep[] }) {
  return (
    <div className="rounded-xl border border-line bg-surface shadow-xs overflow-hidden">
      <div className="flex items-center gap-2 px-3.5 py-2.5 border-b border-line bg-panel">
        <ListTodo size={13} className="text-ink-3 shrink-0" />
        <span className="text-[11px] font-semibold uppercase tracking-wider text-ink-3">Plano de execução</span>
      </div>
      <div className="px-3.5 py-2">
        {plan.slice(0, 8).map(step => (
          <div key={step.id} className="flex items-start gap-3 py-2">
            <div className="shrink-0 mt-0.5">
              {step.status === 'done'    && <CheckCircle2 size={16} className="text-emerald-500" />}
              {step.status === 'running' && <Loader2 size={16} className="text-accent spin" />}
              {step.status === 'error'   && <AlertTriangle size={16} className="text-red-400" />}
              {step.status === 'pending' && <div className="w-4 h-4 rounded-full border-2 border-line" />}
            </div>
            <span className={clsx('text-[13px] leading-snug flex-1',
              step.status === 'done'    && 'text-ink-3 line-through',
              step.status === 'running' && 'text-ink font-medium',
              step.status === 'pending' && 'text-ink-2',
              step.status === 'error'   && 'text-red-500',
            )}>
              {step.label}
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}
const PlanBlock = memo(PlanBlockInner)

// ─── LiveActivityPill ─────────────────────────────────────────
const ACT_ICONS: Record<LiveActivity['type'], React.ReactNode> = {
  thinking:     <Brain size={13} />, opening_file: <FileCode size={13} />, editing_file: <Pencil size={13} />,
  running_cmd:  <Terminal size={13} />, autofix: <Wrench size={13} />, searching: <Search size={13} />, installing: <Package size={13} />,
}
const ACT_COLORS: Record<LiveActivity['type'], string> = {
  thinking: 'text-violet-500', opening_file: 'text-blue-500', editing_file: 'text-amber-500',
  running_cmd: 'text-ink-2', autofix: 'text-orange-500', searching: 'text-teal-500', installing: 'text-emerald-500',
}

function LiveActivityPill({ activity, isLatest }: { activity: LiveActivity; isLatest: boolean }) {
  return (
    <div className={clsx(
      'inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-[12px] transition-colors',
      isLatest ? 'border-line bg-surface text-ink shadow-xs' : 'border-line bg-panel text-ink-2',
    )}>
      <span className={clsx('shrink-0', isLatest ? ACT_COLORS[activity.type] : 'text-ink-3')}>{ACT_ICONS[activity.type]}</span>
      <span className="truncate max-w-[260px]">{activity.label}</span>
      {isLatest && <span className="ml-1 shrink-0 text-ink-4">•</span>}
    </div>
  )
}

// ─── ThinkingBlock ────────────────────────────────────────────
function ThinkingBlockInner({ thinking, isStreaming, show, onToggle }: {
  thinking: string; isStreaming: boolean; show: boolean; onToggle: () => void
}) {
  return (
    <div className="rounded-xl border border-line bg-surface shadow-xs overflow-hidden">
      <button onClick={onToggle}
        className="w-full flex items-start gap-2.5 px-3 py-2.5 hover:bg-panel transition-colors text-left">
        <div className="mt-0.5 shrink-0">
          {isStreaming
            ? <Loader2 size={14} className="text-ink-3 spin" />
            : <div className="w-4 h-4 rounded-full border-2 border-line" />}
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-[12px] text-ink-3 font-medium">Thinking</span>
            {isStreaming && <span className="text-[11px] text-ink-4">(executando)</span>}
          </div>
          {show && (
            <p className="mt-1 text-[12px] text-ink-2 italic leading-relaxed whitespace-pre-wrap">
              {thinking || (
                <span className="inline-flex items-center gap-1 text-ink-4">
                  {[0,120,240].map(d => <span key={d} className="w-1.5 h-1.5 rounded-full bg-ink-4 animate-bounce" style={{ animationDelay: `${d}ms` }} />)}
                </span>
              )}
            </p>
          )}
        </div>
        <ChevronDown className={clsx('w-4 h-4 text-ink-4 shrink-0 mt-0.5 transition-transform', !show && '-rotate-90')} />
      </button>
    </div>
  )
}
const ThinkingBlock = memo(ThinkingBlockInner)

// ─── BlueprintCard ────────────────────────────────────────────
function BlueprintCard({ blueprint }: { blueprint: AppBlueprint }) {
  const [expanded, setExpanded] = useState(false)
  return (
    <div className="rounded-xl border border-accent-border bg-gradient-to-br from-accent-bg to-surface overflow-hidden shadow-xs file-card-in">
      <button onClick={() => setExpanded(v => !v)} className="w-full flex items-center gap-3 px-4 py-3 hover:bg-accent-bg/50 transition-colors">
        <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-accent to-violet-600 flex items-center justify-center shrink-0 shadow-xs">
          <LayoutDashboard size={15} className="text-white" />
        </div>
        <div className="flex-1 text-left">
          <p className="text-[13px] font-semibold text-indigo-900">{blueprint.appType}</p>
          <p className="text-[11px] text-indigo-500 mt-0.5">{blueprint.description}</p>
        </div>
        <ChevronDown className={clsx('w-4 h-4 text-indigo-300 transition-transform', expanded && 'rotate-180')} />
      </button>
      <div className="px-4 pb-3 flex flex-wrap gap-1.5">
        {[
          { label: blueprint.layout, color: 'bg-indigo-100 text-indigo-700', icon: <Layers size={11} /> },
          { label: `${blueprint.pages.length} páginas`, color: 'bg-violet-100 text-violet-700', icon: <Globe size={11} /> },
          { label: `dados ${blueprint.dataLayer}`, color: 'bg-emerald-100 text-emerald-700', icon: <Database size={11} /> },
        ].map((b, i) => (
          <span key={i} className={clsx('inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded-full', b.color)}>
            {b.icon}{b.label}
          </span>
        ))}
        {blueprint.colorPalette && <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-hover text-ink-2">🎨 {blueprint.colorPalette}</span>}
        {blueprint.theme?.includes('dark') && <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-zinc-800 text-zinc-200">🌙 dark</span>}
      </div>
      {expanded && (
        <div className="border-t border-accent-border px-4 py-3 space-y-3">
          {[
            { title: 'Páginas', items: blueprint.pages, color: 'text-indigo-400', chip: 'bg-indigo-50 border-indigo-100 text-indigo-700' },
            { title: 'Componentes', items: blueprint.components, color: 'text-ink-3', chip: 'bg-panel border-line text-ink-2' },
          ].map(g => (
            <div key={g.title}>
              <p className="text-[10px] font-bold uppercase tracking-wider mb-1.5" style={{ color: 'inherit' }}><span className={g.color}>{g.title}</span></p>
              <div className="flex flex-wrap gap-1.5">
                {g.items.map((c, i) => <span key={i} className={clsx('text-[11px] font-mono px-2 py-0.5 rounded-lg border', g.chip)}>{c}</span>)}
              </div>
            </div>
          ))}
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-violet-400 mb-1.5">Features</p>
            <div className="space-y-1">
              {blueprint.features.map((f, i) => (
                <div key={i} className="flex items-start gap-1.5 text-[11px] text-ink-2">
                  <span className="text-violet-400 shrink-0 mt-0.5">•</span>{f}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

// ─── AutoFixBlock ─────────────────────────────────────────────
function AutoFixBlockInner({ message }: { message: ChatMessage }) {
  const msg = message as any
  const changes = message.fileChanges ?? []
  const success = changes.length > 0
  const isRunning = msg.autofixRunning === true
  return (
    <div className={clsx('rounded-xl border overflow-hidden shadow-xs transition-all',
      isRunning ? 'border-orange-200 bg-gradient-to-r from-orange-50 to-amber-50'
      : success ? 'border-emerald-200 bg-gradient-to-r from-emerald-50 to-surface'
      : 'border-red-100 bg-red-50')}>
      <div className="flex items-center gap-3 px-3 py-3">
        <div className={clsx('w-8 h-8 rounded-xl flex items-center justify-center shrink-0 shadow-xs',
          isRunning ? 'bg-orange-100' : success ? 'bg-emerald-100' : 'bg-red-100')}>
          {isRunning ? <Loader2 className="w-4 h-4 text-orange-500 spin" />
            : success ? <CheckCircle2 className="w-4 h-4 text-emerald-500" />
            : <Wrench className="w-4 h-4 text-red-400" />}
        </div>
        <div className="flex-1 min-w-0">
          <p className={clsx('text-[13px] font-semibold leading-tight',
            isRunning ? 'text-orange-800' : success ? 'text-emerald-800' : 'text-red-700')}>
            {isRunning ? '🔧 Corrigindo automaticamente…'
              : success ? `✅ Corrigi ${changes.length} arquivo${changes.length > 1 ? 's' : ''}`
              : '❌ Não consegui corrigir automaticamente'}
          </p>
          {message.autofixError && !isRunning && !success && (
            <p className="text-[10px] text-ink-3 font-mono truncate mt-0.5">{message.autofixError.slice(0, 70)}</p>
          )}
        </div>
        {isRunning && (
          <div className="flex gap-1 shrink-0">
            {[0,150,300].map(d => <span key={d} className="w-1.5 h-1.5 rounded-full bg-orange-400 animate-bounce" style={{ animationDelay: `${d}ms` }} />)}
          </div>
        )}
      </div>
      {success && !isRunning && changes.map((c: any, i: number) => (
        <div key={i} className="flex items-center gap-2 px-3 py-1.5 border-t border-emerald-100 text-[12px]">
          <Pencil size={11} className="text-emerald-400 shrink-0" />
          <span className="font-mono text-ink-2 truncate">{c.path}</span>
        </div>
      ))}
    </div>
  )
}
const AutoFixBlock = memo(AutoFixBlockInner)

// ─── CommandCard ──────────────────────────────────────────────
function CommandCard({ label, state, output, exitCode }: { label?: string; state?: 'running'|'done'|'error'; output?: string; exitCode?: number }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="rounded-xl border border-line bg-surface shadow-xs overflow-hidden">
      <div className="flex items-center justify-between px-3 py-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <Terminal size={14} className="text-ink-2 shrink-0" />
          <span className="text-[12px] font-mono text-ink truncate">{label ?? '$ …'}</span>
          {state === 'running' && <Loader2 size={12} className="spin text-ink-3" />}
          {state === 'done'    && <CheckCircle2 size={12} className="text-emerald-500" />}
          {state === 'error'   && <AlertTriangle size={12} className="text-red-400" />}
          {state === 'done' && typeof exitCode === 'number' && <span className="text-[11px] text-ink-3">({exitCode})</span>}
        </div>
        <button onClick={() => setOpen(v => !v)} className="flex items-center gap-1 text-[11px] text-ink-3 hover:text-ink-2 transition-colors">
          {open ? <EyeOff size={12} /> : <Eye size={12} />}
          {open ? 'ocultar' : 'ver'}
        </button>
      </div>
      {open && (
        <div className="border-t border-line bg-panel">
          <pre className="px-3 py-2 text-[11px] font-mono text-ink leading-4 whitespace-pre-wrap break-words max-h-56 overflow-auto">{(output ?? '').slice(-8000) || '…'}</pre>
        </div>
      )}
    </div>
  )
}

// ─── PhaseCard ────────────────────────────────────────────────
function PhaseCard({ name, state }: { name?: string; state?: 'running'|'done'|'error' }) {
  return (
    <div className="flex items-center gap-2.5 px-3 py-2 rounded-xl border border-line bg-surface shadow-xs">
      <Sparkles size={14} className="text-ink-2 shrink-0" />
      <span className="text-[13px] text-ink">{name ?? 'Executando…'}</span>
      {state === 'running' && <Loader2 size={12} className="spin text-ink-3 ml-auto" />}
      {state === 'done'    && <CheckCircle2 size={12} className="text-emerald-500 ml-auto" />}
      {state === 'error'   && <AlertTriangle size={12} className="text-red-400 ml-auto" />}
    </div>
  )
}

// ─── SummaryCard ─────────────────────────────────────────────
function SummaryCard({ created, updated, deleted, narrative }: { created: string[]; updated: string[]; deleted: string[]; narrative?: string }) {
  const total = created.length + updated.length + deleted.length
  if (total === 0) return null
  const fn  = (p: string) => p.split('/').pop() ?? p
  const dir = (p: string) => { const parts = p.split('/'); return parts.length > 1 ? parts.slice(0,-1).join('/') : '' }

  const Chip = ({ path, prefix, cls }: { path: string; prefix: string; cls: string }) => (
    <div className={clsx('inline-flex items-center gap-1.5 text-[11px] font-mono px-2.5 py-1 rounded-lg border', cls)}>
      <span className="opacity-60 text-[10px] font-bold">{prefix}</span>
      <span className="font-medium">{fn(path)}</span>
      {dir(path) && <span className="opacity-40 text-[10px]">{dir(path)}</span>}
    </div>
  )

  const renderNarrative = (text: string) => {
    if (!text?.trim()) return null
    const PREVIEW_RE = /preview.*atualizado|confira.*resultado|resultado.*ao lado/i
    const lines = text.trim().split('\n').filter(l => l.trim())
    const pi = lines.findIndex(l => PREVIEW_RE.test(l))
    const body = pi >= 0 ? lines.filter((_, i) => i !== pi) : lines
    return (
      <div className="border-b border-emerald-100">
        <div className="px-4 pt-4 pb-3 bg-gradient-to-br from-emerald-50 to-surface">
          <div className="flex items-center gap-2 mb-3">
            <div className="w-1 h-4 rounded-full bg-emerald-400" />
            <span className="text-[11px] font-bold uppercase tracking-widest text-emerald-600">Resumo</span>
          </div>
          <div className="text-[13px] leading-relaxed space-y-1.5 pl-3">
            {body.map((line, i) => {
              const t = line.trim(); if (!t) return null
              const isBullet = /^[-•*]\s/.test(t)
              return (
                <div key={i} className={clsx('flex items-start gap-2', isBullet && 'ml-1')}>
                  {isBullet && <span className="mt-2 w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />}
                  <p className="text-emerald-800 leading-relaxed">{t.replace(/^[-•*]\s/, '')}</p>
                </div>
              )
            })}
          </div>
        </div>
        {pi >= 0 && (
          <div className="flex items-center gap-2.5 px-4 py-2.5 bg-emerald-600">
            <Monitor size={13} className="text-white shrink-0" />
            <span className="text-[12px] font-medium text-white">Preview atualizado — confira o resultado ✦</span>
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="bg-surface rounded-2xl border border-emerald-100 shadow-xs overflow-hidden">
      <div className="flex items-center gap-2.5 px-4 py-3 bg-gradient-to-r from-emerald-50 to-surface border-b border-emerald-100">
        <div className="w-7 h-7 rounded-full bg-emerald-100 flex items-center justify-center shrink-0">
          <CheckCheck size={14} className="text-emerald-600" />
        </div>
        <div>
          <p className="text-[13px] font-semibold text-emerald-800">Pronto! {total} arquivo{total !== 1 ? 's' : ''} modificado{total !== 1 ? 's' : ''}</p>
          <p className="text-[11px] text-emerald-500 mt-0.5">
            {[created.length > 0 && `${created.length} criado${created.length>1?'s':''}`, updated.length > 0 && `${updated.length} editado${updated.length>1?'s':''}`, deleted.length > 0 && `${deleted.length} removido${deleted.length>1?'s':''}`].filter(Boolean).join(' · ')}
          </p>
        </div>
      </div>
      {narrative && renderNarrative(narrative)}
      <div className="px-4 py-3 space-y-3">
        {created.length > 0 && (
          <div>
            <div className="flex items-center gap-1.5 mb-2">
              <div className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
              <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-600">CRIADOS ({created.length})</span>
            </div>
            <div className="flex flex-wrap gap-1.5 pl-3">
              {created.map((p, i) => <Chip key={i} path={p} prefix="+" cls="text-emerald-700 bg-emerald-50 border-emerald-100" />)}
            </div>
          </div>
        )}
        {updated.length > 0 && (
          <div>
            <div className="flex items-center gap-1.5 mb-2">
              <div className="w-1.5 h-1.5 rounded-full bg-amber-400" />
              <span className="text-[10px] font-bold uppercase tracking-wider text-amber-600">EDITADOS ({updated.length})</span>
            </div>
            <div className="flex flex-wrap gap-1.5 pl-3">
              {updated.map((p, i) => <Chip key={i} path={p} prefix="~" cls="text-amber-700 bg-amber-50 border-amber-100" />)}
            </div>
          </div>
        )}
        {deleted.length > 0 && (
          <div>
            <div className="flex items-center gap-1.5 mb-2">
              <div className="w-1.5 h-1.5 rounded-full bg-rose-400" />
              <span className="text-[10px] font-bold uppercase tracking-wider text-rose-600">REMOVIDOS ({deleted.length})</span>
            </div>
            <div className="flex flex-wrap gap-1.5 pl-3">
              {deleted.map((p, i) => <Chip key={i} path={p} prefix="−" cls="text-rose-700 bg-rose-50 border-rose-100" />)}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

// ─── DepInstallCard ───────────────────────────────────────────
function DepInstallCardInner({ pkg, state, error }: { pkg: string; state: string; error?: string }) {
  const done = state === 'done', failed = state === 'failed'
  return (
    <div className={clsx('rounded-xl border overflow-hidden shadow-xs file-card-in',
      done ? 'border-emerald-200' : failed ? 'border-red-200' : 'border-blue-200')}>
      <div className={clsx('flex items-center gap-2.5 px-3 py-2.5',
        done ? 'bg-emerald-50' : failed ? 'bg-red-50' : 'bg-blue-50')}>
        <div className="shrink-0 w-5 h-5 relative">
          {state === 'installing'
            ? <div className="absolute inset-0 rounded-full border-2 border-blue-200 border-t-blue-500 animate-spin" />
            : done ? <CheckCircle2 size={18} className="text-emerald-500" /> : <AlertTriangle size={18} className="text-red-400" />}
        </div>
        <Package size={14} className={clsx('shrink-0', done ? 'text-emerald-500' : failed ? 'text-red-400' : 'text-blue-500')} />
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-[12px] font-semibold font-mono text-ink">{pkg}</span>
            <span className={clsx('text-[10px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded-full shrink-0',
              done ? 'text-emerald-700 bg-emerald-100' : failed ? 'text-red-700 bg-red-100' : 'text-blue-700 bg-blue-100')}>
              {state === 'installing' ? 'Instalando…' : done ? 'Instalado ✓' : 'Falhou'}
            </span>
          </div>
          <p className="text-[10px] text-ink-3 mt-0.5">
            {state === 'installing' ? `npm install ${pkg}` : done ? 'Pacote instalado' : (error ?? '').slice(0, 60)}
          </p>
        </div>
      </div>
    </div>
  )
}
const DepInstallCard = memo(DepInstallCardInner)

// ─── ServerStatusCard ─────────────────────────────────────────
function ServerStatusCard({ status }: { status: string }) {
  const ready = status === 'ready'
  return (
    <div className={clsx('rounded-xl border overflow-hidden shadow-xs file-card-in',
      ready ? 'border-emerald-200 bg-emerald-50' : 'border-accent-border bg-accent-bg')}>
      <div className="flex items-center gap-2.5 px-3 py-2">
        <div className="shrink-0 w-5 h-5 relative">
          {ready
            ? <CheckCircle2 size={18} className="text-emerald-500" />
            : <div className="absolute inset-0 rounded-full border-2 border-accent-border border-t-accent animate-spin" />}
        </div>
        <ServerCrash size={14} className={clsx('shrink-0', ready ? 'text-emerald-500' : 'text-accent')} />
        <span className={clsx('text-[12px]', ready ? 'text-emerald-700' : 'text-indigo-700')}>
          {ready ? '✓ Servidor pronto — preview atualizado' : '↻ Reiniciando servidor…'}
        </span>
      </div>
    </div>
  )
}

// ─── SimpleMarkdown ───────────────────────────────────────────
function renderInline(text: string): React.ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`)/).map((p, j) => {
    if (p.startsWith('**') && p.endsWith('**')) return <strong key={j} className="font-semibold text-ink">{p.slice(2,-2)}</strong>
    if (p.startsWith('`')  && p.endsWith('`'))  return <code key={j} className="font-mono text-[12px] bg-active text-accent px-1.5 py-0.5 rounded">{p.slice(1,-1)}</code>
    return p
  })
}

function SimpleMarkdownInner({ content }: { content: string }) {
  const lines = content.replace(/^PLAN:\s*\n(?:\d+[.)]\s+.+\n?)*/m, '').split('\n')
  return (
    <div className="space-y-1">
      {lines.map((line, i) => {
        if (line.startsWith('### ')) return <h5 key={i} className="font-semibold text-ink mt-2 text-[13px]">{line.slice(4)}</h5>
        if (line.startsWith('## '))  return <h4 key={i} className="font-semibold text-ink mt-2 text-[13px]">{line.slice(3)}</h4>
        if (line.startsWith('# '))   return <h3 key={i} className="font-semibold text-ink text-[13px] mt-2">{line.slice(2)}</h3>
        if (line.startsWith('- ') || line.startsWith('* '))
          return <div key={i} className="flex gap-2 ml-2"><span className="text-accent shrink-0 mt-0.5">•</span><span>{renderInline(line.slice(2))}</span></div>
        if (line.match(/^\d+\. /)) {
          const d = line.indexOf('. ')
          return <div key={i} className="flex gap-2 ml-2"><span className="text-ink-3 shrink-0">{line.slice(0, d+1)}</span><span>{renderInline(line.slice(d+2))}</span></div>
        }
        if (line.startsWith('```') || /^PLAN:/.test(line.trim()) || /^\d+[.)]\s/.test(line.trim())) return <div key={i} />
        if (!line.trim()) return <div key={i} className="h-1" />
        return <p key={i}>{renderInline(line)}</p>
      })}
    </div>
  )
}
const SimpleMarkdown = memo(SimpleMarkdownInner)

// ─── MessageBubble ────────────────────────────────────────────
function MessageBubbleInner({ message, showThinking, onToggleThinking, onPickSuggestion }: {
  message: ChatMessage; showThinking: boolean; onToggleThinking: () => void; onPickSuggestion?: (m: string) => void
}) {
  const msg = message as any

  if (message.role === 'user') return (
    <div className="flex justify-end msg-in">
      <div className="max-w-[82%] bg-accent text-white rounded-2xl rounded-tr-sm px-3.5 py-2.5 text-[13px] leading-relaxed shadow-xs">
        {message.content}
      </div>
    </div>
  )

  if (msg.isDepInstall)   return <div className="msg-in"><DepInstallCard pkg={msg.depPkg} state={msg.depState} error={msg.depError} /></div>
  if (msg.isServerStatus) return <div className="msg-in"><ServerStatusCard status={msg.serverStatus} /></div>
  if (msg.isCommand)      return <div className="msg-in max-w-[96%]"><CommandCard label={msg.cmdLabel} state={msg.cmdState} output={msg.cmdOutput} exitCode={msg.cmdExitCode} /></div>
  if (msg.isPhase)        return <div className="msg-in max-w-[96%]"><PhaseCard name={msg.phaseName} state={msg.phaseState} /></div>

  if (msg.isScreenshot) return (
    <div className="msg-in max-w-[96%]">
      <div className="rounded-xl border border-line bg-surface shadow-xs overflow-hidden">
        <div className="flex items-center justify-between px-3 py-2 border-b border-line">
          <div className="flex items-center gap-2">
            <div className="w-4 h-4 rounded-full bg-gradient-to-br from-accent to-violet-500" />
            <span className="text-[11px] font-medium text-ink-2">Preview</span>
          </div>
          <span className="text-[11px] text-ink-3">screenshot</span>
        </div>
        {msg.screenshotBase64 && (
          <button onClick={() => { const w = window.open(); if (w) w.document.write(`<img src="data:image/png;base64,${msg.screenshotBase64}" style="max-width:100%;height:auto"/>`) }}
            className="block w-full bg-panel">
            <img src={`data:image/png;base64,${msg.screenshotBase64}`} className="w-full h-auto max-h-64 object-contain" alt="screenshot" />
          </button>
        )}
        {msg.screenshotSummary && <p className="px-3 py-2 text-[12px] text-ink-2">{msg.screenshotSummary}</p>}
      </div>
    </div>
  )

  if (msg.isBlueprint && msg.blueprint) return (
    <div className="msg-in max-w-[96%]"><BlueprintCard blueprint={msg.blueprint as AppBlueprint} /></div>
  )

  if (msg.isSummary) {
    const sum = (msg.summary || {}) as { created?: string[]; updated?: string[]; deleted?: string[] }
    return (
      <div className="msg-in max-w-[96%]">
        <SummaryCard created={sum.created||[]} updated={sum.updated||[]} deleted={sum.deleted||[]} narrative={msg.narrative} />
      </div>
    )
  }

  if (message.isAutoFix) return <div className="msg-in"><AutoFixBlock message={message} /></div>

  const hasPlan       = (message.plan?.length ?? 0) > 0
  const activities    = (message.liveActivities ?? []).filter(a => a.type !== 'opening_file' && a.type !== 'editing_file')
  const hasActivities = activities.length > 0
  const hasFileCards  = (message.fileCards?.length ?? 0) > 0

  return (
    <div className="space-y-2 max-w-[96%] msg-in">
      {typeof message.thinking === 'string' && message.thinking.trim().length > 0 && (
        <ThinkingBlock thinking={message.thinking} isStreaming={!!message.isStreaming && !hasFileCards} show={showThinking} onToggle={onToggleThinking} />
      )}
      {hasPlan && <PlanBlock plan={message.plan!} />}
      {hasActivities && (
        <div className="flex flex-wrap gap-1.5">
          {(message.isStreaming ? activities.slice(-3) : activities.slice(-6)).map((a, i, arr) => (
            <div key={a.ts + i} className="flex items-center gap-2">
              {!message.isStreaming && <CheckCircle2 size={14} className="text-emerald-500" />}
              <LiveActivityPill activity={a} isLatest={i === arr.length - 1} />
            </div>
          ))}
        </div>
      )}
      {hasFileCards && (
        <div className="space-y-2">
          {message.fileCards!.map((card, i) => <FileChatCardMemo key={card.path} card={card} index={i} />)}
        </div>
      )}
      {!message.isStreaming && hasFileCards && !message.content?.trim() && (
        <div className="flex items-center gap-2 px-3 py-2 bg-surface rounded-xl border border-line shadow-xs">
          <CheckCheck size={14} className="text-emerald-500" />
          <span className="text-[12px] text-ink-2">Concluído · {message.fileCards!.length} arquivo(s)</span>
        </div>
      )}
      {message.isStreaming && !hasPlan && !hasFileCards && !hasActivities && message.thinking == null && (
        <div className="flex items-center gap-2.5 px-3 py-2.5 bg-surface rounded-xl border border-line shadow-xs">
          <div className="flex gap-1">
            {[0,150,300].map(d => <span key={d} className="w-2 h-2 rounded-full bg-accent animate-bounce" style={{ animationDelay: `${d}ms` }} />)}
          </div>
          <span className="text-[12px] text-ink-3 font-medium">Pensando…</span>
        </div>
      )}
      {message.content?.trim() && (() => {
        const content = message.content.trim()
        const isAnnouncement = !hasFileCards && !hasPlan && content.length <= 220 && !content.includes('\n\n')
        if (isAnnouncement) return (
          <div className={clsx('text-[13px] text-ink-2 leading-relaxed italic px-1',
            message.isStreaming && 'after:content-["▋"] after:text-accent after:animate-pulse after:ml-0.5 after:not-italic')}>
            <SimpleMarkdown content={content} />
          </div>
        )
        return (
          <div className={clsx('text-[13px] text-ink leading-relaxed bg-surface rounded-xl px-3.5 py-3 border border-line shadow-xs',
            message.isStreaming && !hasFileCards && 'after:content-["▋"] after:text-accent after:animate-pulse after:ml-0.5')}>
            <div className="flex items-center gap-1.5 mb-2 pb-2 border-b border-line">
              <div className="w-4 h-4 rounded-full bg-gradient-to-br from-accent to-violet-500 flex items-center justify-center">
                <Code2 size={10} className="text-white" />
              </div>
              <span className="text-[11px] font-medium text-ink-3">Assistente</span>
            </div>
            <SimpleMarkdown content={content} />
            {Array.isArray(message.suggestions) && message.suggestions.length > 0 && (
              <div className="mt-3 space-y-2">
                {message.suggestions.map(s => (
                  <div key={s.id} className="flex items-center justify-between gap-3 px-3 py-2 rounded-lg border border-line bg-panel">
                    <div className="min-w-0">
                      <p className="text-[12px] font-medium text-ink truncate">{s.label}</p>
                      <p className="text-[11px] text-ink-2 mt-0.5 line-clamp-2">{s.message}</p>
                    </div>
                    <button onClick={() => onPickSuggestion?.(s.message)}
                      className="px-2.5 py-1 rounded-md border border-line bg-surface text-[11px] text-ink-2 hover:bg-hover transition-colors shrink-0">
                      Aplicar
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )
      })()}
    </div>
  )
}
const MessageBubble = memo(MessageBubbleInner)

// ─── ExecutionStateBadge ──────────────────────────────────────
const STATE_LABELS: Record<string, { label: string; color: string }> = {
  IDLE:'',CLASSIFYING:{label:'Classificando…',color:'text-violet-500'},ANALYZING:{label:'Analisando…',color:'text-blue-500'},
  PLANNING:{label:'Planejando…',color:'text-amber-500'},EXECUTING:{label:'Executando…',color:'text-accent'},
  AUTOFIX:{label:'AutoFix…',color:'text-orange-500'},DONE:{label:'Concluído',color:'text-emerald-500'},ERROR:{label:'Erro',color:'text-red-500'},
} as any

function ExecutionStateBadge({ state, complexity }: { state: string; complexity?: number }) {
  const cfg = STATE_LABELS[state]
  if (!cfg?.label) return null
  const isActive = !['IDLE','DONE','ERROR'].includes(state)
  return (
    <div className="flex items-center gap-1.5 px-2 py-1 rounded-full bg-hover border border-line">
      {isActive ? <Activity size={11} className={clsx(cfg.color, 'animate-pulse')} /> : <Zap size={11} className={cfg.color} />}
      <span className={clsx('text-[11px] font-medium', cfg.color)}>{cfg.label}</span>
      {complexity && isActive && <span className="text-[10px] text-ink-3 font-mono">c{complexity}</span>}
    </div>
  )
}

// ─── WelcomeScreen ────────────────────────────────────────────
function WelcomeScreen({ onSend }: { onSend: (m: string) => void }) {
  const suggestions = [
    { icon: '🚀', text: 'Crie um SaaS dashboard completo com sidebar, gráficos e dark mode' },
    { icon: '🛒', text: 'Crie um app de e-commerce com listagem de produtos, carrinho e checkout' },
    { icon: '📋', text: 'Crie um sistema de gestão de tarefas estilo Trello com kanban' },
    { icon: '🏠', text: 'Crie uma landing page com hero section e CTA' },
  ]
  return (
    <div className="py-8 px-4">
      <div className="text-center mb-6">
        <div className="w-10 h-10 rounded-2xl mx-auto mb-3 flex items-center justify-center"
          style={{ background: 'linear-gradient(135deg, #6366f1, #8b5cf6)', boxShadow: '0 4px 12px rgba(99,102,241,0.3)' }}>
          <Sparkles size={18} className="text-white" />
        </div>
        <p className="font-semibold text-[14px] text-ink tracking-tight">O que vamos construir?</p>
        <p className="text-[12px] text-ink-3 mt-1">Descreva sua ideia e eu construo para você</p>
      </div>
      <div className="space-y-2">
        {suggestions.map(s => (
          <button key={s.text} onClick={() => onSend(s.text)}
            className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl border border-line bg-surface text-left text-[12px] text-ink-2 hover:bg-hover hover:border-line-2 hover:text-ink transition-all">
            <span className="text-base shrink-0">{s.icon}</span>
            <span className="leading-snug">{s.text}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

// ─── Chat (main) ──────────────────────────────────────────────
export function Chat() {
  const [input, setInput]             = useState('')
  const [expandedThinking, setExpandedThinking] = useState<Record<string, boolean>>({})
  const [activeTab, setActiveTab]     = useState<'chat'|'history'>('chat')
  const messagesEndRef                = useRef<HTMLDivElement>(null)
  const scrollerRef                   = useRef<HTMLDivElement>(null)
  const [stickToBottom, setStickToBottom] = useState(true)
  const [unseenCount, setUnseenCount] = useState(0)
  const isProgrammaticScroll          = useRef(false)
  const uploadInputRef                = useRef<HTMLInputElement>(null)
  const textareaRef                   = useRef<HTMLTextAreaElement>(null)
  const [attachments, setAttachments] = useState<PendingAttachment[]>([])

  const removeAttachment = useCallback((id: string) => {
    setAttachments(prev => { const a = prev.find(a => a.id === id); if (a?.previewUrl) URL.revokeObjectURL(a.previewUrl); return prev.filter(a => a.id !== id) })
  }, [])

  const handleFilesSelected = useCallback((list: FileList | null) => {
    if (!list) return
    const next: PendingAttachment[] = Array.from(list).slice(0, 20).map(f => {
      const type = f.type || ''
      const isImage = type.startsWith('image/')
      const isText  = type.startsWith('text/') || /\.(tsx?|jsx?|css|html|json|md|txt|yml|yaml|env)$/i.test(f.name)
      return { id: `${Date.now()}-${Math.random().toString(16).slice(2)}`, file: f, kind: isImage ? 'image' : isText ? 'text' : 'binary', previewUrl: isImage ? URL.createObjectURL(f) : undefined }
    })
    setAttachments(prev => [...prev, ...next].slice(0, 20))
    if (uploadInputRef.current) uploadInputRef.current.value = ''
  }, [])

  const prepareAttachments = useCallback(async (): Promise<PreparedAttachment[] | null> => {
    if (!attachments.length) return null
    try {
      const form = new FormData()
      attachments.slice(0, 20).forEach(a => form.append('files', a.file))
      const res = await fetch(`${import.meta.env.VITE_SERVER_URL || 'http://localhost:3001'}/api/uploads/prepare`, { method: 'POST', body: form })
      if (!res.ok) throw new Error()
      return ((await res.json()) as { attachments: PreparedAttachment[] }).attachments || []
    } catch { return null }
  }, [attachments])

  const { messages, isLoading, sendMessage, stop } = useAI()
  const executionState = useExecutionState()
  const { permissions } = useExecutionStore()
  const { autopilotEnabled } = useIdeStore()

  useAutoFix(autopilotEnabled, useCallback((_msg: any) => {
    eventBus.emit(IDE_EVENTS.AUTOFIX_PROGRESS, { step: _msg.success ? 'done' : 'failed', changes: _msg.changes, error: _msg.error })
  }, []), () => isLoading)
  useDepsInstaller()

  useEffect(() => {
    messages.forEach(msg => {
      if (msg.role === 'assistant' && msg.thinking)
        setExpandedThinking(prev => prev[msg.id] === undefined ? { ...prev, [msg.id]: true } : prev)
      if (msg.role === 'assistant' && msg.thinking && (msg.fileCards?.length ?? 0) > 0)
        setExpandedThinking(prev => ({ ...prev, [msg.id]: false }))
    })
  }, [messages])

  useEffect(() => {
    if (!isLoading) return
    let alive = true, rafId: number, lastT = 0
    const loop = () => {
      if (!alive) return
      rafId = requestAnimationFrame(loop)
      if (!stickToBottom || !scrollerRef.current) return
      const now = Date.now(); if (now - lastT < 100) return; lastT = now
      const el = scrollerRef.current
      if (el.scrollHeight - el.scrollTop - el.clientHeight > 40) {
        isProgrammaticScroll.current = true
        el.scrollTop = el.scrollHeight
        requestAnimationFrame(() => { isProgrammaticScroll.current = false })
      }
    }
    rafId = requestAnimationFrame(loop)
    return () => { alive = false; cancelAnimationFrame(rafId) }
  }, [isLoading, stickToBottom])

  useEffect(() => {
    if (isLoading) return
    if (stickToBottom) { messagesEndRef.current?.scrollIntoView({ behavior: 'instant', block: 'end' }); if (unseenCount) setUnseenCount(0) }
    else setUnseenCount(c => c + 1)
  }, [messages.length]) // eslint-disable-line

  const handleSubmit = useCallback(async () => {
    const text = input.trim()
    if (!text || !permissions.acceptInput) return
    let msg = text
    const prepared = await prepareAttachments()
    if (prepared?.length) {
      msg += '\n\n[ANEXOS]' + prepared.map(a =>
        a.kind === 'text' && a.content ? `\n\n[ARQUIVO: ${a.name}]\n${a.content}`
        : a.kind === 'image' && a.dataUrl ? `\n\n[IMAGEM: ${a.name}] ${a.dataUrl.slice(0,96)}...`
        : `\n\n[ANEXO: ${a.name}] (${a.type}, ${Math.round(a.size/1024)}kb)`
      ).join('')
    }
    setInput(''); setStickToBottom(true)
    if (textareaRef.current) textareaRef.current.style.height = 'auto'
    await sendMessage(msg)
    setAttachments(prev => { prev.forEach(a => a.previewUrl && URL.revokeObjectURL(a.previewUrl)); return [] })
  }, [input, sendMessage, prepareAttachments, permissions.acceptInput])

  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSubmit() }
  }, [handleSubmit])

  return (
    <div className="flex flex-col h-full bg-surface">
      {/* Tab bar */}
      <div className="flex items-center justify-between h-11 border-b border-line shrink-0 px-2 bg-surface">
        <div className="flex items-stretch h-full gap-1">
          {(['chat','history'] as const).map(tab => (
            <button key={tab} onClick={() => setActiveTab(tab)}
              className={`flex items-center gap-1.5 px-3 h-full rounded-t-lg text-[12px] font-semibold transition-all ${
                activeTab === tab ? 'text-accent bg-accent-bg/70 border-b-2 border-accent' : 'text-ink-3 hover:text-ink-2 hover:bg-hover'
              }`}>
              {tab === 'history' && <History size={13} />}
              {tab === 'chat' ? 'Chat' : 'Histórico'}
            </button>
          ))}
        </div>
        <div className="pr-1">
          <ExecutionStateBadge state={executionState} complexity={useExecutionStore.getState().context.complexity} />
        </div>
      </div>

      {/* Messages */}
      <div ref={scrollerRef} className="flex-1 overflow-y-auto min-h-0 relative px-4 py-4"
        onScroll={e => {
          if (isProgrammaticScroll.current) return
          const el = e.currentTarget
          const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 80
          setStickToBottom(atBottom)
          if (atBottom && unseenCount) setUnseenCount(0)
        }}>
        {messages.length === 0 && activeTab === 'chat' && <WelcomeScreen onSend={sendMessage} />}
        {activeTab === 'chat' && messages.map((msg, idx) => {
          const isAnn = msg.role === 'assistant' && !!(msg.content?.trim()) && (msg.content?.trim().length ?? 0) <= 220 && !msg.content?.includes('\n\n') && !(msg as any).isDepInstall && !(msg as any).isServerStatus && !(msg as any).isCommand && !(msg as any).isPhase && !(msg as any).isSummary && !(msg as any).isAutoFix && !(msg as any).isScreenshot && (msg.fileCards?.length ?? 0) === 0 && (msg.plan?.length ?? 0) === 0
          const prev = idx > 0 ? messages[idx-1] : null
          const prevIsAnn = prev?.role === 'assistant' && !!(prev.content?.trim()) && (prev.content?.trim().length ?? 0) <= 220 && !(prev.content?.includes('\n\n')) && ((prev as any).fileCards?.length ?? 0) === 0 && ((prev as any).plan?.length ?? 0) === 0
          return (
            <div key={msg.id} className={isAnn || prevIsAnn ? 'mt-2' : 'mt-4'}>
              <MessageBubble message={msg} showThinking={expandedThinking[msg.id] ?? false}
                onToggleThinking={() => setExpandedThinking(prev => ({ ...prev, [msg.id]: !prev[msg.id] }))}
                onPickSuggestion={m => sendMessage(m)} />
            </div>
          )
        })}
        {activeTab === 'history' && (
          <div className="flex flex-col items-center justify-center py-12 gap-3 text-ink-3">
            <History size={28} className="opacity-30" />
            <p className="text-[13px] font-medium">Histórico em breve</p>
          </div>
        )}
        {unseenCount > 0 && (
          <button onClick={() => { setStickToBottom(true); setUnseenCount(0); messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' }) }}
            className="sticky bottom-3 ml-auto mr-0 flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-line bg-surface shadow-card text-[11px] text-ink-2 hover:bg-hover transition-colors">
            ↓ {unseenCount} nova{unseenCount === 1 ? '' : 's'}
          </button>
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* Input */}
      <div className="px-3.5 pb-4 pt-3 border-t border-line bg-surface shrink-0">
        <div className="rounded-lg border border-line bg-surface focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/10 focus-within:shadow-card transition-all relative overflow-hidden">
          {attachments.length > 0 && (
            <div className="px-3.5 pt-3 flex flex-wrap gap-2 border-b border-line bg-panel/50">
              {attachments.map(a => (
                <div key={a.id} className="group relative rounded-lg overflow-hidden shrink-0 border border-line shadow-xs">
                  {a.kind === 'image' && a.previewUrl
                    ? <img src={a.previewUrl} alt={a.file.name} className="w-12 h-12 object-cover rounded-md" />
                    : <div className="w-12 h-12 flex items-center justify-center text-[10px] font-semibold text-accent bg-accent-bg rounded-md">{a.file.name.split('.').pop()?.toUpperCase() || 'FILE'}</div>}
                  <button onClick={() => removeAttachment(a.id)}
                    className="absolute -top-1 -right-1 w-5 h-5 rounded-full bg-red-400 text-white text-[10px] flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity shadow-xs font-bold">×</button>
                </div>
              ))}
              <span className="text-[11px] font-medium text-ink-3 flex items-center px-1">{attachments.length}/20</span>
            </div>
          )}
          <textarea ref={textareaRef} value={input} onChange={e => setInput(e.target.value)}
            onKeyDown={handleKeyDown} placeholder="Descreva o que quer criar…" rows={1}
            disabled={!permissions.acceptInput}
            className="w-full bg-transparent resize-none focus:outline-none px-3.5 pt-4 pb-3 text-[13px] text-ink placeholder:text-ink-3 font-medium"
            style={{ minHeight: 48, maxHeight: 160, lineHeight: 1.5 }}
            onInput={e => { const el = e.currentTarget; el.style.height = 'auto'; el.style.height = `${Math.min(el.scrollHeight, 160)}px` }}
          />
          <div className="flex items-center justify-between px-3 pb-3">
            <div className="flex items-center gap-1">
              <input ref={uploadInputRef} type="file" multiple className="hidden" onChange={e => handleFilesSelected(e.target.files)} />
              <button onClick={() => uploadInputRef.current?.click()}
                className="w-8 h-8 flex items-center justify-center rounded-lg text-ink-3 hover:bg-accent-bg hover:text-accent transition-all">
                <ImagePlus size={16} strokeWidth={1.8} />
              </button>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-[11px] text-ink-4 font-medium">Enter</span>
              {isLoading
                ? <button onClick={stop} className="flex items-center justify-center w-8 h-8 rounded-lg text-white bg-red-500 hover:bg-red-600 transition-all shadow-xs"><StopCircle size={16} strokeWidth={1.8} /></button>
                : <button onClick={handleSubmit} disabled={!input.trim()}
                    className={clsx('flex items-center justify-center w-8 h-8 rounded-lg font-semibold transition-all shadow-xs',
                      input.trim() ? 'bg-accent text-white hover:bg-accent-2 scale-100' : 'bg-line text-ink-4 cursor-not-allowed')}>
                    <Send size={15} strokeWidth={2} />
                  </button>
              }
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
