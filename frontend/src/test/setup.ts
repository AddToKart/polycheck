import '@testing-library/jest-dom/vitest'
import 'fake-indexeddb/auto'
import { configure } from '@testing-library/react'
import { afterEach } from 'vitest'
import { webcrypto } from 'node:crypto'

// Waiting for the screen shares the loaded-machine problem the test timeout allows for (see vitest.config).
configure({ asyncUtilTimeout: 4_000 })

if (!globalThis.crypto?.subtle) {
  Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true })
}
if (typeof window !== 'undefined' && !window.crypto?.subtle) {
  Object.defineProperty(window, 'crypto', { value: webcrypto, configurable: true })
}

class MemoryStorage implements Storage {
  private readonly values = new Map<string, string>()

  get length() {
    return this.values.size
  }

  clear() {
    this.values.clear()
  }

  getItem(key: string) {
    return this.values.get(key) ?? null
  }

  key(index: number) {
    return [...this.values.keys()][index] ?? null
  }

  removeItem(key: string) {
    this.values.delete(key)
  }

  setItem(key: string, value: string) {
    this.values.set(key, String(value))
  }
}

Object.defineProperty(globalThis, 'localStorage', {
  value: new MemoryStorage(),
  configurable: true,
})

// What a page remembered, and the account the guard confirmed, must not leak into the next test.
// Imported when needed so a test's own module mocks are never loaded early.
afterEach(async () => {
  const [remembered, guard] = await Promise.all([
    import('@/lib/remembered').catch(() => null),
    import('@/components/auth/SessionGuard').catch(() => null),
  ])
  remembered?.forgetRememberedPages?.()
  guard?.forgetVerifiedSession?.()
})
