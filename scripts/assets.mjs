// Erzeugt die PNG-Bilder in public/ aus den Base64-Dateien in assets/ (läuft automatisch vor dem Build)
import { readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
mkdirSync('public', { recursive: true })
for (const f of readdirSync('assets').filter((x) => x.endsWith('.b64'))) {
  writeFileSync('public/' + f.replace(/\.b64$/, ''), Buffer.from(readFileSync('assets/' + f, 'utf8'), 'base64'))
}
