// intentClassifier.ts
// NOTE: Classification happens 100% server-side via LLM (promptBuilder.buildIntentClassifierPrompt).
// This file only exports the Intent type for use across the client.
export type Intent =
  | 'full_app'
  | 'build_feature'
  | 'fix_bug'
  | 'improve_ui'
  | 'refactor'
  | 'explain'
  | 'suggest_next'
  | 'chat'
  | 'general'
