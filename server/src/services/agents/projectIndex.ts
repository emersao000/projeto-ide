/**
 * ProjectIndex v2 — Stack-agnóstico
 *
 * Usa StackProfile para classificar arquivos e fazer Impact Check
 * corretamente em qualquer stack (React, Next.js, Nuxt, SvelteKit, etc.)
 */

import type { StackProfile } from './stackProfiles';

export interface FileEntry {
  path: string;
  content: string;
  imports: ImportEntry[];
  exports: string[];
  isPage: boolean;
  isComponent: boolean;
  isBarrel: boolean;
  isCentral: boolean;
  isLayout: boolean;
  isData: boolean;
  isType: boolean;
  updatedAt: number;
}

export interface ImportEntry {
  source: string;
  specifiers: string[];
  resolvedPath?: string;
}

export interface ImpactCheckResult {
  needsUpdate: Array<{
    path: string;
    reason: string;
    priority: 'critical' | 'high' | 'low';
    suggestion: string;
  }>;
  missingExports: Array<{ file: string; missingExport: string }>;
  brokenImports: Array<{ file: string; importSource: string; specifier: string }>;
}

export class ProjectIndex {
  private files = new Map<string, FileEntry>();
  private dependencies: Record<string, string> = {};
  private stack: StackProfile;

  constructor(stack: StackProfile) {
    this.stack = stack;
  }

  upsert(path: string, content: string): FileEntry {
    const p = this.stack.patterns;
    const entry: FileEntry = {
      path, content,
      imports: this.parseImports(path, content),
      exports: this.parseExports(content),
      isPage:      p.page.some(r => r.test(path)),
      isComponent: p.component.some(r => r.test(path)),
      isBarrel:    /\/index\.[tj]sx?$/.test(path) || /\/index\.svelte$/.test(path),
      isCentral:   p.central.some(r => r.test(path)),
      isLayout:    p.layout.some(r => r.test(path)),
      isData:      p.data.some(r => r.test(path)),
      isType:      p.types.some(r => r.test(path)),
      updatedAt:   Date.now(),
    };

    if (path === 'package.json') {
      try {
        const pkg = JSON.parse(content);
        this.dependencies = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
      } catch {}
    }

    this.files.set(path, entry);
    return entry;
  }

  remove(path: string): void { this.files.delete(path); }
  getAll(): FileEntry[] { return Array.from(this.files.values()); }
  get(path: string): FileEntry | undefined { return this.files.get(path); }
  paths(): string[] { return Array.from(this.files.keys()); }
  getCentralFiles(): FileEntry[] { return this.getAll().filter(f => f.isCentral); }
  getDependencies(): Record<string, string> { return this.dependencies; }

  // ══════════════════════════════════════════════════════════════════════════
  // IMPACT CHECK — stack-agnóstico
  // ══════════════════════════════════════════════════════════════════════════

  impactCheck(changedPath: string, changedContent: string): ImpactCheckResult {
    const result: ImpactCheckResult = { needsUpdate: [], missingExports: [], brokenImports: [] };
    const entry = this.files.get(changedPath);
    if (!entry) return result;

    // Só checa registro de rotas em stacks com routing manual
    if (entry.isPage && this.stack.routingStyle === 'manual') {
      this.checkPageNeedsRoute(entry, result);
    }

    // File-based: avisa que criar a PASTA é suficiente (sem registro manual)
    if (entry.isPage && this.stack.routingStyle === 'file-based') {
      // Nada a fazer — rota é automática
    }

    if (entry.isComponent) {
      this.checkComponentNeedsBarrel(entry, result);
    }

    this.checkExportChangesImpact(entry, result);
    this.checkBrokenImportsInFile(entry, result);

    if (entry.isLayout) {
      this.checkLayoutImported(entry, result);
    }

    return result;
  }

  fullIntegrityCheck(): ImpactCheckResult {
    const result: ImpactCheckResult = { needsUpdate: [], missingExports: [], brokenImports: [] };
    for (const entry of this.getAll()) {
      this.checkBrokenImportsInFile(entry, result);
    }

    // Para stacks com routing manual: verifica se todas as páginas têm rota
    if (this.stack.routingStyle === 'manual') {
      for (const entry of this.getAll().filter(f => f.isPage)) {
        this.checkPageNeedsRoute(entry, result);
      }
    }

    return result;
  }

  // ─── Checagens individuais ────────────────────────────────────────────────

  private checkPageNeedsRoute(page: FileEntry, result: ImpactCheckResult): void {
    const pageName = page.path.split('/').pop()?.replace(/\.[tj]sx?$/, '')?.replace(/\.svelte$/, '')?.replace(/\+page$/, '') || '';
    if (!pageName || pageName === 'index') return;

    const routerFile = this.stack.routerFile;
    if (!routerFile) return;

    const rf = this.files.get(routerFile);
    if (!rf) return;

    const hasRef = rf.content.includes(pageName);
    if (!hasRef) {
      result.needsUpdate.push({
        path: routerFile,
        reason: `Página "${pageName}" criada mas não registrada em ${routerFile}`,
        priority: 'critical',
        suggestion: this.stack.routerAddRouteHint,
      });
    }
  }

  private checkComponentNeedsBarrel(component: FileEntry, result: ImpactCheckResult): void {
    const dir = component.path.split('/').slice(0, -1).join('/');
    const barrel = this.files.get(`${dir}/index.ts`) ||
                   this.files.get(`${dir}/index.tsx`) ||
                   this.files.get(`${dir}/index.js`);
    if (!barrel) return;

    const compName = component.path.split('/').pop()?.replace(/\.[tj]sx?$/, '').replace(/\.svelte$/, '') || '';
    if (!barrel.content.includes(compName)) {
      result.needsUpdate.push({
        path: barrel.path,
        reason: `Componente "${compName}" não está no barrel ${barrel.path}`,
        priority: 'high',
        suggestion: `Adicionar: export { ${compName} } from './${compName}'`,
      });
    }
  }

  private checkExportChangesImpact(changed: FileEntry, result: ImpactCheckResult): void {
    const importers = this.getAll().filter(f =>
      f.path !== changed.path &&
      f.imports.some(imp => this.resolveImport(f.path, imp.source) === changed.path)
    );

    for (const importer of importers) {
      const relImports = importer.imports.filter(
        imp => this.resolveImport(importer.path, imp.source) === changed.path
      );
      for (const imp of relImports) {
        for (const spec of imp.specifiers) {
          if (spec === 'default' || spec === '*') continue;
          if (!changed.exports.includes(spec)) {
            result.missingExports.push({ file: changed.path, missingExport: spec });
            result.needsUpdate.push({
              path: changed.path,
              reason: `"${spec}" importado em ${importer.path} mas não exportado em ${changed.path}`,
              priority: 'critical',
              suggestion: `Adicionar export antes de "${spec}" em ${changed.path}`,
            });
          }
        }
      }
    }
  }

  private checkBrokenImportsInFile(entry: FileEntry, result: ImpactCheckResult): void {
    for (const imp of entry.imports) {
      if (!imp.source.startsWith('.')) continue; // pula node_modules

      const resolved = this.resolveImport(entry.path, imp.source);
      const exists = resolved && (
        this.files.has(resolved) ||
        this.files.has(resolved + '.ts') ||
        this.files.has(resolved + '.tsx') ||
        this.files.has(resolved + '.js') ||
        this.files.has(resolved + '.jsx') ||
        this.files.has(resolved + '.vue') ||
        this.files.has(resolved + '.svelte') ||
        this.files.has(resolved + '/index.ts') ||
        this.files.has(resolved + '/index.tsx') ||
        this.files.has(resolved + '/index.js')
      );

      if (!exists && imp.specifiers.length > 0) {
        for (const spec of imp.specifiers) {
          result.brokenImports.push({ file: entry.path, importSource: imp.source, specifier: spec });
        }
        result.needsUpdate.push({
          path: entry.path,
          reason: `Import quebrado: "${imp.source}" não existe no projeto`,
          priority: 'critical',
          suggestion: `Criar ${resolved} ou corrigir o caminho`,
        });
      }
    }
  }

  private checkLayoutImported(layout: FileEntry, result: ImpactCheckResult): void {
    // Só relevante para stacks com layout explícito (React, Vue)
    if (['file-based', 'none'].includes(this.stack.routingStyle)) return;

    const layoutName = layout.path.split('/').pop()?.replace(/\.[tj]sx?$/, '') || '';
    const appFile = this.getAll().find(f => f.isCentral && /App\.[tj]sx?$/.test(f.path));
    if (appFile && !appFile.content.includes(layoutName)) {
      result.needsUpdate.push({
        path: appFile.path,
        reason: `Layout "${layoutName}" criado mas não usado em App`,
        priority: 'high',
        suggestion: `Importar e usar ${layoutName} em ${appFile.path}`,
      });
    }
  }

  // ─── Parsers ────────────────────────────────────────────────────────────────

  parseImports(filePath: string, content: string): ImportEntry[] {
    const imports: ImportEntry[] = [];
    const importRe = /^import\s+(?:type\s+)?(?:\{([^}]+)\}|(\w+)|\*\s+as\s+(\w+))\s+from\s+['"]([^'"]+)['"]/gm;
    let m: RegExpExecArray | null;

    while ((m = importRe.exec(content)) !== null) {
      const named = m[1] ? m[1].split(',').map(s => s.trim().replace(/\s+as\s+\w+/, '').trim()).filter(Boolean) : [];
      const def = m[2] ? [m[2]] : [];
      const ns = m[3] ? ['*'] : [];
      const source = m[4];
      imports.push({
        source,
        specifiers: [...named, ...def, ...ns],
        resolvedPath: source.startsWith('.') ? this.resolveImport(filePath, source) : undefined,
      });
    }

    return imports;
  }

  parseExports(content: string): string[] {
    const exports: string[] = [];
    const namedRe = /export\s+(?:const|let|var|function|class|interface|type|enum)\s+(\w+)/g;
    let m: RegExpExecArray | null;
    while ((m = namedRe.exec(content)) !== null) exports.push(m[1]);

    const bracketRe = /export\s+\{([^}]+)\}/g;
    while ((m = bracketRe.exec(content)) !== null) {
      m[1].split(',').forEach(s => {
        const name = s.trim().split(/\s+as\s+/).pop()?.trim();
        if (name && name !== '*') exports.push(name);
      });
    }

    if (/export\s+default\s+/.test(content)) exports.push('default');
    return [...new Set(exports)];
  }

  private resolveImport(fromPath: string, src: string): string {
    if (!src.startsWith('.')) return src;
    const dir = fromPath.split('/').slice(0, -1).join('/');
    const parts = src.split('/');
    const resolved = dir.split('/');
    for (const p of parts) {
      if (p === '..') resolved.pop();
      else if (p !== '.') resolved.push(p);
    }
    return resolved.join('/');
  }

  toContextString(): string {
    const all = this.getAll();
    if (all.length === 0) return `Projeto vazio. Stack: ${this.stack.label}`;

    const fmt = (e: FileEntry) =>
      `  ${e.path}` + (e.exports.length ? ` [exports: ${e.exports.slice(0, 5).join(', ')}]` : '');

    const central    = all.filter(f => f.isCentral);
    const pages      = all.filter(f => f.isPage);
    const components = all.filter(f => f.isComponent);
    const data       = all.filter(f => f.isData);
    const types      = all.filter(f => f.isType);
    const other      = all.filter(f => !f.isCentral && !f.isPage && !f.isComponent && !f.isData && !f.isType);

    const lines = [`Stack: ${this.stack.label} | ${all.length} arquivo(s):`];
    if (central.length)    lines.push('CENTRAIS:', ...central.map(fmt));
    if (pages.length)      lines.push('PÁGINAS:', ...pages.map(fmt));
    if (components.length) lines.push('COMPONENTES:', ...components.map(fmt));
    if (types.length)      lines.push('TIPOS:', ...types.map(fmt));
    if (data.length)       lines.push('DADOS:', ...data.map(fmt));
    if (other.length)      lines.push('OUTROS:', ...other.map(fmt));

    return lines.join('\n');
  }
}
