import type { FileChange } from './aiClient';

// ─────────────────────────────────────────────────────────────────────────────
// IntegrationGuard
//
// Enforces at PARSE TIME that every new file created by the model is imported
// or mounted by at least one other file in the same response.
//
// Philosophy: the model's checklist can be ignored — the parser cannot.
// This is the "hardware" enforcement layer (Lovable/Bolt-style).
// ─────────────────────────────────────────────────────────────────────────────

export interface IntegrationViolation {
  orphanFile: string;
  reason: string;
  suggestion: string;
}

export interface GuardResult {
  ok: boolean;
  violations: IntegrationViolation[];
  retryInstruction: string; // injected back into the model as a follow-up message
}

// Files that are ALWAYS allowed to be standalone (no importer needed)
const STANDALONE_WHITELIST = [
  /^src\/main\.(tsx?|jsx?)$/,           // React entry point
  /^src\/index\.(tsx?|jsx?)$/,          // Alt entry point
  /^src\/App\.(tsx?|vue)$/,             // Root app — mounts everything else
  /^src\/router\/(index|routes)\.(tsx?|ts)$/, // Dedicated router file
  /^index\.html$/,                      // HTML shell
  /^vite\.config\.(ts|js)$/,            // Build config
  /^tailwind\.config\.(ts|js)$/,        // Tailwind config
  /^postcss\.config\.(ts|js)$/,         // PostCSS config
  /^package\.json$/,                    // Package manifest
  /tsconfig.*\.json$/,                  // TS config
  /^\.env/,                             // Env files
  /^README/,                            // Docs
  /^src\/types\//,                      // Pure type files — imported lazily/implicitly
  /^src\/styles\//,                     // Global styles imported in main
  /^src\/index\.css$/,                  // Global CSS
];

// What each file category MUST have in other updated files
type FileCategory =
  | 'page'
  | 'component'
  | 'hook'
  | 'context'
  | 'store'
  | 'service'
  | 'layout'
  | 'util'
  | 'other';

function categorize(path: string): FileCategory {
  if (/src\/pages\/|src\/views\/|src\/screens\//i.test(path)) return 'page';
  if (/src\/layouts?\//i.test(path))                           return 'layout';
  if (/src\/contexts?\//i.test(path) || /Context\.(tsx?|ts)$/.test(path)) return 'context';
  if (/src\/store(s)?\//i.test(path) || /Store\.(tsx?|ts)$/.test(path))   return 'store';
  if (/src\/hooks?\//i.test(path)   || /\/use[A-Z]/.test(path))           return 'hook';
  if (/src\/services?\//i.test(path) || /src\/api\//i.test(path))         return 'service';
  if (/src\/components?\//i.test(path))                        return 'component';
  if (/src\/utils?\//i.test(path) || /src\/helpers?\//i.test(path) || /src\/lib\//i.test(path)) return 'util';
  return 'other';
}

function basename(path: string): string {
  return path.split('/').pop()?.replace(/\.(tsx?|jsx?|vue|ts|js)$/, '') ?? path;
}

/**
 * Returns true if `content` imports or references `targetPath`.
 * Checks:
 *   - import '...' / import("...")
 *   - from '...' / from "..."
 *   - require('...')
 *   - <Route element={<ComponentName} / path="..."
 *   - <Provider / <Context
 *   - JSX usage: <ComponentName
 *   - useStoreName() for stores
 */
function isReferencedIn(targetPath: string, content: string): boolean {
  const name = basename(targetPath);

  // 1. Direct import by path fragment (most reliable)
  //    Matches: from './Login', from '../pages/Login', from '@/pages/Login'
  const pathFragment = targetPath
    .replace(/^src\//, '')
    .replace(/\.(tsx?|jsx?|vue)$/, '');

  const importByPath = new RegExp(
    `(?:import|from|require)\\s*[("'\`]` +
    `(?:[^"'\`]*[/])?${escapeRegex(pathFragment)}` +
    `[/"'\`)]`,
    'i'
  );
  if (importByPath.test(content)) return true;

  // 2. Import by component/hook name
  //    Matches: import { Login } from ..., import Login from ...
  const importByName = new RegExp(
    `import\\s+(?:\\{[^}]*\\b${escapeRegex(name)}\\b[^}]*\\}|${escapeRegex(name)})\\s+from`,
    'i'
  );
  if (importByName.test(content)) return true;

  // 3. JSX usage: <Login or <LoginPage
  const jsxUsage = new RegExp(`<${escapeRegex(name)}[\\s/>]`, 'i');
  if (jsxUsage.test(content)) return true;

  // 4. Route path for pages (e.g. path="/login")
  const category = categorize(targetPath);
  if (category === 'page') {
    const routeSlug = name.toLowerCase().replace(/page$/, '');
    const routePattern = new RegExp(`path=["'/]${escapeRegex(routeSlug)}["'/]`, 'i');
    if (routePattern.test(content)) return true;
  }

  // 5. Hook call: useMyHook(
  if (category === 'hook') {
    const hookCall = new RegExp(`\\b${escapeRegex(name)}\\s*\\(`, 'i');
    if (hookCall.test(content)) return true;
  }

  // 6. Store usage: useMyStore(
  if (category === 'store') {
    const storeCall = new RegExp(`\\b${escapeRegex(name)}\\s*\\(`, 'i');
    if (storeCall.test(content)) return true;
  }

  return false;
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function isWhitelisted(path: string): boolean {
  return STANDALONE_WHITELIST.some(re => re.test(path));
}

function buildSuggestion(category: FileCategory, path: string, routerFile: string): string {
  const name = basename(path);
  switch (category) {
    case 'page':
      return `Add <Route path="/${name.toLowerCase()}" element={<${name} />} /> to ${routerFile} AND import ${name} there.`;
    case 'component':
      return `Import and render <${name} /> in the page or component that uses it.`;
    case 'hook':
      return `Import and call ${name}() in the component that needs it.`;
    case 'context':
      return `Wrap the app tree with <${name}Provider> in main.tsx or App.tsx.`;
    case 'store':
      return `Import and call ${name}() in the component(s) that consume the store.`;
    case 'service':
      return `Import ${name} in the hook or component that calls it.`;
    case 'layout':
      return `Wrap related <Route> elements with <Route element={<${name} />}> in ${routerFile}.`;
    default:
      return `Import ${name} in at least one other file that uses it.`;
  }
}

/**
 * Main guard function.
 *
 * @param changes - All FileChange objects emitted in this response
 * @param existingFiles - The current project filesystem (before applying changes)
 * @returns GuardResult with ok=true if everything is wired, or violations + retry message
 */
export function runIntegrationGuard(
  changes: FileChange[],
  existingFiles: Record<string, string> = {}
): GuardResult {
  const violations: IntegrationViolation[] = [];

  // Build a map of what will exist after this response:
  // existing files + updated files + new files
  const postResponseFiles: Record<string, string> = { ...existingFiles };
  for (const change of changes) {
    if (change.type === 'delete') {
      delete postResponseFiles[change.path];
    } else {
      postResponseFiles[change.path] = change.content ?? '';
    }
  }

  // Identify the router file
  const routerFile =
    Object.keys(postResponseFiles).find(p =>
      /router\.(tsx?|ts)|routes\.(tsx?|ts)/i.test(p)
    ) ?? 'src/App.tsx';

  // Only check files that are NEW in this response (type === 'create')
  const newFiles = changes.filter(c => c.type === 'create');

  for (const newFile of newFiles) {
    const path = newFile.path;

    // Skip whitelisted standalone files
    if (isWhitelisted(path)) continue;

    const category = categorize(path);

    // Skip pure util/type files — they're imported lazily and hard to track statically
    if (category === 'util' || category === 'other') continue;

    // Check: is this file referenced in ANY other file in post-response state?
    // "Other file" means any file that is NOT this file itself
    const isReferenced = Object.entries(postResponseFiles).some(([otherPath, otherContent]) => {
      if (otherPath === path) return false;             // skip self
      if (!otherContent)      return false;             // skip empty
      return isReferencedIn(path, otherContent);
    });

    if (!isReferenced) {
      violations.push({
        orphanFile: path,
        reason: `"${path}" was created but is not imported or mounted by any other file in this response.`,
        suggestion: buildSuggestion(category, path, routerFile),
      });
    }
  }

  if (violations.length === 0) {
    return { ok: true, violations: [], retryInstruction: '' };
  }

  // Build the retry instruction injected back as a user message for auto-retry
  const retryInstruction = buildRetryInstruction(violations, routerFile);

  return { ok: false, violations, retryInstruction };
}

function buildRetryInstruction(violations: IntegrationViolation[], routerFile: string): string {
  const lines = [
    '🚫 INTEGRATION ERROR — orphan files detected. Do NOT re-generate the full response.',
    'Only emit the MISSING wiring files listed below. No new pages. No re-explanation.',
    '',
    'FILES THAT NEED WIRING:',
  ];

  for (const v of violations) {
    lines.push(`  ✗ ${v.orphanFile}`);
    lines.push(`    Fix: ${v.suggestion}`);
  }

  lines.push('');
  lines.push(`Emit ONLY update: blocks for the files that need to import/mount the above.`);
  lines.push(`Example: if a page was created without a route, emit only update:${routerFile} with the new <Route> added.`);
  lines.push('Do not repeat any file already correct. Do not emit any prose explanation.');

  return lines.join('\n');
}
