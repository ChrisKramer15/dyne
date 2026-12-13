import { createHash } from 'node:crypto'
import { readFile, rename, writeFile } from 'node:fs/promises'

export const CHECKPOINT_FILE = '.player-loader-checkpoint.json'

export interface CheckpointData {
  /** Hash of the options that affect the result of a run. */
  optionsHash: string
  completedIds: number[]
}

/** Where checkpoint data lives. Injected so the orchestrator never touches the file system. */
export interface CheckpointStorage {
  read(): Promise<CheckpointData | null>
  write(data: CheckpointData): Promise<void>
}

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`)
    return `{${entries.join(',')}}`
  }
  return JSON.stringify(value) ?? 'null'
}

/** Key order and undefined values do not change the hash. Array order does. */
export function computeOptionsHash(input: Record<string, unknown>): string {
  return createHash('sha256').update(stableStringify(input)).digest('hex')
}

/** Completed ids that may be skipped: all of them when the hash matches, none otherwise. */
export function resumableIds(data: CheckpointData | null, optionsHash: string): Set<number> {
  if (data === null || data.optionsHash !== optionsHash) return new Set()
  return new Set(data.completedIds)
}

export interface CheckpointTracker {
  /** Ids to skip in this run. Empty unless resuming with a matching hash. */
  readonly skip: ReadonlySet<number>
  /** True when resuming found a checkpoint with a different options hash, which is ignored. */
  readonly mismatch: boolean
  markCompleted(id: number): Promise<void>
  /** Persists every id marked so far. */
  flush(): Promise<void>
}

/**
 * Opens the checkpoint for a run. Without `resume`, or when the hash differs,
 * the run starts from an empty set and the next flush replaces the stored data.
 */
export async function openCheckpoint(
  storage: CheckpointStorage,
  optionsHash: string,
  resume: boolean,
  flushEvery = 50,
): Promise<CheckpointTracker> {
  const existing = resume ? await storage.read() : null
  const skip = resumableIds(existing, optionsHash)
  const mismatch = resume && existing !== null && existing.optionsHash !== optionsHash
  const completed = new Set(skip)
  let sinceFlush = 0
  let chain: Promise<void> = Promise.resolve()

  function flush(): Promise<void> {
    sinceFlush = 0
    const snapshot: CheckpointData = {
      optionsHash,
      completedIds: [...completed].sort((a, b) => a - b),
    }
    chain = chain.then(() => storage.write(snapshot))
    return chain
  }

  return {
    skip,
    mismatch,
    async markCompleted(id) {
      completed.add(id)
      sinceFlush++
      if (sinceFlush >= flushEvery) await flush()
    },
    flush,
  }
}

function isCheckpointData(value: unknown): value is CheckpointData {
  if (value === null || typeof value !== 'object') return false
  const v = value as Record<string, unknown>
  return (
    typeof v.optionsHash === 'string' &&
    Array.isArray(v.completedIds) &&
    v.completedIds.every((n) => typeof n === 'number')
  )
}

/** JSON file storage. A missing or malformed file reads as no checkpoint. Writes go through a temp file. */
export function createFileCheckpointStorage(path: string = CHECKPOINT_FILE): CheckpointStorage {
  return {
    async read() {
      let text: string
      try {
        text = await readFile(path, 'utf8')
      } catch (e) {
        if ((e as { code?: string }).code === 'ENOENT') return null
        throw e
      }
      try {
        const parsed: unknown = JSON.parse(text)
        return isCheckpointData(parsed) ? parsed : null
      } catch {
        return null
      }
    },
    async write(data) {
      const tmp = `${path}.tmp`
      await writeFile(tmp, JSON.stringify(data), 'utf8')
      await rename(tmp, path)
    },
  }
}
