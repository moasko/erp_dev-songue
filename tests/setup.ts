import { vi } from 'vitest'

// Les tests vident la base : ils refusent toute base dont le nom ne finit pas
// par « _test ».
const url = process.env.TEST_DATABASE_URL
if (!url || !new URL(url).pathname.endsWith('_test')) throw new Error('TEST_DATABASE_URL doit désigner une base dont le nom finit par « _test ».')
process.env.DATABASE_URL = url

const jar = new Map<string, string>()
vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => jar.has(name) ? { value: jar.get(name) } : undefined,
    set: (name: string, value: string) => { jar.set(name, value) },
    delete: (name: string) => { jar.delete(name) },
  }),
  headers: async () => new Headers({ 'user-agent': 'tests', host: 'localhost' }),
}))
;(globalThis as any).cookieJar = jar
