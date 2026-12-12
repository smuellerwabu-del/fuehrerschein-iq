import React, { useEffect, useState, useCallback, useMemo } from 'react'
import { sb, BUCKET, GESCHAEFTSSTELLEN, statusVon, karteWarnung, fmtDate, fmtDateTime, csvDownload, fehlerText, tageBis } from './lib.js'

const CHECKS_HANDY = [
  ['identitaet', 'Name auf dem Führerschein passt zum Mitarbeiter'],
  ['selfie', 'Selfie zeigt dieselbe Person wie das Lichtbild'],
  ['hologramm', 'Hologramm sichtbar, Karte wirkt echt und unbeschädigt'],
  ['gueltig', 'Karte nicht abgelaufen (Feld 4b)'],
  ['klassen', 'Klassen reichen für die eingesetzten Fahrzeuge'],
]
const CHECKS_VOR_ORT = [
  ['original', 'Original-Führerschein vorgelegt'],
  ['identitaet', 'Person ist mit dem Lichtbild identisch'],
  ['gueltig', 'Karte gültig und unbeschädigt (Feld 4b)'],
  ['klassen', 'Klassen reichen für die eingesetzten Fahrzeuge'],
]

export default function Verwaltung({ sichtToken }) {
  const [tab, setTab] = useState('uebersicht')
  const [fahrer, setFahrer] = useState([])
  const [offene, setOffene] = useState([])
  const [geladen, setGeladen] = useState(false)
  const [fehler, setFehler] = useState('')
  const [bearbeiten, setBearbeiten] = useState(null) // Fahrer-Objekt oder {} für neu
  const [sicht, setSicht] = useState(null) // Fahrer für Sichtprüfung

  const laden = useCallback(async () => {
    const [a, b] = await Promise.all([
      sb.from('fs_fahrer').select('*').order('nachname'),
      sb.from('fs_kontrollen').select('*').eq('status', 'eingereicht').order('eingereicht_am'),
    ])
    if (a.error || b.error) return setFehler(fehlerText(a.error || b.error))
    setFahrer(a.data); setOffene(b.data); setGeladen(true)
  }, [])
  useEffect(() => { laden() }, [laden])

  // QR-Code gescannt → Sichtprüfung öffnen
  useEffect(() => {
    if (!sichtToken || !geladen) return
    const f = fahrer.find((x) => x.qr_token === sichtToken)
    if (f) setSicht(f); else setFehler('QR-Code unbekannt oder Fahrer gelöscht.')
    window.history.replaceState(null, '', window.location.pathname)
  }, [sichtToken, geladen])

  if (!geladen) return fehler ? <div className="karte"><div className="hinweis rot">{fehler}</div></div> : <div className="laden"><div className="spinner" /></div>

  return (
    <>
      <nav className="tabs">
        <button className={tab === 'uebersicht' ? 'aktiv' : ''} onClick={() => setTab('uebersicht')}>Übersicht</button>
        <button className={tab === 'pruefen' ? 'aktiv' : ''} onClick={() => setTab('pruefen')}>
          Prüfen {offene.length > 0 && <span className="zaehler">{offene.length}</span>}
        </button>
        <button className={tab === 'protokoll' ? 'aktiv' : ''} onClick={() => setTab('protokoll')}>Protokoll</button>
      </nav>
      {fehler && <div className="hinweis rot">{fehler}</div>}
      {tab === 'uebersicht' && <Uebersicht fahrer={fahrer} offene={offene} onBearbeiten={setBearbeiten} onSicht={setSicht} />}
      {tab === 'pruefen' && <Pruefen fahrer={fahrer} offene={offene} onNeu={laden} />}
      {tab === 'protokoll' && <Protokoll />}
      {bearbeiten && <FahrerModal f={bearbeiten} onClose={() => setBearbeiten(null)} onGespeichert={() => { setBearbeiten(null); laden() }} />}
      {sicht && <SichtModal f={sicht} onClose={() => setSicht(null)} onGespeichert={() => { setSicht(null); laden() }} />}
    </>
  )
}

// ======================= Übersicht =======================
function Uebersicht({ fahrer, offene, onBearbeiten, onSicht }) {
  const [gs, setGs] = useState('')
  const [suche, setSuche] = useState('')
  const [filter, setFilter] = useState('')
  const [inaktive, setInaktive] = useState(false)

  const zeilen = useMemo(() => fahrer.map((f) => ({ f, st: statusVon(f, offene.some((k) => k.fahrer_id === f.id)), kw: karteWarnung(f) })), [fahrer, offene])
  const aktiv = zeilen.filter((z) => z.f.aktiv)
  const zahl = (fn) => aktiv.filter(fn).length
  const kpi = [
    ['', 'Fahrer aktiv', aktiv.length, ''],
    ['ok', 'Gültig', zahl((z) => z.st.key === 'ok'), 'gruen'],
    ['faellig', 'Bald fällig', zahl((z) => z.st.key === 'faellig'), 'gelb'],
    ['rot', 'Überfällig / nie', zahl((z) => z.st.cls === 'rot'), 'rot'],
    ['pruefung', 'Zu prüfen', zahl((z) => z.st.key === 'pruefung'), 'blau'],
    ['karte', 'Karte läuft ab', zahl((z) => z.kw), 'gelb'],
  ]
  const sichtbar = zeilen.filter(({ f, st, kw }) =>
    (inaktive || f.aktiv) && (!gs || f.geschaeftsstelle === gs) &&
    (!filter || (filter === 'rot' ? st.cls === 'rot' : filter === 'karte' ? kw : st.key === filter)) &&
    (!suche || `${f.vorname} ${f.nachname} ${f.personalnr || ''}`.toLowerCase().includes(suche.toLowerCase())))

  const zuErinnern = aktiv.filter((z) => ['faellig', 'ueberfaellig', 'nie'].includes(z.st.key))
  const erinnern = () => {
    const app = window.location.origin
    const body = `Hallo,\n\ndeine halbjährliche Führerscheinkontrolle ist fällig. Bitte führe sie in den nächsten Tagen per Handy durch:\n${app}\n\n(Anmelden → „Kontrolle jetzt per Handy durchführen“ → 4 Fotos → Absenden. Dauert ca. 2 Minuten.)\n\nAlternativ den Führerschein im Original im Büro vorzeigen.\n\nDanke!\nUlrich Müller GmbH`
    window.location.href = `mailto:?bcc=${encodeURIComponent(zuErinnern.map((z) => z.f.email).join(','))}&subject=${encodeURIComponent('Führerscheinkontrolle fällig')}&body=${encodeURIComponent(body)}`
  }

  return (
    <>
      <div className="kpis">
        {kpi.map(([k, l, n, c]) => (
          <button key={l} className={`kpi ${c} ${filter === k && k ? 'gewaehlt' : ''}`} onClick={() => setFilter(filter === k ? '' : k)}>
            <b>{n}</b><span>{l}</span>
          </button>
        ))}
      </div>
      <div className="karte">
        <div className="werkzeuge">
          <input placeholder="Suchen …" value={suche} onChange={(e) => setSuche(e.target.value)} />
          <select value={gs} onChange={(e) => setGs(e.target.value)}>
            <option value="">Alle Geschäftsstellen</option>
            {GESCHAEFTSSTELLEN.map((g) => <option key={g}>{g}</option>)}
          </select>
          <label className="check-klein"><input type="checkbox" checked={inaktive} onChange={(e) => setInaktive(e.target.checked)} /> inaktive</label>
          <button className="btn" onClick={() => onBearbeiten({})}>+ Fahrer</button>
          {zuErinnern.length > 0 && <button className="btn sekundaer" onClick={erinnern}>✉ Fällige erinnern ({zuErinnern.length})</button>}
        </div>
        <div className="tabelle-wrap">
          <table className="tabelle">
            <thead><tr><th>Name</th><th>Geschäftsstelle</th><th>Klassen</th><th>Letzte</th><th>Nächste</th><th>Status</th><th></th></tr></thead>
            <tbody>
              {sichtbar.map(({ f, st, kw }) => (
                <tr key={f.id} className={f.aktiv ? '' : 'inaktiv'}>
                  <td><b>{f.nachname}, {f.vorname}</b>{f.personalnr && <span className="klein"> · {f.personalnr}</span>}{!f.user_id && <div className="klein grau-text">noch nicht angemeldet</div>}</td>
                  <td>{f.geschaeftsstelle}</td>
                  <td>{f.klassen || '–'}{kw && <div className={`klein ${kw.cls}-text`}>{kw.label}</div>}</td>
                  <td>{fmtDate(f.letzte_kontrolle)}</td>
                  <td>{fmtDate(f.naechste_kontrolle)}</td>
                  <td><span className={`badge ${st.cls}`}>{st.label}</span></td>
                  <td className="aktionen">
                    <button className="btn-link" title="Sichtprüfung erfassen" onClick={() => onSicht(f)}>👁 Sicht</button>
                    <button className="btn-link" title="Bearbeiten" onClick={() => onBearbeiten(f)}>✎</button>
                  </td>
                </tr>
              ))}
              {sichtbar.length === 0 && <tr><td colSpan="7" className="klein">Keine Einträge.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </>
  )
}

// ======================= Prüfen (Handy-Einreichungen) =======================
function Pruefen({ fahrer, offene, onNeu }) {
  const [auswahl, setAuswahl] = useState(null)
  const fName = (id) => { const f = fahrer.find((x) => x.id === id); return f ? `${f.vorname} ${f.nachname}` : '?' }
  if (auswahl) {
    return <PruefDetail k={auswahl} f={fahrer.find((x) => x.id === auswahl.fahrer_id)} onZurueck={() => setAuswahl(null)} onFertig={() => { setAuswahl(null); onNeu() }} />
  }
  return (
    <div className="karte">
      <h3>Offene Einreichungen</h3>
      {offene.length === 0 && <p className="klein">Nichts zu prüfen. 👍</p>}
      <ul className="liste klickbar">
        {offene.map((k) => (
          <li key={k.id} onClick={() => setAuswahl(k)}>
            <span className="badge blau">Neu</span>
            <span><b>{fName(k.fahrer_id)}</b> · {fmtDateTime(k.eingereicht_am)}</span>
            <span className="pfeil">›</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

function PruefDetail({ k, f, onZurueck, onFertig }) {
  const [bilder, setBilder] = useState([])
  const [gross, setGross] = useState(null)
  const [checks, setChecks] = useState({})
  const [klassen, setKlassen] = useState(f?.klassen || '')
  const [gueltigBis, setGueltigBis] = useState(f?.karte_gueltig_bis || '')
  const [bemerkung, setBemerkung] = useState('')
  const [grund, setGrund] = useState('')
  const [busy, setBusy] = useState(false)
  const [fehler, setFehler] = useState('')

  useEffect(() => {
    if (!k.foto_pfade?.length) return
    sb.storage.from(BUCKET).createSignedUrls(k.foto_pfade, 600).then(({ data, error }) => {
      if (error) setFehler(fehlerText(error)); else setBilder(data.filter((d) => d.signedUrl))
    })
  }, [k.id])

  const alleOk = CHECKS_HANDY.every(([c]) => checks[c])

  async function abschliessen(status) {
    setBusy(true); setFehler('')
    const upd = status === 'freigegeben'
      ? { status, klassen: klassen.trim(), karte_gueltig_bis: gueltigBis || null, bemerkung: bemerkung.trim() || null, checks: { ...k.checks, ...checks } }
      : { status, ablehnungsgrund: grund.trim(), bemerkung: bemerkung.trim() || null }
    const { error } = await sb.from('fs_kontrollen').update(upd).eq('id', k.id)
    if (error) { setBusy(false); return setFehler(fehlerText(error)) }
    // DSGVO: Fotos nach Prüfung löschen, nur Ergebnis bleibt
    const del = await sb.storage.from(BUCKET).remove(k.foto_pfade)
    if (!del.error) await sb.from('fs_kontrollen').update({ fotos_geloescht: true, foto_pfade: [] }).eq('id', k.id)
    onFertig()
  }

  return (
    <div className="karte">
      <button className="btn-link" onClick={onZurueck}>‹ Zurück</button>
      <h2>{f ? `${f.vorname} ${f.nachname}` : 'Unbekannt'}</h2>
      <p className="klein">{f?.geschaeftsstelle} · eingereicht {fmtDateTime(k.eingereicht_am)} · bisher: {f?.klassen || 'keine Klassen erfasst'}</p>
      <div className="galerie">
        {bilder.map((b, n) => (
          <figure key={b.path || n} onClick={() => setGross(b.signedUrl)}>
            <img src={b.signedUrl} alt="" />
            <figcaption>{{ vorne: 'Vorderseite', hinten: 'Rückseite', hologramm: 'Hologramm', selfie: 'Selfie' }[(b.path || '').split('/').pop().replace('.jpg', '')] || ''}</figcaption>
          </figure>
        ))}
        {bilder.length === 0 && !fehler && <p className="klein">Lade Fotos …</p>}
      </div>
      {gross && <div className="lightbox" onClick={() => setGross(null)}><img src={gross} alt="" /></div>}

      <div className="formular">
        {CHECKS_HANDY.map(([c, l]) => (
          <label key={c} className="check"><input type="checkbox" checked={!!checks[c]} onChange={(e) => setChecks({ ...checks, [c]: e.target.checked })} /><span>{l}</span></label>
        ))}
        <div className="zweispaltig">
          <label>Klassen (Rückseite)<input value={klassen} onChange={(e) => setKlassen(e.target.value)} placeholder="z. B. AM, B, BE, C1, C1E, L" /></label>
          <label>Karte gültig bis (4b)<input type="date" value={gueltigBis || ''} onChange={(e) => setGueltigBis(e.target.value)} /></label>
        </div>
        <label>Bemerkung / Auflagen (Feld 12)<input value={bemerkung} onChange={(e) => setBemerkung(e.target.value)} placeholder="z. B. 01 – Brille" /></label>
        {gueltigBis && tageBis(gueltigBis) < 0 && <div className="hinweis rot">Achtung: Karte ist abgelaufen.</div>}
        {fehler && <div className="hinweis rot">{fehler}</div>}
        <button className="btn gross" disabled={!alleOk || !klassen.trim() || busy} onClick={() => abschliessen('freigegeben')}>✔ Freigeben</button>
        <div className="ablehnen">
          <input value={grund} onChange={(e) => setGrund(e.target.value)} placeholder="Ablehnungsgrund (z. B. Foto unscharf)" />
          <button className="btn rot" disabled={!grund.trim() || busy} onClick={() => abschliessen('abgelehnt')}>✖ Ablehnen</button>
        </div>
        <p className="klein">Nach Freigabe oder Ablehnung werden die Fotos automatisch gelöscht.</p>
      </div>
    </div>
  )
}

// ======================= Sichtprüfung vor Ort =======================
function SichtModal({ f, onClose, onGespeichert }) {
  const [checks, setChecks] = useState({})
  const [klassen, setKlassen] = useState(f.klassen || '')
  const [gueltigBis, setGueltigBis] = useState(f.karte_gueltig_bis || '')
  const [bemerkung, setBemerkung] = useState('')
  const [fehler, setFehler] = useState('')
  const [busy, setBusy] = useState(false)
  const alleOk = CHECKS_VOR_ORT.every(([c]) => checks[c])

  async function speichern() {
    setBusy(true)
    const { error } = await sb.from('fs_kontrollen').insert({
      fahrer_id: f.id, art: 'vor_ort', status: 'freigegeben', klassen: klassen.trim(),
      karte_gueltig_bis: gueltigBis || null, bemerkung: bemerkung.trim() || null, checks,
    })
    setBusy(false)
    if (error) return setFehler(fehlerText(error))
    onGespeichert()
  }

  return (
    <div className="modal-hg" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h2>👁 Sichtprüfung</h2>
        <p><b>{f.vorname} {f.nachname}</b> · {f.geschaeftsstelle}{f.personalnr ? ` · ${f.personalnr}` : ''}</p>
        {!f.aktiv && <div className="hinweis gelb">Fahrer ist als inaktiv markiert.</div>}
        {CHECKS_VOR_ORT.map(([c, l]) => (
          <label key={c} className="check"><input type="checkbox" checked={!!checks[c]} onChange={(e) => setChecks({ ...checks, [c]: e.target.checked })} /><span>{l}</span></label>
        ))}
        <div className="zweispaltig">
          <label>Klassen<input value={klassen} onChange={(e) => setKlassen(e.target.value)} /></label>
          <label>Karte gültig bis<input type="date" value={gueltigBis || ''} onChange={(e) => setGueltigBis(e.target.value)} /></label>
        </div>
        <label>Bemerkung / Auflagen<input value={bemerkung} onChange={(e) => setBemerkung(e.target.value)} /></label>
        {fehler && <div className="hinweis rot">{fehler}</div>}
        <div className="knopfzeile">
          <button className="btn sekundaer" onClick={onClose}>Abbrechen</button>
          <button className="btn" disabled={!alleOk || !klassen.trim() || busy} onClick={speichern}>✔ Kontrolle bestätigen</button>
        </div>
      </div>
    </div>
  )
}

// ======================= Fahrer anlegen / bearbeiten =======================
function FahrerModal({ f, onClose, onGespeichert }) {
  const neu = !f.id
  const [d, setD] = useState({ vorname: '', nachname: '', email: '', personalnr: '', geschaeftsstelle: 'Waldenburg', intervall_monate: 6, aktiv: true, klassen: '', karte_gueltig_bis: '', notiz: '', ...f })
  const [fehler, setFehler] = useState('')
  const set = (k) => (e) => setD({ ...d, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value })

  async function speichern(e) {
    e.preventDefault()
    const daten = {
      vorname: d.vorname.trim(), nachname: d.nachname.trim(), email: d.email.trim().toLowerCase(),
      personalnr: d.personalnr?.trim() || null, geschaeftsstelle: d.geschaeftsstelle,
      intervall_monate: Number(d.intervall_monate) || 6, aktiv: d.aktiv, klassen: d.klassen?.trim() || null,
      karte_gueltig_bis: d.karte_gueltig_bis || null, notiz: d.notiz?.trim() || null,
    }
    const r = neu ? await sb.from('fs_fahrer').insert(daten) : await sb.from('fs_fahrer').update(daten).eq('id', f.id)
    if (r.error) return setFehler(/fs_fahrer_email_key|duplicate/.test(r.error.message) ? 'Diese E-Mail ist schon einem Fahrer zugeordnet.' : fehlerText(r.error))
    onGespeichert()
  }

  return (
    <div className="modal-hg" onClick={onClose}>
      <form className="modal" onClick={(e) => e.stopPropagation()} onSubmit={speichern}>
        <h2>{neu ? 'Fahrer anlegen' : 'Fahrer bearbeiten'}</h2>
        <div className="zweispaltig">
          <label>Vorname<input value={d.vorname} onChange={set('vorname')} required /></label>
          <label>Nachname<input value={d.nachname} onChange={set('nachname')} required /></label>
        </div>
        <label>E-Mail (= Login in Supabase)<input type="email" value={d.email} onChange={set('email')} required /></label>
        <div className="zweispaltig">
          <label>Personalnr.<input value={d.personalnr || ''} onChange={set('personalnr')} /></label>
          <label>Geschäftsstelle<select value={d.geschaeftsstelle} onChange={set('geschaeftsstelle')}>{GESCHAEFTSSTELLEN.map((g) => <option key={g}>{g}</option>)}</select></label>
        </div>
        <div className="zweispaltig">
          <label>Prüfintervall (Monate)<input type="number" min="1" max="24" value={d.intervall_monate} onChange={set('intervall_monate')} /></label>
          <label>Karte gültig bis<input type="date" value={d.karte_gueltig_bis || ''} onChange={set('karte_gueltig_bis')} /></label>
        </div>
        <label>Klassen<input value={d.klassen || ''} onChange={set('klassen')} /></label>
        <label>Notiz<input value={d.notiz || ''} onChange={set('notiz')} /></label>
        <label className="check"><input type="checkbox" checked={d.aktiv} onChange={set('aktiv')} /><span>Aktiv (fährt Firmenfahrzeuge)</span></label>
        {!neu && <p className="klein">Konto verknüpft: {f.user_id ? 'ja' : 'nein – verknüpft sich automatisch bei der ersten Anmeldung mit dieser E-Mail'}</p>}
        {fehler && <div className="hinweis rot">{fehler}</div>}
        <div className="knopfzeile">
          <button type="button" className="btn sekundaer" onClick={onClose}>Abbrechen</button>
          <button className="btn">Speichern</button>
        </div>
      </form>
    </div>
  )
}

// ======================= Protokoll / Nachweis =======================
function Protokoll() {
  const jahrJetzt = new Date().getFullYear()
  const [jahr, setJahr] = useState(String(jahrJetzt))
  const [daten, setDaten] = useState(null)
  const [fehler, setFehler] = useState('')

  useEffect(() => {
    setDaten(null)
    let q = sb.from('fs_kontrollen')
      .select('id, art, status, eingereicht_am, geprueft_am, geprueft_von_name, klassen, karte_gueltig_bis, bemerkung, ablehnungsgrund, fs_fahrer(vorname, nachname, personalnr, geschaeftsstelle)')
      .neq('status', 'eingereicht').order('geprueft_am', { ascending: false })
    if (jahr) q = q.gte('geprueft_am', `${jahr}-01-01`).lt('geprueft_am', `${Number(jahr) + 1}-01-01`)
    q.then(({ data, error }) => (error ? setFehler(fehlerText(error)) : setDaten(data)))
  }, [jahr])

  const exportieren = () => csvDownload(`Fuehrerscheinkontrollen_${jahr || 'alle'}.csv`,
    ['Datum', 'Nachname', 'Vorname', 'Personalnr', 'Geschäftsstelle', 'Art', 'Ergebnis', 'Klassen', 'Karte gültig bis', 'Prüfer', 'Bemerkung'],
    daten.map((k) => [fmtDate(k.geprueft_am?.slice(0, 10)), k.fs_fahrer?.nachname, k.fs_fahrer?.vorname, k.fs_fahrer?.personalnr,
      k.fs_fahrer?.geschaeftsstelle, k.art === 'handy' ? 'Handy (Fotos)' : 'Sichtprüfung Original',
      k.status === 'freigegeben' ? 'bestanden' : 'abgelehnt', k.klassen, fmtDate(k.karte_gueltig_bis), k.geprueft_von_name,
      [k.bemerkung, k.ablehnungsgrund].filter(Boolean).join(' / ')]))

  return (
    <div className="karte protokoll">
      <div className="werkzeuge nicht-drucken">
        <select value={jahr} onChange={(e) => setJahr(e.target.value)}>
          {[0, 1, 2, 3].map((n) => <option key={n}>{jahrJetzt - n}</option>)}
          <option value="">Alle Jahre</option>
        </select>
        <button className="btn" disabled={!daten?.length} onClick={exportieren}>⬇ Excel (CSV)</button>
        <button className="btn sekundaer" disabled={!daten?.length} onClick={() => window.print()}>🖨 Drucken / PDF</button>
      </div>
      <div className="nur-drucken druckkopf">
        <img src="/logo.png" alt="" />
        <h2>Nachweis Führerscheinkontrollen {jahr || '(alle Jahre)'}</h2>
        <p className="klein">Erstellt am {fmtDateTime(new Date().toISOString())} · Halterpflicht nach § 21 StVG</p>
      </div>
      {fehler && <div className="hinweis rot">{fehler}</div>}
      {!daten ? <div className="laden"><div className="spinner" /></div> : (
        <div className="tabelle-wrap">
          <table className="tabelle">
            <thead><tr><th>Datum</th><th>Name</th><th>GS</th><th>Art</th><th>Ergebnis</th><th>Klassen</th><th>Gültig bis</th><th>Prüfer</th><th>Bemerkung</th></tr></thead>
            <tbody>
              {daten.map((k) => (
                <tr key={k.id}>
                  <td>{fmtDate(k.geprueft_am?.slice(0, 10))}</td>
                  <td>{k.fs_fahrer?.nachname}, {k.fs_fahrer?.vorname}</td>
                  <td>{k.fs_fahrer?.geschaeftsstelle}</td>
                  <td>{k.art === 'handy' ? 'Handy' : 'Original'}</td>
                  <td><span className={`badge ${k.status === 'freigegeben' ? 'gruen' : 'rot'}`}>{k.status === 'freigegeben' ? 'bestanden' : 'abgelehnt'}</span></td>
                  <td>{k.klassen || '–'}</td>
                  <td>{fmtDate(k.karte_gueltig_bis)}</td>
                  <td>{k.geprueft_von_name || '–'}</td>
                  <td className="klein">{[k.bemerkung, k.ablehnungsgrund].filter(Boolean).join(' / ')}</td>
                </tr>
              ))}
              {daten.length === 0 && <tr><td colSpan="9" className="klein">Keine Kontrollen im Zeitraum.</td></tr>}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
