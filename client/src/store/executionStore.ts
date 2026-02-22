import { create } from 'zustand'
import { executionMachine, ExecutionState, ExecutionContext, STATE_PERMISSIONS } from '../core/executionStateMachine'

interface ExecutionStore {
  state: ExecutionState
  context: ExecutionContext
  permissions: typeof STATE_PERMISSIONS[ExecutionState]

  // Driven by the state machine — do not call directly outside of useAI
  _sync: (ctx: ExecutionContext) => void
}

export const useExecutionStore = create<ExecutionStore>((set) => {
  // Subscribe to the singleton state machine
  executionMachine.subscribe((ctx) => {
    set({
      state: ctx.state,
      context: ctx,
      permissions: STATE_PERMISSIONS[ctx.state],
    })
  })

  return {
    state: executionMachine.state,
    context: executionMachine.context,
    permissions: executionMachine.permissions,
    _sync: (ctx) => set({
      state: ctx.state,
      context: ctx,
      permissions: STATE_PERMISSIONS[ctx.state],
    }),
  }
})

// Convenience selector hooks
export const useIsBuilding = () =>
  useExecutionStore(s => !['IDLE', 'DONE', 'ERROR'].includes(s.state))

export const useCanAcceptInput = () =>
  useExecutionStore(s => s.permissions.acceptInput)

export const useExecutionState = () =>
  useExecutionStore(s => s.state)

export const useComplexity = () =>
  useExecutionStore(s => s.context.complexity)

export const useExecutionMode = () =>
  useExecutionStore(s => s.context.mode)
