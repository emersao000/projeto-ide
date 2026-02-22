/**
 * selfValidator.ts — Post-build self-validation + correction loop helper
 *
 * Após cada build, o validator:
 *   1. Constrói um ProjectIndex com TODOS os arquivos (existentes + recém-criados)
 *   2. Roda fullIntegrityCheck() — detecta imports quebrados, exports faltando,
 *      páginas sem rota, layouts não importados
 *   3. Adiciona verificações extras: CSS orphan, deps implícitas
 *   4. Formata issues + CONTEÚDO ATUAL dos arquivos centrais para o LLM corrigir
 *      com contexto real (ele vê o App.tsx antes de corrigi-lo)
 */

import { ProjectIndex, ImpactCheckResult } from './projectIndex';
import { detectStack } from './stackProfiles';

export interface ValidationResult {
  hasIssues: boolean;
  issueCount: number;
  critical: number;
  high: number;
  summary: string;
  promptContext: string;
  raw: ImpactCheckResult;
}

export class SelfValidator {

  validate(vfs: Record<string, string>): ValidationResult {
    const stack = detectStack(vfs);
    const index = new ProjectIndex(stack);

    for (const [path, content] of Object.entries(vfs)) {
      if (content !== undefined) index.upsert(path, content);
    }

    const raw = index.fullIntegrityCheck();

    // Checks extras que o ProjectIndex não cobre
    this.checkCssOrphans(vfs, raw);
    this.checkImplicitDeps(vfs, raw);

    const critical = raw.needsUpdate.filter(i => i.priority === 'critical').length;
    const high     = raw.needsUpdate.filter(i => i.priority === 'high').length;
    const total    = raw.needsUpdate.length + raw.brokenImports.length + raw.missingExports.length;

    if (total === 0) {
      return {
        hasIssues: false, issueCount: 0, critical: 0, high: 0,
        summary: 'Sem problemas detectados', promptContext: '', raw,
      };
    }

    const lines: string[] = [
      `VALIDATION REPORT — ${total} issue(s) found`,
      `Stack: ${stack.label}`,
      '',
    ];

    if (raw.brokenImports.length > 0) {
      lines.push('BROKEN IMPORTS (causes blank screen):');
      for (const bi of raw.brokenImports) {
        lines.push(`  • ${bi.file} imports "${bi.specifier}" from "${bi.importSource}" — FILE DOES NOT EXIST`);
      }
      lines.push('');
    }

    if (raw.missingExports.length > 0) {
      lines.push('MISSING EXPORTS (import will fail at runtime):');
      for (const me of raw.missingExports) {
        lines.push(`  • "${me.missingExport}" is imported from ${me.file} but NOT exported there`);
      }
      lines.push('');
    }

    const criticalUpdates = raw.needsUpdate.filter(i => i.priority === 'critical');
    const highUpdates     = raw.needsUpdate.filter(i => i.priority === 'high');

    if (criticalUpdates.length > 0) {
      lines.push('CRITICAL — must fix (will break routing / app):');
      for (const u of criticalUpdates) {
        lines.push(`  • ${u.path}: ${u.reason}`);
        lines.push(`    FIX: ${u.suggestion}`);
      }
      lines.push('');
    }

    if (highUpdates.length > 0) {
      lines.push('HIGH — should fix:');
      for (const u of highUpdates) {
        lines.push(`  • ${u.path}: ${u.reason}`);
        lines.push(`    FIX: ${u.suggestion}`);
      }
      lines.push('');
    }

    return {
      hasIssues: true,
      issueCount: total,
      critical,
      high,
      summary: `${critical} critical, ${high} high, ${raw.brokenImports.length} broken imports`,
      promptContext: lines.join('\n'),
      raw,
    };
  }

  buildCorrectionSystemPrompt(
    baseSystemPrompt: string,
    validation: ValidationResult,
    vfs: Record<string, string>
  ): string {
    // CHAVE: mostra o conteúdo ATUAL dos arquivos centrais + afetados
    // O LLM precisa ver o App.tsx/router ANTES de corrigi-lo para não sobrescrever
    // o que já existe ou duplicar rotas
    const centralPaths = this.getCentralFilePaths(vfs);
    const affectedPaths = this.getAffectedFilePaths(validation);
    const allPathsToShow = [...new Set([...centralPaths, ...affectedPaths])];

    const fileContents = allPathsToShow
      .filter(p => vfs[p])
      .map(p => {
        const label = centralPaths.includes(p) ? 'CENTRAL FILE' : 'AFFECTED FILE';
        return `\n--- ${label}: ${p} ---\n${vfs[p].slice(0, 4000)}`;
      })
      .join('\n');

    return `${baseSystemPrompt}

## SELF-VALIDATION CORRECTION MODE
Issues found that will cause errors or blank screens. Fix ALL of them now.

${validation.promptContext}

## CURRENT CONTENT OF FILES TO FIX
Read these carefully before modifying — do not duplicate existing imports or routes:
${fileContents}

## CORRECTION RULES
- Fix EVERY issue listed above — all of them
- Use the file block format (update:path) for every file you modify
- When adding a route to App.tsx: read its CURRENT CONTENT above first, then add only the missing route
- When fixing an import: add the missing export or fix the path — do not rewrite the entire file unnecessarily
- Do NOT write any summary or closing sentence after the fixes.
- Do NOT add new features. Only fix structural/import/export/route issues.`;
  }

  buildCorrectionUserMessage(validation: ValidationResult): string {
    return `Fix all ${validation.issueCount} validation issues now. Start with critical ones.\n\n${validation.promptContext}`;
  }

  // ── Checks extras ─────────────────────────────────────────────────────────

  /**
   * CSS orphan: arquivos .css criados mas nunca importados em nenhum arquivo TS/TSX.
   * Sintoma: estilo existe mas nunca é aplicado → componente sem estilo.
   */
  private checkCssOrphans(vfs: Record<string, string>, result: ImpactCheckResult): void {
    const cssFiles = Object.keys(vfs).filter(p =>
      p.endsWith('.css') && !p.includes('index.css') && !p.includes('global')
    );

    for (const css of cssFiles) {
      const isImported = Object.entries(vfs).some(([path, content]) => {
        if (!path.match(/\.[tj]sx?$/)) return false;
        return content.includes(css) || content.includes(css.split('/').pop()!);
      });

      if (!isImported) {
        result.needsUpdate.push({
          path: css,
          reason: `Arquivo CSS criado mas nunca importado em nenhum componente`,
          priority: 'high',
          suggestion: `Adicionar import './${css.split('/').pop()}' no componente correspondente`,
        });
      }
    }
  }

  /**
   * Deps implícitas: pacotes usados no código mas ausentes no package.json.
   * Exemplo: import de 'react-router-dom' sem estar nas deps.
   */
  private checkImplicitDeps(vfs: Record<string, string>, result: ImpactCheckResult): void {
    const pkgRaw = vfs['package.json'];
    if (!pkgRaw) return;

    let pkg: Record<string, unknown>;
    try { pkg = JSON.parse(pkgRaw); } catch { return; }

    const allDeps = {
      ...((pkg.dependencies as Record<string, string>) || {}),
      ...((pkg.devDependencies as Record<string, string>) || {}),
    };

    // Pacotes externos que o código pode usar mas não estar no package.json
    const commonPackages = [
      'react-router-dom', 'react-router', 'axios', 'zustand', 'jotai',
      'framer-motion', 'react-query', '@tanstack/react-query',
      'react-hook-form', 'zod', 'date-fns', 'dayjs', 'lodash',
      'clsx', 'class-variance-authority', 'lucide-react',
      '@radix-ui/react-dialog', '@radix-ui/react-dropdown-menu',
    ];

    const usedInCode = new Set<string>();
    for (const [path, content] of Object.entries(vfs)) {
      if (!path.match(/\.[tj]sx?$/)) continue;
      for (const pkg of commonPackages) {
        if (content.includes(`from '${pkg}'`) || content.includes(`from "${pkg}"`)) {
          usedInCode.add(pkg);
        }
      }
    }

    for (const dep of usedInCode) {
      if (!allDeps[dep]) {
        result.needsUpdate.push({
          path: 'package.json',
          reason: `"${dep}" é usado no código mas não está em package.json`,
          priority: 'critical',
          suggestion: `Adicionar "${dep}": "latest" em dependencies no package.json`,
        });
      }
    }
  }

  // ── Helpers ───────────────────────────────────────────────────────────────

  /** Arquivos centrais que o LLM SEMPRE precisa ver ao corrigir */
  private getCentralFilePaths(vfs: Record<string, string>): string[] {
    const candidates = [
      'src/App.tsx', 'src/App.jsx', 'src/App.vue', 'src/App.svelte',
      'src/main.tsx', 'src/main.ts', 'src/main.js',
      'src/router/index.ts', 'src/router/index.js', 'src/router.tsx',
      'src/routes.tsx', 'src/routes.ts',
      'package.json',
    ];
    return candidates.filter(p => vfs[p]);
  }

  private getAffectedFilePaths(validation: ValidationResult): string[] {
    const paths = new Set<string>();
    for (const u of validation.raw.needsUpdate) paths.add(u.path);
    for (const bi of validation.raw.brokenImports) paths.add(bi.file);
    for (const me of validation.raw.missingExports) paths.add(me.file);
    return Array.from(paths);
  }
}
