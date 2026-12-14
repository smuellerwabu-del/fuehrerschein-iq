import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_ANON_KEY
export const configOk = Boolean(url && key)
export const sb = configOk
  ? createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true } })
  : null

export const GESCHAEFTSSTELLEN = ['Waldenburg', 'Altdorf', 'Rüsselsheim']
export const BUCKET = 'fs-belege'

// ---------- Datum ----------
export const heute = () => {
  const d = new Date(); d.setHours(0, 0, 0, 0); return d
}
export const parseDate = (s) => (s ? new Date(s + (s.length === 10 ? 'T00:00:00' : '')) : null)
export const fmtDate = (s) => {
  const d = typeof s === 'string' ? parseDate(s) : s
  return d ? d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '–'
}
export const fmtDateTime = (s) =>
  s ? new Date(s).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '–'
export const tageBis = (s) => {
  const d = parseDate(s); if (!d) return null
  return Math.round((d - heute()) / 86400000)
}

// ---------- Status-Ampel ----------
export function statusVon(f, offen) {
  if (!f.aktiv) return { key: 'inaktiv', label: 'Inaktiv', cls: 'grau' }
  if (offen) return { key: 'pruefung', label: 'Wird geprüft', cls: 'blau' }
  if (!f.naechste_kontrolle) return { key: 'nie', label: 'Noch nie geprüft', cls: 'rot' }
  const t = tageBis(f.naechste_kontrolle)
  if (t < 0) return { key: 'ueberfaellig', label: `Überfällig seit ${-t} Tag${t === -1 ? '' : 'en'}`, cls: 'rot' }
  if (t <= 30) return { key: 'faellig', label: t === 0 ? 'Heute fällig' : `Fällig in ${t} Tag${t === 1 ? '' : 'en'}`, cls: 'gelb' }
  return { key: 'ok', label: 'Gültig geprüft', cls: 'gruen' }
}
export function karteWarnung(f) {
  const t = tageBis(f.karte_gueltig_bis)
  if (t === null) return null
  if (t < 0) return { cls: 'rot', label: 'Führerscheinkarte abgelaufen' }
  if (t <= 90) return { cls: 'gelb', label: `Karte läuft in ${t} Tagen ab` }
  return null
}

// ---------- Bilder ----------
// Verkleinert auf max. 1600 px Kante, JPEG ~0,82 → typ. 250–500 KB
export async function bildKomprimieren(file, maxKante = 1600, qualitaet = 0.82) {
  const src = URL.createObjectURL(file)
  try {
    const img = await new Promise((res, rej) => {
      const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src
    })
    const f = Math.min(1, maxKante / Math.max(img.naturalWidth, img.naturalHeight))
    const c = document.createElement('canvas')
    c.width = Math.round(img.naturalWidth * f); c.height = Math.round(img.naturalHeight * f)
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height)
    return await new Promise((res) => c.toBlob(res, 'image/jpeg', qualitaet))
  } finally {
    URL.revokeObjectURL(src)
  }
}

// ---------- CSV (Excel-tauglich: Semikolon + BOM) ----------
export function csvDownload(dateiname, kopf, zeilen) {
  const esc = (v) => {
    const s = v === null || v === undefined ? '' : String(v)
    return /[";\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s
  }
  const text = [kopf, ...zeilen].map((z) => z.map(esc).join(';')).join('\r\n')
  const blob = new Blob(['﻿' + text], { type: 'text/csv;charset=utf-8' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob); a.download = dateiname; a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 2000)
}

export const fehlerText = (e) => {
  const m = e?.message || String(e)
  if (/Invalid login credentials/i.test(m)) return 'E-Mail oder Passwort falsch.'
  if (/Email not confirmed/i.test(m)) return 'Konto noch nicht freigeschaltet – bitte im Büro melden.'
  if (/Invalid TOTP|invalid.*code/i.test(m)) return 'Code ungültig – bitte den aktuellen 6-stelligen Code eingeben.'
  if (/fs_kontrollen_eine_offene|duplicate key/i.test(m)) return 'Es liegt bereits eine offene Kontrolle vor.'
  if (/row-level security/i.test(m)) return 'Keine Berechtigung für diese Aktion.'
  return m
}
