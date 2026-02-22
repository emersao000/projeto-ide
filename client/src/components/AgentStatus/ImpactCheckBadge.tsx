/**
 * ImpactCheckBadge.tsx
 *
 * Exibido no chat após cada write_file quando o ProjectIndex detecta
 * que outros arquivos precisam ser atualizados.
 *
 * Visual: badge laranja com lista de ações necessárias.
 * Quando tudo ok: badge verde "Sem impacto detectado".
 */

import { AlertTriangle, CheckCircle, Wrench, ShieldCheck } from 'lucide-react'

// ─── Impact Check (após write_file) ───────────────────────────────────────────

interface ImpactCheckBadgeProps {
  file: string
  changes: string[]
}

export function ImpactCheckBadge({ file, changes }: ImpactCheckBadgeProps) {
  if (changes.length === 0) {
    return (
      <div className="flex items-center gap-2 px-3 py-1.5 rounded-md bg-emerald-950/40 border border-emerald-800/40 text-xs text-emerald-400">
        <CheckCircle className="w-3.5 h-3.5 flex-shrink-0" />
        <span>Impact Check — nenhuma dependência afetada</span>
      </div>
    )
  }

  const critical = changes.filter(c => c.startsWith('[CRÍTICO]'))
  const high = changes.filter(c => c.startsWith('[ALTO]'))

  return (
    <div className="rounded-md border border-amber-700/50 bg-amber-950/30 overflow-hidden">
      {/* Header */}
      <div className="flex items-center gap-2 px-3 py-2 border-b border-amber-800/30">
        <AlertTriangle className="w-3.5 h-3.5 text-amber-400 flex-shrink-0" />
        <span className="text-xs font-semibold text-amber-300">
          Impact Check — {changes.length} ação{changes.length > 1 ? 'ões' : ''} necessária{changes.length > 1 ? 's' : ''}
        </span>
        <span className="ml-auto text-[10px] text-amber-600 font-mono">{file.split('/').pop()}</span>
      </div>

      {/* Lista de impactos */}
      <div className="px-3 py-2 flex flex-col gap-1.5">
        {critical.map((c, i) => (
          <div key={i} className="flex items-start gap-2">
            <Wrench className="w-3 h-3 text-rose-400 mt-0.5 flex-shrink-0" />
            <span className="text-[11px] text-rose-300 leading-relaxed">
              {c.replace('[CRÍTICO] ', '')}
            </span>
          </div>
        ))}
        {high.map((c, i) => (
          <div key={i} className="flex items-start gap-2">
            <Wrench className="w-3 h-3 text-amber-400 mt-0.5 flex-shrink-0" />
            <span className="text-[11px] text-amber-200 leading-relaxed">
              {c.replace('[ALTO] ', '')}
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}

// ─── Validation Result (após validação rápida ou pesada) ──────────────────────

interface ValidationBadgeProps {
  ok: boolean
  errors: string[]
  warnings?: string[]
  type: 'import_check' | 'tsc' | 'build'
}

const VALIDATION_LABELS: Record<string, string> = {
  import_check: 'Validação rápida (imports)',
  tsc: 'Verificação estrutural',
  build: 'Build completo',
}

export function ValidationBadge({ ok, errors, warnings = [], type }: ValidationBadgeProps) {
  if (ok) {
    return (
      <div className="flex items-center gap-2 px-3 py-1.5 rounded-md bg-emerald-950/40 border border-emerald-800/40 text-xs text-emerald-400">
        <ShieldCheck className="w-3.5 h-3.5 flex-shrink-0" />
        <span>{VALIDATION_LABELS[type] || 'Validação'} — ✓ passou</span>
      </div>
    )
  }

  return (
    <div className="rounded-md border border-rose-700/50 bg-rose-950/30 overflow-hidden">
      <div className="flex items-center gap-2 px-3 py-2 border-b border-rose-800/30">
        <AlertTriangle className="w-3.5 h-3.5 text-rose-400 flex-shrink-0" />
        <span className="text-xs font-semibold text-rose-300">
          {VALIDATION_LABELS[type]} — {errors.length} erro{errors.length > 1 ? 's' : ''}
        </span>
      </div>
      <div className="px-3 py-2 flex flex-col gap-1">
        {errors.slice(0, 5).map((e, i) => (
          <div key={i} className="text-[11px] text-rose-200 font-mono leading-relaxed">
            {e}
          </div>
        ))}
        {errors.length > 5 && (
          <div className="text-[10px] text-rose-500">+{errors.length - 5} mais...</div>
        )}
      </div>
      {warnings.length > 0 && (
        <div className="px-3 pb-2 flex flex-col gap-0.5 border-t border-rose-900/30 pt-1.5">
          {warnings.slice(0, 3).map((w, i) => (
            <div key={i} className="text-[10px] text-amber-500">{w}</div>
          ))}
        </div>
      )}
    </div>
  )
}
