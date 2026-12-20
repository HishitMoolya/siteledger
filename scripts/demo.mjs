import { build } from 'vite'
import { readFile, writeFile } from 'node:fs/promises'
process.env.VITE_OFFLINE = 'true'
const result = await build({
  build: {
    write: false,
    assetsInlineLimit: 1000000,
    cssCodeSplit: false,
    modulePreload: false,
    rollupOptions: { output: { inlineDynamicImports: true } },
  },
})
const output = (Array.isArray(result) ? result[0] : result).output
const js = output.find((x) => x.type === 'chunk').code.replace(/<\/script/gi, '<\\/script')
const css = output.find((x) => x.fileName.endsWith('.css')).source
const licenses = (await readFile('public/THIRD-PARTY-NOTICES.txt', 'utf8')).replaceAll('--', '- -')
const html = (await readFile('index.html', 'utf8'))
  .replace('</head>', () => '<style>' + css + '</style></head>')
  .replace(/<script type="module"[^>]*><\/script>/, () => '<script type="module">' + js + '</script>')
if (!html.includes(js) || html.includes('src="/src/')) throw new Error('Inline build failed')
await writeFile(process.argv[2] || 'SiteLedger-Demo.html', html + '\n<!-- ' + licenses + ' -->')
