import { useIdeStore } from '../store/ideStore'
import { getSession } from './session'
import { webcontainerManager } from '../webcontainer/webcontainerManager'

let booted = false

export async function boot(): Promise<boolean> {
  if (booted) return webcontainerManager.isReady
  booted = true

  const session = getSession()
  console.log('[Boot] Session:', session.id)

  let wcReady = false
  try {
    await webcontainerManager.init()
    wcReady = true
    console.log('[Boot] WebContainer ready ✓')
  } catch (err) {
    console.warn('[Boot] WebContainer unavailable:', (err as Error).message)
    console.warn('[Boot] Preview will not work automatically. Requires Cross-Origin-Isolation headers.')
  }

  useIdeStore.getState().setStatus('ready')
  return wcReady
}
