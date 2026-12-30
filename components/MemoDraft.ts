const MEMO_DRAFT_STORAGE_KEY = 'baby-feed:add-record-memo-draft'

interface MemoDraft {
  title: string
  content: string
  scheduledAt: string
}

function readDrafts(storage: Storage): (MemoDraft & { babyId: string })[] {
  const raw = storage.getItem(MEMO_DRAFT_STORAGE_KEY)
  if (!raw) return []
  try {
    const drafts = JSON.parse(raw)
    return Array.isArray(drafts) ? drafts.filter(draft => typeof draft?.babyId === 'string') : []
  } catch {
    return []
  }
}

export function readMemoDraft(storage: Storage, babyId: string) {
  return readDrafts(storage).find(entry => entry.babyId === babyId)
}

export function storeMemoDraft(storage: Storage, babyId: string, draft?: MemoDraft) {
  const previous = readDrafts(storage)
  const drafts = previous.filter(entry => entry.babyId !== babyId)
  if (!draft && drafts.length === previous.length) return
  if (draft) drafts.push({ ...draft, babyId })
  if (drafts.length) storage.setItem(MEMO_DRAFT_STORAGE_KEY, JSON.stringify(drafts))
  else storage.removeItem(MEMO_DRAFT_STORAGE_KEY)
}
