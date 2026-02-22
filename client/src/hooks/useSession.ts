import { useMemo } from 'react'
import { getSession } from '../core/session'

export function useSession() {
  const session = useMemo(() => getSession(), [])
  return session
}
