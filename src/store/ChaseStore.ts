import { create } from 'zustand'
import { isLive, type Chase } from '@/utils/chase/state'

const HISTORY_LIMIT = 50
const historyKey = (account: string) => `ashdex.chaseHistory.${account.toLowerCase()}`

const readHistory = (account: string): Chase[] => {
  try {
    const raw = localStorage.getItem(historyKey(account))
    const parsed = raw ? (JSON.parse(raw) as Chase[]) : []
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

const writeHistory = (account: string, chases: Chase[]) => {
  try {
    localStorage.setItem(historyKey(account), JSON.stringify(chases.slice(0, HISTORY_LIMIT)))
  } catch {
    // Storage full or blocked: history is a convenience, not critical.
  }
}

type ChaseState = {
  /** Chases started in this tab (live ones run here; they can't outlive the tab). */
  chases: Chase[]
  /** Finished chases for the account, newest first (persisted per account). */
  history: Chase[]
  loadHistory: (account: string) => void
  add: (chase: Chase) => void
  update: (id: string, fn: (c: Chase) => Chase) => void
}

export const useChaseStore = create<ChaseState>((set, get) => ({
  chases: [],
  history: [],
  loadHistory: (account) => set({ history: readHistory(account) }),
  add: (chase) => set((s) => ({ chases: [chase, ...s.chases] })),
  update: (id, fn) => {
    const before = get().chases.find((c) => c.id === id)
    if (!before) return
    const after = fn(before)
    if (after === before) return
    set((s) => ({ chases: s.chases.map((c) => (c.id === id ? after : c)) }))
    // Move to history the moment it finishes.
    if (isLive(before) && !isLive(after)) {
      const history = [after, ...readHistory(after.account).filter((h) => h.id !== after.id)]
      writeHistory(after.account, history)
      set({ history })
    }
  }
}))

export const liveChases = () => useChaseStore.getState().chases.filter(isLive)
