# 🏆 Upgrade Agêntico v2 — Arquitetura Híbrida Reasoner + Chat

## A Combinação Campeã

```
deepseek-reasoner  → PLANEJA  (pensa profundo, arquiteta tudo)
deepseek-chat      → EXECUTA  (tool calling, cria arquivos, corrige erros)
```

## Fluxo completo

```
Usuário: "crie um CRM"

FASE 1A — Reasoner (blueprint)
  ├── Pensa profundo sobre o produto
  ├── Define páginas, layout, cores, features
  └── → AppBlueprint { pages: [...], colorPalette: "violet", ... }

FASE 1B — Reasoner (plano de execução)
  ├── Pensa na ordem correta de dependências
  ├── Lista TODOS os arquivos com imports/exports de cada um
  └── → ExecutionPlan [
        { order: 1, path: "package.json", exports: [], dependsOn: [] },
        { order: 2, path: "src/types/index.ts", exports: ["User","Deal"], dependsOn: [] },
        { order: 3, path: "src/data/users.ts", imports: ["User from ../types"], ... },
        { order: 4, path: "src/components/Sidebar.tsx", ... },
        ... (20+ arquivos)
        { order: 22, path: "src/App.tsx", dependsOn: ["tudo acima"] }
      ]

FASE 2 — Chat + Tools (loop agêntico)
  Loop até finish():
  ├── write_file("package.json", ...) ✓
  ├── run_command("npm install") ✓
  ├── write_file("src/types/index.ts", ...) ✓
  ├── write_file("src/data/users.ts", ...) ✓
  ├── read_file("src/types/index.ts")  ← verifica exports antes de usar
  ├── write_file("src/components/Sidebar.tsx", ...) ✓
  ├── ... (segue o plano do Reasoner)
  ├── write_file("src/App.tsx", ...) ✓
  └── finish("CRM completo com 8 páginas criado!") ✓
```

## Por que isso resolve os erros de import

O Reasoner calcula a ordem de dependências **antes** de qualquer arquivo ser criado.
O Chat executa nessa ordem e usa `read_file` para confirmar exports quando necessário.
Resultado: zero imports quebrados.

## Arquivos para substituir/criar

| Arquivo | Ação |
|---|---|
| `server/src/services/agents/agenticFullAppAgent.ts` | **Criar** (novo) |
| `server/src/services/agents/orchestrator.ts` | **Substituir** |
| `server/src/routes/agents.ts` | **Substituir** |
| `client/src/agents/agentClient.ts` | **Substituir** |
| `client/src/components/AgentStatus/AgentToolCallCard.tsx` | **Criar** (novo) |
| `client/src/hooks/useAgentCommands.ts` | **Criar** (novo) |

## Novos eventos SSE

| Evento | Payload |
|---|---|
| `execution_plan` | `{ plan: ExecutionPlan }` — plano completo do Reasoner |
| `tool_call` | `{ id, tool, label, path?, status }` — cada ação do Chat |
| `run_command` | `{ command }` — executa no WebContainer |

## Integração no Chat.tsx

```tsx
import { AgentToolCallList } from '../components/AgentStatus/AgentToolCallCard'
import { useAgentCommands } from '../hooks/useAgentCommands'

const { queueCommand } = useAgentCommands()
const [toolEvents, setToolEvents] = useState<ToolCallEvent[]>([])
const [fileContents, setFileContents] = useState<Record<string, string>>({})

// callbacks do agentClient:
onToolCall: (event) => setToolEvents(prev => {
  const idx = prev.findIndex(e => e.id === event.id)
  if (idx >= 0) { const u = [...prev]; u[idx] = event; return u; }
  return [...prev, event]
}),
onRunCommand: queueCommand,
onFileChange: (change) => {
  if (change.content) setFileContents(p => ({ ...p, [change.path]: change.content! }))
  // ... resto do handler existente
},
onExecutionPlan: (plan) => console.log('Plano do Reasoner:', plan),

// No JSX:
<AgentToolCallList events={toolEvents} fileContents={fileContents} />
```

## Custo aproximado por app

| Fase | Modelo | Tokens estimados |
|---|---|---|
| Blueprint | deepseek-reasoner | ~2k |
| Plano de execução | deepseek-reasoner | ~5k |
| Execução (20 arquivos) | deepseek-chat | ~60k |

O Chat é muito mais barato que o Reasoner, então o custo total é razoável.
