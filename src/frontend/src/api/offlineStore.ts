import { openDB, type IDBPDatabase } from 'idb'

export interface Draft<T = unknown> {
  id: string
  partition: string
  value: T
  updated_at: string
}

export type MutationStatus = 'pending' | 'failed' | 'blocked'

export interface PendingMutation {
  id: string
  partition: string
  person_pk: string
  athlete_pk: string
  method: string
  url: string
  data: unknown
  fingerprint: string
  created_at: string
  updated_at: string
  status: MutationStatus
  error?: string
  lease_token?: string
  lease_until?: string
}

export interface OfflineStore {
  getDraft<T>(id: string): Promise<Draft<T> | undefined>
  putDraft<T>(draft: Draft<T>): Promise<void>
  deleteDraft(id: string): Promise<void>
  deleteDraftIfMatch<T>(id: string, matches: (current: Draft<T>) => boolean): Promise<boolean>
  listMutations(partition: string): Promise<PendingMutation[]>
  mutatePartition<T>(
    partition: string,
    fn: (records: PendingMutation[]) => { put?: PendingMutation[]; deleteIds?: string[]; result: T },
  ): Promise<T>
  updateMutation<T>(
    id: string,
    fn: (current: PendingMutation | undefined) => { next?: PendingMutation | null; result: T },
  ): Promise<T>
  deleteMutation(id: string): Promise<void>
}

export function createIndexedDbOfflineStore(name = 'pl-offline', version = 1): OfflineStore {
  let database: Promise<IDBPDatabase> | undefined
  function db(): Promise<IDBPDatabase> {
    if (!database) {
      database = openDB(name, version, {
        upgrade(instance) {
          if (!instance.objectStoreNames.contains('drafts')) {
            const drafts = instance.createObjectStore('drafts', { keyPath: 'id' })
            drafts.createIndex('byPartition', 'partition')
          }
          if (!instance.objectStoreNames.contains('mutations')) {
            const mutations = instance.createObjectStore('mutations', { keyPath: 'id' })
            mutations.createIndex('byPartition', 'partition')
          }
        },
      })
    }
    return database
  }

  return {
    async getDraft<T>(id: string) {
      return (await db()).get('drafts', id)
    },
    async putDraft<T>(draft: Draft<T>) {
      await (await db()).put('drafts', draft)
    },
    async deleteDraft(id: string) {
      await (await db()).delete('drafts', id)
    },
    async deleteDraftIfMatch<T>(id: string, matches: (current: Draft<T>) => boolean) {
      const transaction = (await db()).transaction('drafts', 'readwrite')
      const current = await transaction.store.get(id) as Draft<T> | undefined
      if (!current || !matches(current)) {
        await transaction.done
        return false
      }
      await transaction.store.delete(id)
      await transaction.done
      return true
    },
    async listMutations(partition: string) {
      return (await db()).getAllFromIndex('mutations', 'byPartition', partition)
    },
    async mutatePartition<T>(
      partition: string,
      fn: (records: PendingMutation[]) => { put?: PendingMutation[]; deleteIds?: string[]; result: T },
    ) {
      const transaction = (await db()).transaction('mutations', 'readwrite')
      const records = await transaction.store.index('byPartition').getAll(partition) as PendingMutation[]
      const { put = [], deleteIds = [], result } = fn(records)
      for (const record of put) {
        await transaction.store.put(record)
      }
      for (const id of deleteIds) {
        await transaction.store.delete(id)
      }
      await transaction.done
      return result
    },
    async updateMutation<T>(
      id: string,
      fn: (current: PendingMutation | undefined) => { next?: PendingMutation | null; result: T },
    ) {
      const transaction = (await db()).transaction('mutations', 'readwrite')
      const current = await transaction.store.get(id) as PendingMutation | undefined
      const { next, result } = fn(current)
      if (next === null) {
        await transaction.store.delete(id)
      } else if (next !== undefined) {
        await transaction.store.put(next)
      }
      await transaction.done
      return result
    },
    async deleteMutation(id: string) {
      await (await db()).delete('mutations', id)
    },
  }
}

export function createMemoryOfflineStore(): OfflineStore {
  const drafts = new Map<string, Draft<unknown>>()
  const mutations = new Map<string, PendingMutation>()
  let chain: Promise<unknown> = Promise.resolve()

  function serialized<T>(task: () => T): Promise<T> {
    const run = chain.then(task, task)
    chain = run.then(() => undefined, () => undefined)
    return run
  }

  return {
    async getDraft<T>(id: string) {
      const draft = drafts.get(id) as Draft<T> | undefined
      return draft ? structuredClone(draft) : undefined
    },
    async putDraft<T>(draft: Draft<T>) {
      drafts.set(draft.id, structuredClone(draft))
    },
    async deleteDraft(id: string) {
      drafts.delete(id)
    },
    deleteDraftIfMatch<T>(id: string, matches: (current: Draft<T>) => boolean) {
      return serialized(() => {
        const current = drafts.get(id) as Draft<T> | undefined
        if (!current || !matches(structuredClone(current))) return false
        drafts.delete(id)
        return true
      })
    },
    listMutations(partition: string) {
      return serialized(() =>
        Array.from(mutations.values())
          .filter((record) => record.partition === partition)
          .map((record) => structuredClone(record)),
      )
    },
    mutatePartition<T>(
      partition: string,
      fn: (records: PendingMutation[]) => { put?: PendingMutation[]; deleteIds?: string[]; result: T },
    ) {
      return serialized(() => {
        const records = Array.from(mutations.values())
          .filter((record) => record.partition === partition)
          .map((record) => structuredClone(record))
        const { put = [], deleteIds = [], result } = fn(records)
        for (const record of put) {
          mutations.set(record.id, structuredClone(record))
        }
        for (const id of deleteIds) {
          mutations.delete(id)
        }
        return result
      })
    },
    updateMutation<T>(
      id: string,
      fn: (current: PendingMutation | undefined) => { next?: PendingMutation | null; result: T },
    ) {
      return serialized(() => {
        const current = mutations.get(id)
        const { next, result } = fn(current ? structuredClone(current) : undefined)
        if (next === null) {
          mutations.delete(id)
        } else if (next !== undefined) {
          mutations.set(next.id, structuredClone(next))
        }
        return result
      })
    },
    deleteMutation(id: string) {
      return serialized(() => {
        mutations.delete(id)
      })
    },
  }
}
