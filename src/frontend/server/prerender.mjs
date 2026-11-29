import { writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

const root = fileURLToPath(new URL('../', import.meta.url))
const vite = await createServer({
  root,
  configFile: false,
  mode: 'production',
  optimizeDeps: { noDiscovery: true },
  esbuild: { jsx: 'automatic' },
  resolve: { alias: { '@': fileURLToPath(new URL('../src', import.meta.url)) } },
  server: { middlewareMode: true, watch: null, ws: false },
})
try {
  const { prerender } = await vite.ssrLoadModule('/server/static-pages.tsx')
  await writeFile(new URL('../dist/.public-pages.json', import.meta.url), JSON.stringify(prerender()))
} finally {
  await vite.close()
}
