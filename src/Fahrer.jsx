import React, { useEffect, useState, useCallback } from 'react'
import QRCode from 'qrcode'
import { sb, BUCKET, statusVon, karteWarnung, fmtDate, fmtDateTime, bildKomprimieren, fehlerText } from './lib.js'

const SCHRITTE = [
  { key: 'vorne', titel: 'Vorderseite', kamera: 'environment', icon: '🪪',
    text: 'Führerschein flach auf einen dunklen Untergrund legen. Ganze Karte im Bild, scharf, ohne Spiegelung.' },
  { key: 'hinten', titel: 'Rückseite', kamera: 'environment', icon: '🔄',
    text: 'Karte umdrehen. Die Tabelle mit den Klassen und Daten muss gut lesbar sein.' },
  { key: 'hologramm', titel: 'Hologramm (schräg)', kamera: 'environment', icon: '✨',
    text: 'Karte leicht schräg zum Licht halten, sodass das Hologramm auf der Vorderseite sichtbar schimmert.' },
  { key: 'selfie', titel: 'Selfie mit Führerschein', kamera: 'user', icon: '🤳',
    text: 'Frontkamera: Dein Gesicht und der Führerschein (Vorderseite) neben dem Gesicht in einem Bild.' },
]
const MAX_ALTER_MIN = 10 // Foto muss frisch mit der Kamera aufgenommen sein

export default function Fahrer({ fahrerId }) {
  const [f, setF] = useState(null)
  const [kontrollen, setKontrollen] = useState([])
  const [wizard, setWizard] = useState(false)
  const [qr, setQr] = useState(null)
  const [fehler, setFehler] = useState('')

  const laden = useCallback(async () => {
    const [a, b] = await Promise.all([
      sb.from('fs_fahrer').select('*').eq('id', fahrerId).single(),
      sb.from('fs_kontrollen').select('id, art, status, eingereicht_am, geprueft_am, geprueft_von_name, ablehnungsgrund')
        .eq('fahrer_id', fahrerId).order('eingereicht_am', { ascending: false }).limit(10),
    ])
    if (a.error) return setFehler(fehlerText(a.error))
    setF(a.data); setKontrollen(b.data || [])
  }, [fahrerId])
  useEffect(() => { laden() }, [laden])

  useEffect(() => {
    if (!f) return
    QRCode.toDataURL(`${window.location.origin}/#/sicht/${f.qr_token}`, { width: 520, margin: 1, color: { dark: '#0b2a3a' } }).then(setQr)
  }, [f?.qr_token])

  if (fehler) return <div className="karte"><div className="hinweis rot">{fehler}</div></div>
  if (!f) return <div className="laden"><div className="spinner" /></div>

  const offen = kontrollen.find((k) => k.status === 'eingereicht')
  const letzteAbgelehnt = kontrollen[0]?.status === 'abgelehnt' ? kontrollen[0] : null
  const st = statusVon(f, offen)
  const kw = karteWarnung(f)

  if (wizard) return <Wizard fahrer={f} onAbbruch={() => setWizard(false)} onFertig={() => { setWizard(false); laden() }} />

  return (
    <>
      <div className={`karte status status-${st.cls}`}>
        <div className="status-zeile">
          <span className={`ampel ${st.cls}`} />
          <div>
            <div className="status-titel">{st.label}</div>
            <div className="klein">Hallo {f.vorname} · nächste Kontrolle: <b>{fmtDate(f.naechste_kontrolle)}</b></div>
          </div>
        </div>
        {kw && <div className={`hinweis ${kw.cls}`}>{kw.label} – bitte rechtzeitig verlängern und im Büro melden.</div>}
        {letzteAbgelehnt && !offen && (
          <div className="hinweis rot">Letzte Einreichung abgelehnt{letzteAbgelehnt.ablehnungsgrund ? `: ${letzteAbgelehnt.ablehnungsgrund}` : ''}. Bitte erneut durchführen.</div>
        )}
        {offen ? (
          <p className="klein">Eingereicht am {fmtDateTime(offen.eingereicht_am)} – das Büro prüft deine Fotos.</p>
        ) : (
          <button className="btn gross" onClick={() => setWizard(true)}>📷 Kontrolle jetzt per Handy durchführen</button>
        )}
      </div>

      <details className="karte">
        <summary><b>Sichtprüfung vor Ort</b> – QR-Code zeigen</summary>
        <p className="klein">Alternativ zeigst du deinen Führerschein im Original im Büro. Die prüfende Person scannt diesen Code:</p>
        {qr && <img className="qr" src={qr} alt="QR-Code Sichtprüfung" />}
      </details>

      <div className="karte">
        <h3>Meine Kontrollen</h3>
        {kontrollen.length === 0 && <p className="klein">Noch keine Kontrolle vorhanden.</p>}
        <ul className="liste">
          {kontrollen.map((k) => (
            <li key={k.id}>
              <span className={`badge ${k.status === 'freigegeben' ? 'gruen' : k.status === 'abgelehnt' ? 'rot' : 'blau'}`}>
                {k.status === 'freigegeben' ? 'OK' : k.status === 'abgelehnt' ? 'Abgelehnt' : 'Offen'}
              </span>
              <span>{fmtDate((k.geprueft_am || k.eingereicht_am).slice(0, 10))} · {k.art === 'handy' ? 'per Handy' : 'vor Ort'}</span>
            </li>
          ))}
        </ul>
        <p className="klein">Klassen laut letzter Prüfung: {f.klassen || '–'}</p>
      </div>

      <p className="klein datenschutz">Datenschutz: Die Fotos sind nur für das Büro sichtbar und werden nach der Prüfung automatisch gelöscht. Gespeichert bleibt nur das Prüfergebnis (Datum, Klassen, Prüfer). Ein Fahrverbot oder Entzug der Fahrerlaubnis ist sofort im Büro zu melden.</p>
    </>
  )
}

function Wizard({ fahrer, onAbbruch, onFertig }) {
  const [i, setI] = useState(0)
  const [fotos, setFotos] = useState({}) // key -> { blob, url }
  const [hinweis, setHinweis] = useState('')
  const [bestaetigt, setBestaetigt] = useState(false)
  const [busy, setBusy] = useState(false)
  const [fortschritt, setFortschritt] = useState('')
  const fertig = i >= SCHRITTE.length
  const s = SCHRITTE[i]

  useEffect(() => () => Object.values(fotos).forEach((x) => URL.revokeObjectURL(x.url)), [])

  async function aufgenommen(e) {
    const file = e.target.files?.[0]; e.target.value = ''
    if (!file) return
    setHinweis('')
    const alterMin = (Date.now() - file.lastModified) / 60000
    if (file.lastModified && alterMin > MAX_ALTER_MIN) {
      return setHinweis('Bitte das Foto direkt mit der Kamera aufnehmen – Bilder aus der Galerie werden nicht akzeptiert.')
    }
    try {
      const blob = await bildKomprimieren(file)
      const alt = fotos[s.key]; if (alt) URL.revokeObjectURL(alt.url)
      setFotos({ ...fotos, [s.key]: { blob, url: URL.createObjectURL(blob) } })
    } catch {
      setHinweis('Foto konnte nicht gelesen werden – bitte nochmal versuchen.')
    }
  }

  async function absenden() {
    setBusy(true); setHinweis('')
    const kid = crypto.randomUUID()
    const pfade = []
    try {
      for (const [n, sch] of SCHRITTE.entries()) {
        setFortschritt(`Lade Foto ${n + 1} von ${SCHRITTE.length} hoch …`)
        const pfad = `${fahrer.id}/${kid}/${sch.key}.jpg`
        const { error } = await sb.storage.from(BUCKET).upload(pfad, fotos[sch.key].blob, { contentType: 'image/jpeg' })
        if (error) throw error
        pfade.push(pfad)
      }
      setFortschritt('Speichere …')
      const { error } = await sb.from('fs_kontrollen').insert({
        id: kid, fahrer_id: fahrer.id, art: 'handy', status: 'eingereicht', foto_pfade: pfade,
        checks: { selbsterklaerung: true, geraet: navigator.userAgent.slice(0, 200) },
      })
      if (error) throw error
      onFertig()
    } catch (e) {
      setHinweis('Senden fehlgeschlagen: ' + fehlerText(e) + ' – bitte bei gutem Empfang erneut versuchen.')
      setBusy(false); setFortschritt('')
    }
  }

  return (
    <div className="karte wizard">
      <div className="schritte">
        {SCHRITTE.map((x, n) => <span key={x.key} className={n < i || fotos[x.key] ? 'fertig' : n === i ? 'aktiv' : ''} />)}
        <span className={fertig ? 'aktiv' : ''} />
      </div>

      {!fertig ? (
        <>
          <h2>{s.icon} {i + 1}. {s.titel}</h2>
          <p>{s.text}</p>
          {fotos[s.key] ? (
            <img className="vorschau" src={fotos[s.key].url} alt={s.titel} />
          ) : (
            <div className={`rahmen-hilfe ${s.key === 'selfie' ? 'selfie' : ''}`}><span>{s.key === 'selfie' ? '🙂 + 🪪' : '🪪'}</span></div>
          )}
          {hinweis && <div className="hinweis rot">{hinweis}</div>}
          <label className="btn gross kamera">
            {fotos[s.key] ? '↻ Neu aufnehmen' : '📷 Foto aufnehmen'}
            <input type="file" accept="image/*" capture={s.kamera} onChange={aufgenommen} hidden />
          </label>
          <div className="knopfzeile">
            <button className="btn sekundaer" onClick={() => (i === 0 ? onAbbruch() : setI(i - 1))}>{i === 0 ? 'Abbrechen' : 'Zurück'}</button>
            <button className="btn" disabled={!fotos[s.key]} onClick={() => setI(i + 1)}>Weiter</button>
          </div>
        </>
      ) : (
        <>
          <h2>✅ Prüfen & absenden</h2>
          <div className="mini-galerie">
            {SCHRITTE.map((x) => <img key={x.key} src={fotos[x.key].url} alt={x.titel} />)}
          </div>
          <label className="check">
            <input type="checkbox" checked={bestaetigt} onChange={(e) => setBestaetigt(e.target.checked)} />
            <span>Ich bestätige, dass dies mein eigener, gültiger Führerschein ist und gegen mich kein Fahrverbot und kein Entzug der Fahrerlaubnis besteht. Änderungen melde ich unverzüglich.</span>
          </label>
          {hinweis && <div className="hinweis rot">{hinweis}</div>}
          {fortschritt && <div className="hinweis blau">{fortschritt}</div>}
          <button className="btn gross" disabled={!bestaetigt || busy} onClick={absenden}>{busy ? 'Wird gesendet …' : 'Absenden'}</button>
          <button className="btn sekundaer" disabled={busy} onClick={() => setI(SCHRITTE.length - 1)}>Zurück</button>
        </>
      )}
    </div>
  )
}
