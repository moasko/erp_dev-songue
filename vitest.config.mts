import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: { alias: { '~': fileURLToPath(new URL('./src', import.meta.url)), 'server-only': fileURLToPath(new URL('./tests/empty.ts', import.meta.url)) } },
  test: { include: ['tests/**/*.test.ts'], setupFiles: ['tests/setup.ts'], fileParallelism: false },
})
