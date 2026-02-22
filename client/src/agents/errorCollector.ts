// errorCollector.ts
import { eventBus, IDE_EVENTS } from '../core/eventBus'

const collected: string[] = []

eventBus.on(IDE_EVENTS.ERROR_DETECTED, ({ error }: { error: string }) => {
  collected.push(error)
  if (collected.length > 50) collected.shift()
})

export function getCollectedErrors(): string[] {
  return [...collected]
}

export function clearErrors(): void {
  collected.length = 0
}
