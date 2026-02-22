interface Session {
  id: string
  createdAt: string
}

const SESSION_KEY = 'ide-nocode-session'

export function getSession(): Session {
  try {
    const stored = sessionStorage.getItem(SESSION_KEY)
    if (stored) return JSON.parse(stored)
  } catch {}

  const session: Session = {
    id: crypto.randomUUID(), // nativo do browser, sem dependência externa
    createdAt: new Date().toISOString(),
  }

  try {
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(session))
  } catch {}

  return session
}

export function clearSession(): void {
  sessionStorage.removeItem(SESSION_KEY)
}
