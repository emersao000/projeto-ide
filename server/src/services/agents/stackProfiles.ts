/**
 * stackProfiles.ts — Perfis de todas as stacks suportadas
 *
 * É aqui que toda lógica específica de stack fica.
 * Para adicionar uma nova stack no futuro: apenas adicione um novo perfil aqui.
 * O restante do sistema (ProjectIndex, agenticFullAppAgent) é agnóstico.
 */

// ─── Enum de stacks suportadas ─────────────────────────────────────────────────

export type StackId =
  | 'react-vite-ts'           // React + Vite + TypeScript + Tailwind (default)
  | 'react-vite-js'           // React + Vite + JavaScript
  | 'nextjs-app-router'       // Next.js 14+ App Router (app/)
  | 'nextjs-pages-router'     // Next.js Pages Router (pages/)
  | 'nuxt3'                   // Nuxt 3 (Vue 3 + file-based routing)
  | 'vue3-vite'               // Vue 3 + Vite + Vue Router (manual routing)
  | 'sveltekit'               // SvelteKit (file-based routing)
  | 'svelte-vite'             // Svelte + Vite (sem SvelteKit)
  | 'angular'                 // Angular 17+ (standalone components)
  | 'remix'                   // Remix (file-based + nested routes)
  | 'astro'                   // Astro (multi-framework, SSG/SSR)
  | 'vanilla-ts'              // Vanilla TypeScript + Vite
  | 'vanilla-js'              // Vanilla JavaScript + Vite

// ─── Tipo de roteamento ────────────────────────────────────────────────────────

export type RoutingStyle =
  | 'manual'       // react-router-dom, vue-router: precisa registrar rotas explicitamente
  | 'file-based'   // Next.js, Nuxt, SvelteKit: rota = arquivo, sem registro manual
  | 'decorator'    // Angular: @NgModule com RouterModule.forRoot([...])
  | 'none'         // Vanilla, Astro estático: sem router

// ─── Perfil de stack ───────────────────────────────────────────────────────────

export interface StackProfile {
  id: StackId
  label: string                    // nome legível (ex: "Next.js 14 App Router")
  language: 'typescript' | 'javascript' | 'both'
  fileExtensions: string[]         // extensões de componentes (ex: ['.tsx', '.ts'])
  routingStyle: RoutingStyle

  // Padrões de arquivos
  patterns: {
    page: RegExp[]                 // arquivos que são "páginas"
    component: RegExp[]            // arquivos que são "componentes"
    layout: RegExp[]               // arquivos que são "layouts"
    central: RegExp[]              // arquivos centrais (router, app root)
    data: RegExp[]                 // dados/stores
    types: RegExp[]                // tipos TypeScript
    config: RegExp[]               // configs do projeto
  }

  // Arquivos de entrada gerados pelo Reasoner
  entryFiles: string[]             // arquivos que SEMPRE existem num novo projeto

  // Dependências padrão para package.json
  defaultDeps: Record<string, string>
  defaultDevDeps: Record<string, string>

  // Configs padrão (tailwind, tsconfig, vite, etc.)
  configFiles: string[]

  // Template do router central (usado no Impact Check de "rota faltando")
  routerFile?: string              // ex: 'src/App.tsx', 'src/router/index.ts'
  routerImportPattern?: RegExp     // como detectar um import de página já registrado
  routerAddRouteHint: string       // instrução para o modelo sobre como adicionar rota

  // Metadados para o Reasoner
  reasonerHints: string            // contexto específico passado ao Reasoner no system prompt
}

// ─── Profiles ─────────────────────────────────────────────────────────────────

export const STACK_PROFILES: Record<StackId, StackProfile> = {

  // ── React + Vite + TypeScript (default) ─────────────────────────────────────
  'react-vite-ts': {
    id: 'react-vite-ts',
    label: 'React + Vite + TypeScript + Tailwind',
    language: 'typescript',
    fileExtensions: ['.tsx', '.ts'],
    routingStyle: 'manual',
    patterns: {
      page:      [/src\/(pages|views|screens)\/[^/]+\.[tj]sx?$/],
      component: [/src\/components\//],
      layout:    [/src\/layouts?\//],
      central:   [/App\.[tj]sx?$/, /main\.[tj]sx?$/, /src\/router\.[tj]sx?$/, /src\/routes\.[tj]sx?$/],
      data:      [/src\/data\//, /src\/store\//, /src\/stores\//],
      types:     [/src\/types?\//],
      config:    [/vite\.config/, /tailwind\.config/, /tsconfig/],
    },
    entryFiles: ['src/main.tsx', 'src/App.tsx', 'index.html'],
    defaultDeps: {
      'react': '^18.2.0', 'react-dom': '^18.2.0',
      'react-router-dom': '^6.22.0',
      'lucide-react': '^0.344.0',
      'clsx': '^2.1.0',
    },
    defaultDevDeps: {
      '@types/react': '^18.2.0', '@types/react-dom': '^18.2.0',
      'typescript': '^5.2.2', 'vite': '^5.1.0',
      '@vitejs/plugin-react': '^4.2.1',
      'tailwindcss': '^3.4.0', 'autoprefixer': '^10.4.17', 'postcss': '^8.4.35',
    },
    configFiles: ['vite.config.ts', 'tailwind.config.js', 'tsconfig.json', 'postcss.config.js'],
    routerFile: 'src/App.tsx',
    routerImportPattern: /import\s+\w+\s+from\s+['"].*pages/,
    routerAddRouteHint: 'Adicionar import da página no topo e <Route path="/rota" element={<Pagina/>}/> dentro do <Routes>',
    reasonerHints: `
- Estrutura: src/pages/ para páginas, src/components/ para componentes compartilhados
- Roteamento: react-router-dom v6 com <BrowserRouter><Routes><Route>
- App.tsx centraliza todas as rotas — DEVE importar TODAS as páginas
- Estilização: Tailwind CSS via CSS variables do design system (NUNCA bg-white, bg-gray-*, bg-blue-*)
- Ícones: lucide-react
- package.json deve incluir: react-router-dom, lucide-react, clsx, tailwind-merge
- DESIGN SYSTEM OBRIGATÓRIO: dark fintech theme — use bg-background, glass-card, text-foreground, text-muted-foreground, bg-primary, text-gradient
- Tipografia: font-display (Space Grotesk) para headings, font-body (Inter) para body
- Cards: sempre usar className="glass-card rounded-xl p-4" — NUNCA bg-white ou bg-gray-*
- Sidebar: fixa, colapsável, bg-sidebar, nav items com nav-active/nav-item classes
- Badges de status: bg-success/10 text-success | bg-destructive/10 text-destructive | bg-muted text-muted-foreground`,
  },

  // ── React + Vite + JavaScript ────────────────────────────────────────────────
  'react-vite-js': {
    id: 'react-vite-js',
    label: 'React + Vite + JavaScript',
    language: 'javascript',
    fileExtensions: ['.jsx', '.js'],
    routingStyle: 'manual',
    patterns: {
      page:      [/src\/(pages|views)\/[^/]+\.jsx?$/],
      component: [/src\/components\//],
      layout:    [/src\/layouts?\//],
      central:   [/App\.jsx?$/, /main\.jsx?$/],
      data:      [/src\/data\//],
      types:     [],  // sem types em JS
      config:    [/vite\.config/, /tailwind\.config/],
    },
    entryFiles: ['src/main.jsx', 'src/App.jsx', 'index.html'],
    defaultDeps: {
      'react': '^18.2.0', 'react-dom': '^18.2.0',
      'react-router-dom': '^6.22.0', 'lucide-react': '^0.344.0', 'clsx': '^2.1.0',
    },
    defaultDevDeps: {
      'vite': '^5.1.0', '@vitejs/plugin-react': '^4.2.1',
      'tailwindcss': '^3.4.0', 'autoprefixer': '^10.4.17', 'postcss': '^8.4.35',
    },
    configFiles: ['vite.config.js', 'tailwind.config.js', 'postcss.config.js'],
    routerFile: 'src/App.jsx',
    routerAddRouteHint: 'Adicionar import e <Route path="/rota" element={<Pagina/>}/> em App.jsx',
    reasonerHints: `
- Usar .jsx/.js (sem TypeScript)
- Estrutura: src/pages/, src/components/
- react-router-dom v6, Tailwind CSS, lucide-react`,
  },

  // ── Next.js 14+ App Router ───────────────────────────────────────────────────
  'nextjs-app-router': {
    id: 'nextjs-app-router',
    label: 'Next.js 14+ App Router',
    language: 'typescript',
    fileExtensions: ['.tsx', '.ts'],
    routingStyle: 'file-based',
    patterns: {
      page:      [/app\/.*page\.[tj]sx?$/, /app\/.*route\.[tj]sx?$/],
      component: [/components\//, /app\/.*_components\//],
      layout:    [/app\/.*layout\.[tj]sx?$/],
      central:   [/app\/layout\.[tj]sx?$/, /app\/page\.[tj]sx?$/, /middleware\.[tj]sx?$/],
      data:      [/lib\//, /data\//, /app\/.*actions\.[tj]sx?$/],
      types:     [/types?\//, /interfaces?\//],
      config:    [/next\.config/, /tailwind\.config/, /tsconfig/],
    },
    entryFiles: ['app/layout.tsx', 'app/page.tsx', 'next.config.ts'],
    defaultDeps: {
      'next': '^14.1.0', 'react': '^18.2.0', 'react-dom': '^18.2.0',
      'lucide-react': '^0.344.0', 'clsx': '^2.1.0', 'tailwind-merge': '^2.2.1',
    },
    defaultDevDeps: {
      '@types/react': '^18.2.0', '@types/react-dom': '^18.2.0', '@types/node': '^20.0.0',
      'typescript': '^5.2.2', 'tailwindcss': '^3.4.0', 'autoprefixer': '^10.4.17', 'postcss': '^8.4.35',
    },
    configFiles: ['next.config.ts', 'tailwind.config.ts', 'tsconfig.json', 'postcss.config.js'],
    routerAddRouteHint: 'Criar arquivo app/nome-da-rota/page.tsx — em Next.js App Router, rota = arquivo. NÃO há registro manual.',
    reasonerHints: `
- ROTEAMENTO FILE-BASED: cada pasta em app/ vira uma rota. Criar app/dashboard/page.tsx = rota /dashboard
- NÃO existe react-router-dom, NÃO existe App.tsx com <Routes>
- Layout global: app/layout.tsx (Server Component)
- Páginas: app/[rota]/page.tsx — podem ser Server ou Client Components
- Client Components: adicionar "use client" no topo quando usar hooks ou eventos
- Server Actions: app/[rota]/actions.ts com "use server"
- API Routes: app/api/[rota]/route.ts
- Imagens: next/image, Links: next/link
- Estilização: Tailwind CSS`,
  },

  // ── Next.js Pages Router ─────────────────────────────────────────────────────
  'nextjs-pages-router': {
    id: 'nextjs-pages-router',
    label: 'Next.js Pages Router',
    language: 'typescript',
    fileExtensions: ['.tsx', '.ts'],
    routingStyle: 'file-based',
    patterns: {
      page:      [/pages\/[^_][^/]*\.[tj]sx?$/, /pages\/[^/]+\/index\.[tj]sx?$/],
      component: [/components\//],
      layout:    [/components\/[Ll]ayout/, /pages\/_app/],
      central:   [/pages\/_app\.[tj]sx?$/, /pages\/_document\.[tj]sx?$/],
      data:      [/lib\//, /utils\//, /data\//],
      types:     [/types?\//],
      config:    [/next\.config/, /tailwind\.config/, /tsconfig/],
    },
    entryFiles: ['pages/_app.tsx', 'pages/index.tsx', 'next.config.ts'],
    defaultDeps: {
      'next': '^14.1.0', 'react': '^18.2.0', 'react-dom': '^18.2.0',
      'lucide-react': '^0.344.0', 'clsx': '^2.1.0',
    },
    defaultDevDeps: {
      '@types/react': '^18.2.0', '@types/react-dom': '^18.2.0', '@types/node': '^20.0.0',
      'typescript': '^5.2.2', 'tailwindcss': '^3.4.0', 'autoprefixer': '^10.4.17', 'postcss': '^8.4.35',
    },
    configFiles: ['next.config.ts', 'tailwind.config.ts', 'tsconfig.json', 'postcss.config.js'],
    routerAddRouteHint: 'Criar arquivo pages/nome-da-rota.tsx — rota = arquivo na pasta pages/.',
    reasonerHints: `
- ROTEAMENTO FILE-BASED: pages/dashboard.tsx = rota /dashboard
- _app.tsx: wrapper global (equivalente ao App.tsx do React)
- _document.tsx: HTML shell
- getServerSideProps / getStaticProps para data fetching
- next/link para navegação, next/image para imagens`,
  },

  // ── Nuxt 3 ──────────────────────────────────────────────────────────────────
  'nuxt3': {
    id: 'nuxt3',
    label: 'Nuxt 3 (Vue 3)',
    language: 'typescript',
    fileExtensions: ['.vue', '.ts'],
    routingStyle: 'file-based',
    patterns: {
      page:      [/pages\/.*\.vue$/],
      component: [/components\/.*\.vue$/],
      layout:    [/layouts\/.*\.vue$/],
      central:   [/app\.vue$/, /nuxt\.config\.[tj]s$/],
      data:      [/stores?\//, /composables\//, /server\/api\//],
      types:     [/types?\//],
      config:    [/nuxt\.config/, /tailwind\.config/],
    },
    entryFiles: ['app.vue', 'nuxt.config.ts'],
    defaultDeps: {
      'nuxt': '^3.10.0',
      '@nuxtjs/tailwindcss': '^6.11.0',
      'lucide-vue-next': '^0.344.0',
    },
    defaultDevDeps: {},
    configFiles: ['nuxt.config.ts', 'tailwind.config.ts'],
    routerAddRouteHint: 'Criar arquivo pages/nome-da-rota.vue — rota = arquivo em pages/.',
    reasonerHints: `
- ROTEAMENTO FILE-BASED: pages/dashboard.vue = rota /dashboard
- Componentes: .vue com <template>, <script setup lang="ts">, <style>
- Composables em composables/ (equivalente a hooks do React)
- Stores: Pinia em stores/
- Auto-imports: componentes e composables são auto-importados
- API server: server/api/
- Layouts em layouts/ — definidos com definePageMeta({ layout: 'nome' })
- NuxtLink ao invés de <a>`,
  },

  // ── Vue 3 + Vite + Vue Router ────────────────────────────────────────────────
  'vue3-vite': {
    id: 'vue3-vite',
    label: 'Vue 3 + Vite + TypeScript',
    language: 'typescript',
    fileExtensions: ['.vue', '.ts'],
    routingStyle: 'manual',
    patterns: {
      page:      [/src\/(pages|views)\/.*\.vue$/],
      component: [/src\/components\/.*\.vue$/],
      layout:    [/src\/layouts?\/.*\.vue$/],
      central:   [/src\/App\.vue$/, /src\/main\.[tj]s$/, /src\/router\/index\.[tj]s$/],
      data:      [/src\/stores?\//, /src\/composables\//],
      types:     [/src\/types?\//],
      config:    [/vite\.config/, /tailwind\.config/],
    },
    entryFiles: ['src/main.ts', 'src/App.vue', 'src/router/index.ts'],
    defaultDeps: {
      'vue': '^3.4.0', 'vue-router': '^4.3.0', 'pinia': '^2.1.7',
      'lucide-vue-next': '^0.344.0', 'clsx': '^2.1.0',
    },
    defaultDevDeps: {
      '@vitejs/plugin-vue': '^5.0.4', 'typescript': '^5.2.2', 'vite': '^5.1.0',
      'tailwindcss': '^3.4.0', 'autoprefixer': '^10.4.17', 'postcss': '^8.4.35',
      'vue-tsc': '^1.8.27',
    },
    configFiles: ['vite.config.ts', 'tailwind.config.js', 'tsconfig.json', 'postcss.config.js'],
    routerFile: 'src/router/index.ts',
    routerImportPattern: /import\s+\w+\s+from\s+['"].*views/,
    routerAddRouteHint: 'Adicionar import e { path: "/rota", component: Pagina } no array routes[] em src/router/index.ts',
    reasonerHints: `
- Componentes: .vue com <template>, <script setup lang="ts">, <style scoped>
- Roteamento MANUAL: src/router/index.ts com createRouter + array routes[]
- Cada nova página DEVE ser registrada em src/router/index.ts
- Stores: Pinia (defineStore) em src/stores/
- Composables em src/composables/ (equivalente a hooks do React)
- RouterLink ao invés de <a>`,
  },

  // ── SvelteKit ────────────────────────────────────────────────────────────────
  'sveltekit': {
    id: 'sveltekit',
    label: 'SvelteKit',
    language: 'typescript',
    fileExtensions: ['.svelte', '.ts'],
    routingStyle: 'file-based',
    patterns: {
      page:      [/src\/routes\/.*\+page\.svelte$/],
      component: [/src\/lib\/components\/.*\.svelte$/],
      layout:    [/src\/routes\/.*\+layout\.svelte$/],
      central:   [/src\/routes\/\+layout\.svelte$/, /src\/routes\/\+page\.svelte$/],
      data:      [/src\/lib\/stores\//, /src\/lib\/server\//],
      types:     [/src\/lib\/types\//],
      config:    [/svelte\.config/, /tailwind\.config/, /vite\.config/],
    },
    entryFiles: ['src/routes/+layout.svelte', 'src/routes/+page.svelte', 'svelte.config.js'],
    defaultDeps: {
      '@sveltejs/kit': '^2.0.0',
      'lucide-svelte': '^0.344.0',
      'clsx': '^2.1.0',
    },
    defaultDevDeps: {
      '@sveltejs/adapter-auto': '^3.0.0', 'svelte': '^4.2.7', 'svelte-check': '^3.6.0',
      'typescript': '^5.2.2', 'tslib': '^2.4.1', 'vite': '^5.1.0',
      'tailwindcss': '^3.4.0', 'autoprefixer': '^10.4.17', 'postcss': '^8.4.35',
    },
    configFiles: ['svelte.config.js', 'vite.config.ts', 'tailwind.config.js', 'tsconfig.json'],
    routerAddRouteHint: 'Criar arquivo src/routes/nome-da-rota/+page.svelte — rota = pasta em src/routes/.',
    reasonerHints: `
- ROTEAMENTO FILE-BASED: src/routes/dashboard/+page.svelte = rota /dashboard
- Layouts: +layout.svelte em cada nível de pasta
- Load functions: +page.ts (client) ou +page.server.ts (server)
- Componentes reutilizáveis: src/lib/components/
- Stores: src/lib/stores/ usando writable/readable do svelte/store
- Formulários: SvelteKit form actions em +page.server.ts
- $lib: alias para src/lib/`,
  },

  // ── Svelte + Vite (sem SvelteKit) ───────────────────────────────────────────
  'svelte-vite': {
    id: 'svelte-vite',
    label: 'Svelte + Vite',
    language: 'typescript',
    fileExtensions: ['.svelte', '.ts'],
    routingStyle: 'none',
    patterns: {
      page:      [/src\/pages\/.*\.svelte$/],
      component: [/src\/components\/.*\.svelte$/],
      layout:    [/src\/layouts?\/.*\.svelte$/],
      central:   [/src\/App\.svelte$/, /src\/main\.[tj]s$/],
      data:      [/src\/stores?\//],
      types:     [/src\/types?\//],
      config:    [/vite\.config/, /svelte\.config/, /tailwind\.config/],
    },
    entryFiles: ['src/main.ts', 'src/App.svelte'],
    defaultDeps: { 'clsx': '^2.1.0' },
    defaultDevDeps: {
      '@sveltejs/vite-plugin-svelte': '^3.0.2', 'svelte': '^4.2.7',
      'svelte-check': '^3.6.0', 'typescript': '^5.2.2', 'vite': '^5.1.0',
      'tailwindcss': '^3.4.0', 'autoprefixer': '^10.4.17', 'postcss': '^8.4.35',
    },
    configFiles: ['vite.config.ts', 'svelte.config.js', 'tailwind.config.js', 'tsconfig.json'],
    routerAddRouteHint: 'Svelte + Vite sem router. Usar condicional {#if currentPage === "dashboard"} em App.svelte.',
    reasonerHints: `
- Componentes .svelte com <script lang="ts">, markup, <style>
- Sem router built-in — usar variável de estado para SPA simples
- Stores: writable/readable do svelte/store em src/stores/
- Reatividade: $: declarations`,
  },

  // ── Angular 17+ (Standalone) ─────────────────────────────────────────────────
  'angular': {
    id: 'angular',
    label: 'Angular 17+ Standalone',
    language: 'typescript',
    fileExtensions: ['.ts', '.html', '.scss'],
    routingStyle: 'decorator',
    patterns: {
      page:      [/src\/app\/pages\//, /src\/app\/features\//],
      component: [/src\/app\/components\//, /src\/app\/shared\//],
      layout:    [/src\/app\/layouts?\//],
      central:   [/src\/app\/app\.routes\.ts$/, /src\/app\/app\.config\.ts$/, /src\/main\.ts$/],
      data:      [/src\/app\/services\//, /src\/app\/store\//],
      types:     [/src\/app\/models\//, /src\/app\/interfaces\//],
      config:    [/angular\.json$/, /tailwind\.config/, /tsconfig/],
    },
    entryFiles: ['src/main.ts', 'src/app/app.routes.ts', 'src/app/app.config.ts'],
    defaultDeps: {
      '@angular/core': '^17.2.0', '@angular/common': '^17.2.0',
      '@angular/forms': '^17.2.0', '@angular/router': '^17.2.0',
      '@angular/platform-browser': '^17.2.0',
      'rxjs': '^7.8.0', 'tslib': '^2.3.0',
      'lucide-angular': '^0.344.0',
    },
    defaultDevDeps: {
      '@angular/cli': '^17.2.0', '@angular/compiler-cli': '^17.2.0',
      '@types/node': '^18.18.0', 'typescript': '~5.3.2',
      'tailwindcss': '^3.4.0', 'autoprefixer': '^10.4.17', 'postcss': '^8.4.35',
    },
    configFiles: ['angular.json', 'tsconfig.json', 'tsconfig.app.json', 'tailwind.config.js'],
    routerFile: 'src/app/app.routes.ts',
    routerAddRouteHint: 'Adicionar { path: "rota", component: PaginaComponent } no array Routes em app.routes.ts. Componente deve ter standalone: true.',
    reasonerHints: `
- Componentes Standalone (Angular 17+): @Component({ standalone: true, imports: [...] })
- Roteamento em app.routes.ts: export const routes: Routes = [...]
- Injeção de dependência: inject() em vez de constructor
- Signals: signal(), computed(), effect() para reatividade
- Services: @Injectable({ providedIn: 'root' })
- Pipes e Directives: standalone também
- Templates: [ngClass], (click), *ngIf, *ngFor (ou @if, @for com nova sintaxe)`,
  },

  // ── Remix ────────────────────────────────────────────────────────────────────
  'remix': {
    id: 'remix',
    label: 'Remix',
    language: 'typescript',
    fileExtensions: ['.tsx', '.ts'],
    routingStyle: 'file-based',
    patterns: {
      page:      [/app\/routes\/.*\.[tj]sx?$/],
      component: [/app\/components\//],
      layout:    [/app\/root\.[tj]sx?$/, /app\/routes\/_layout\.[tj]sx?$/],
      central:   [/app\/root\.[tj]sx?$/, /app\/entry\.(client|server)\.[tj]sx?$/],
      data:      [/app\/models\//, /app\/services\//],
      types:     [/app\/types?\//],
      config:    [/remix\.config/, /vite\.config/, /tailwind\.config/],
    },
    entryFiles: ['app/root.tsx', 'app/routes/_index.tsx', 'vite.config.ts'],
    defaultDeps: {
      '@remix-run/node': '^2.7.0', '@remix-run/react': '^2.7.0',
      '@remix-run/serve': '^2.7.0', 'react': '^18.2.0', 'react-dom': '^18.2.0',
      'isbot': '^4.4.0', 'lucide-react': '^0.344.0', 'clsx': '^2.1.0',
    },
    defaultDevDeps: {
      '@remix-run/dev': '^2.7.0', '@types/react': '^18.2.0', '@types/react-dom': '^18.2.0',
      'typescript': '^5.2.2', 'vite': '^5.1.0',
      'tailwindcss': '^3.4.0', 'autoprefixer': '^10.4.17', 'postcss': '^8.4.35',
    },
    configFiles: ['vite.config.ts', 'tailwind.config.ts', 'tsconfig.json'],
    routerAddRouteHint: 'Criar arquivo app/routes/nome-da-rota.tsx — rota = arquivo em app/routes/. _index.tsx = rota raiz.',
    reasonerHints: `
- FILE-BASED routing: app/routes/dashboard.tsx = /dashboard
- Loader: export async function loader({ request }) {} — data fetching server-side
- Action: export async function action({ request }) {} — mutations server-side
- Links: <Link to="/rota"> do @remix-run/react
- root.tsx: shell HTML global com <Outlet/>
- Nested routes: app/routes/dashboard._index.tsx, app/routes/dashboard.settings.tsx`,
  },

  // ── Astro ────────────────────────────────────────────────────────────────────
  'astro': {
    id: 'astro',
    label: 'Astro',
    language: 'typescript',
    fileExtensions: ['.astro', '.ts', '.tsx'],
    routingStyle: 'file-based',
    patterns: {
      page:      [/src\/pages\/.*\.astro$/, /src\/pages\/.*\.[tj]sx?$/],
      component: [/src\/components\//],
      layout:    [/src\/layouts\//],
      central:   [/src\/layouts\/.*Layout\.astro$/, /astro\.config\.[tj]s$/],
      data:      [/src\/content\//, /src\/data\//],
      types:     [/src\/types?\//],
      config:    [/astro\.config/, /tailwind\.config/, /tsconfig/],
    },
    entryFiles: ['src/pages/index.astro', 'src/layouts/Layout.astro', 'astro.config.mjs'],
    defaultDeps: { 'astro': '^4.4.0' },
    defaultDevDeps: {
      '@astrojs/tailwind': '^5.1.0', '@astrojs/react': '^3.0.10',
      'tailwindcss': '^3.4.0',
      'react': '^18.2.0', 'react-dom': '^18.2.0',
      '@types/react': '^18.2.0',
    },
    configFiles: ['astro.config.mjs', 'tailwind.config.mjs', 'tsconfig.json'],
    routerAddRouteHint: 'Criar arquivo src/pages/nome-da-rota.astro — rota = arquivo em src/pages/.',
    reasonerHints: `
- FILE-BASED routing: src/pages/about.astro = /about
- Layouts: src/layouts/Layout.astro com <slot/>
- Componentes .astro: frontmatter entre ---, depois HTML
- Pode usar React/Vue/Svelte como componentes "ilha" (client:load, client:visible)
- Content Collections: src/content/ para blog/docs com schema Zod
- Static por padrão, SSR com output: 'server' em astro.config.mjs`,
  },

  // ── Vanilla TypeScript + Vite ────────────────────────────────────────────────
  'vanilla-ts': {
    id: 'vanilla-ts',
    label: 'Vanilla TypeScript + Vite',
    language: 'typescript',
    fileExtensions: ['.ts'],
    routingStyle: 'none',
    patterns: {
      page:      [/src\/pages\//],
      component: [/src\/components\//],
      layout:    [/src\/layouts?\//],
      central:   [/src\/main\.[tj]s$/, /src\/app\.[tj]s$/],
      data:      [/src\/data\//, /src\/store\//],
      types:     [/src\/types?\//],
      config:    [/vite\.config/, /tsconfig/],
    },
    entryFiles: ['src/main.ts', 'index.html'],
    defaultDeps: {},
    defaultDevDeps: {
      'typescript': '^5.2.2', 'vite': '^5.1.0',
    },
    configFiles: ['vite.config.ts', 'tsconfig.json'],
    routerAddRouteHint: 'Vanilla TS sem router. Usar hash routing manual ou manipulação de DOM direto.',
    reasonerHints: `
- Sem framework — TypeScript puro
- DOM manipulation: document.querySelector, addEventListener
- Módulos ES: import/export nativos
- Sem JSX — criar elementos com document.createElement ou template strings
- State: classes TypeScript ou módulo singleton`,
  },

  // ── Vanilla JavaScript + Vite ────────────────────────────────────────────────
  'vanilla-js': {
    id: 'vanilla-js',
    label: 'Vanilla JavaScript + Vite',
    language: 'javascript',
    fileExtensions: ['.js'],
    routingStyle: 'none',
    patterns: {
      page:      [/src\/pages\//],
      component: [/src\/components\//],
      layout:    [/src\/layouts?\//],
      central:   [/src\/main\.js$/, /src\/app\.js$/],
      data:      [/src\/data\//],
      types:     [],
      config:    [/vite\.config/],
    },
    entryFiles: ['src/main.js', 'index.html'],
    defaultDeps: {},
    defaultDevDeps: { 'vite': '^5.1.0' },
    configFiles: ['vite.config.js'],
    routerAddRouteHint: 'Vanilla JS sem router. Usar hash routing ou SPA manual.',
    reasonerHints: `
- JavaScript puro sem TypeScript e sem framework
- DOM manipulation nativa
- Módulos ES nativos`,
  },
}

// ─── Detector automático de stack ─────────────────────────────────────────────

export function detectStack(files: Record<string, string>): StackProfile {
  const paths = Object.keys(files);
  const pkgRaw = files['package.json'] || '';

  let pkg: Record<string, any> = {};
  try { pkg = JSON.parse(pkgRaw); } catch {}
  const allDeps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };

  // Checagens em ordem de especificidade (mais específico primeiro)

  // SvelteKit
  if ('@sveltejs/kit' in allDeps || paths.some(p => p === 'svelte.config.js' || p.includes('src/routes/+page'))) {
    return STACK_PROFILES['sveltekit'];
  }

  // Svelte sem kit
  if (paths.some(p => p.endsWith('.svelte')) && !('@sveltejs/kit' in allDeps)) {
    return STACK_PROFILES['svelte-vite'];
  }

  // Astro
  if ('astro' in allDeps || paths.some(p => p.endsWith('.astro') || p === 'astro.config.mjs')) {
    return STACK_PROFILES['astro'];
  }

  // Remix
  if ('@remix-run/react' in allDeps || '@remix-run/node' in allDeps) {
    return STACK_PROFILES['remix'];
  }

  // Next.js
  if ('next' in allDeps) {
    // App Router: tem pasta app/ com layout.tsx
    if (paths.some(p => /^app\/layout\.[tj]sx?$/.test(p)) || paths.some(p => p.startsWith('app/'))) {
      return STACK_PROFILES['nextjs-app-router'];
    }
    // Pages Router: tem pasta pages/
    return STACK_PROFILES['nextjs-pages-router'];
  }

  // Angular
  if ('@angular/core' in allDeps || paths.some(p => p === 'angular.json')) {
    return STACK_PROFILES['angular'];
  }

  // Nuxt
  if ('nuxt' in allDeps || paths.some(p => p === 'nuxt.config.ts' || p === 'nuxt.config.js')) {
    return STACK_PROFILES['nuxt3'];
  }

  // Vue 3 sem Nuxt
  if ('vue' in allDeps || paths.some(p => p.endsWith('.vue'))) {
    return STACK_PROFILES['vue3-vite'];
  }

  // Vanilla (sem framework)
  const hasReact = 'react' in allDeps;
  if (!hasReact) {
    // Checa se tem TypeScript
    const hasTS = 'typescript' in allDeps || paths.some(p => p.endsWith('.ts'));
    return hasTS ? STACK_PROFILES['vanilla-ts'] : STACK_PROFILES['vanilla-js'];
  }

  // React com Vite — checa se tem TypeScript
  const hasTS = paths.some(p => p.endsWith('.tsx') || p === 'tsconfig.json') || 'typescript' in allDeps;
  return hasTS ? STACK_PROFILES['react-vite-ts'] : STACK_PROFILES['react-vite-js'];
}

/** Detecta stack a partir de uma mensagem do usuário (para projetos novos sem arquivos) */
export function detectStackFromMessage(message: string): StackProfile {
  const msg = message.toLowerCase();

  if (/svelte\s?kit/i.test(msg)) return STACK_PROFILES['sveltekit'];
  if (/svelte/i.test(msg)) return STACK_PROFILES['svelte-vite'];
  if (/astro/i.test(msg)) return STACK_PROFILES['astro'];
  if (/remix/i.test(msg)) return STACK_PROFILES['remix'];
  if (/next[\s.-]?js|nextjs|next\s*14|next\s*app\s*router/i.test(msg)) {
    return /pages\s*router/i.test(msg)
      ? STACK_PROFILES['nextjs-pages-router']
      : STACK_PROFILES['nextjs-app-router'];
  }
  if (/angular/i.test(msg)) return STACK_PROFILES['angular'];
  if (/nuxt/i.test(msg)) return STACK_PROFILES['nuxt3'];
  if (/vue/i.test(msg)) return STACK_PROFILES['vue3-vite'];
  if (/vanilla\s*(js|javascript)/i.test(msg)) return STACK_PROFILES['vanilla-js'];
  if (/vanilla\s*(ts|typescript)/i.test(msg)) return STACK_PROFILES['vanilla-ts'];

  // Default: React + Vite + TS
  return STACK_PROFILES['react-vite-ts'];
}
