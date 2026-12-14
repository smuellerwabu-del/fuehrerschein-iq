import React, { useEffect, useState, useCallback } from 'react'
import { sb, configOk, fehlerText } from './lib.js'
import Fahrer from './Fahrer.jsx'
import Verwaltung from './Verwaltung.jsx'

// ---------- Hash-Routing (#/sicht/<token>) ----------
function useHash() {
  const [hash, setHash] = useState(window.location.hash)
  useEffect(() => {
    const f = () => setHash(window.location.hash)
    window.addEventListener('hashchange', f)
    return () => window.removeEventListener('hashchange', f)
  }, [])
  return hash
}

export default function App() {
  const [session, setSession] = useState(undefined)
  const [ctx, setCtx] = useState(null) // { fahrerId, istVerwaltung, aal }
  const [ansicht, setAnsicht] = useState('fahrer')
  const hash = useHash()

  useEffect(() => {
    if (!configOk) return
    sb.auth.getSession().then(({ data }) => setSession(data.session))
    const { data } = sb.auth.onAuthStateChange((_e, s) => setSession(s))
    return () => data.subscription.unsubscribe()
  }, [])

  const ladeKontext = useCallback(async () => {
    if (!session) { setCtx(null); return }
    const [v, r, a] = await Promise.all([
      sb.rpc('fs_verknuepfen'),
      sb.rpc('fs_hat_verwaltungsrolle'),
      sb.auth.mfa.getAuthenticatorAssuranceLevel(),
    ])
    const c = {
      fahrerId: v.data || null,
      istVerwaltung: Boolean(r.data),
      aal: a.data?.currentLevel || 'aal1',
      fehler: v.error || r.error,
    }
    setCtx(c)
    if (c.istVerwaltung && !c.fahrerId) setAnsicht('verwaltung')
  }, [session?.access_token])

  useEffect(() => { ladeKontext() }, [ladeKontext])

  // QR-Link einer Sichtprüfung öffnet direkt die Verwaltung
  const sichtToken = hash.startsWith('#/sicht/') ? hash.slice(8) : null
  useEffect(() => { if (sichtToken) setAnsicht('verwaltung') }, [sichtToken])

  if (!configOk) return <Rahmen><div className="karte"><h2>Konfiguration fehlt</h2><p>VITE_SUPABASE_URL und VITE_SUPABASE_ANON_KEY sind nicht gesetzt (siehe Handbuch).</p></div></Rahmen>
  if (session === undefined) return <Rahmen><Laden /></Rahmen>
  if (!session) return <Rahmen><Login /></Rahmen>
  if (session.user.user_metadata?.pw_aendern) return <Rahmen session={session}><PflichtPasswort /></Rahmen>
  if (!ctx) return <Rahmen session={session}><Laden /></Rahmen>

  const brauchtMfa = ctx.istVerwaltung && ctx.aal !== 'aal2'

  if (!ctx.fahrerId && !ctx.istVerwaltung) {
    return (
      <Rahmen session={session}>
        <div className="karte">
          <h2>Kein Zugang</h2>
          <p>Für <b>{session.user.email}</b> ist kein Fahrer-Datensatz hinterlegt. Bitte im Büro melden.</p>
        </div>
      </Rahmen>
    )
  }

  const tabs = ctx.fahrerId && ctx.istVerwaltung

  return (
    <Rahmen session={session}>
      {tabs && (
        <div className="umschalter">
          <button className={ansicht === 'fahrer' ? 'aktiv' : ''} onClick={() => setAnsicht('fahrer')}>Mein Führerschein</button>
          <button className={ansicht === 'verwaltung' ? 'aktiv' : ''} onClick={() => setAnsicht('verwaltung')}>Verwaltung</button>
        </div>
      )}
      {ansicht === 'verwaltung' && ctx.istVerwaltung ? (
        brauchtMfa ? <Mfa onFertig={ladeKontext} /> : <Verwaltung sichtToken={sichtToken} />
      ) : sichtToken && !ctx.istVerwaltung ? (
        <div className="karte"><h2>Sichtprüfung</h2><p>Dieser QR-Code ist für das Büro bestimmt. Bitte zeige ihn der prüfenden Person.</p>
          <button className="btn" onClick={() => (window.location.hash = '')}>Zu meinem Führerschein</button></div>
      ) : (
        <Fahrer fahrerId={ctx.fahrerId} />
      )}
    </Rahmen>
  )
}

function Rahmen({ children, session }) {
  const [menu, setMenu] = useState(false)
  return (
    <div className="app">
      <header className="kopf">
        <img src="/logo.png" alt="Ulrich Müller GmbH" className="logo" />
        {session && (
          <div className="kopf-rechts">
            <button className="btn-link" onClick={() => setMenu(!menu)} aria-label="Menü">☰</button>
            {menu && (
              <div className="menu" onMouseLeave={() => setMenu(false)}>
                <div className="menu-mail">{session.user.email}</div>
                <PasswortAendern />
                <button onClick={() => sb.auth.signOut()}>Abmelden</button>
              </div>
            )}
          </div>
        )}
      </header>
      <div className="titelzeile">Führerscheinkontrolle</div>
      <main>{children}</main>
      <footer className="fuss">Ulrich Müller GmbH · Gebäudetechnik Plus</footer>
    </div>
  )
}

function Laden() { return <div className="laden"><div className="spinner" /></div> }

function Login() {
  const [email, setEmail] = useState('')
  const [pw, setPw] = useState('')
  const [fehler, setFehler] = useState('')
  const [busy, setBusy] = useState(false)
  async function login(e) {
    e.preventDefault(); setBusy(true); setFehler('')
    const { error } = await sb.auth.signInWithPassword({ email: email.trim(), password: pw })
    if (error) setFehler(fehlerText(error))
    setBusy(false)
  }
  return (
    <form className="karte login" onSubmit={login}>
      <h2>Anmelden</h2>
      <label>E-Mail<input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required /></label>
      <label>Passwort<input type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} required /></label>
      {fehler && <div className="hinweis rot">{fehler}</div>}
      <button className="btn gross" disabled={busy}>{busy ? 'Anmelden …' : 'Anmelden'}</button>
      <p className="klein">Zugangsdaten erhältst du vom Büro.</p>
    </form>
  )
}

// 2FA (TOTP) – Pflicht für die Verwaltung
function Mfa({ onFertig }) {
  const [faktor, setFaktor] = useState(null) // { id, qr, secret, neu }
  const [code, setCode] = useState('')
  const [fehler, setFehler] = useState('')

  useEffect(() => {
    (async () => {
      const { data, error } = await sb.auth.mfa.listFactors()
      if (error) return setFehler(fehlerText(error))
      const verifiziert = data.totp.find((f) => f.status === 'verified')
      if (verifiziert) return setFaktor({ id: verifiziert.id, neu: false })
      for (const f of data.all.filter((f) => f.status !== 'verified')) await sb.auth.mfa.unenroll({ factorId: f.id })
      const r = await sb.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'Führerschein IQ ' + Date.now() })
      if (r.error) return setFehler(fehlerText(r.error))
      setFaktor({ id: r.data.id, qr: r.data.totp.qr_code, secret: r.data.totp.secret, neu: true })
    })()
  }, [])

  async function pruefen(e) {
    e.preventDefault(); setFehler('')
    const { error } = await sb.auth.mfa.challengeAndVerify({ factorId: faktor.id, code: code.trim() })
    if (error) return setFehler(fehlerText(error))
    onFertig()
  }

  if (!faktor) return <div className="karte">{fehler ? <div className="hinweis rot">{fehler}</div> : <Laden />}</div>
  return (
    <form className="karte login" onSubmit={pruefen}>
      <h2>Zwei-Faktor-Anmeldung</h2>
      {faktor.neu ? (
        <>
          <p>Für die Verwaltung ist 2FA Pflicht. QR-Code mit einer Authenticator-App scannen (z. B. Microsoft Authenticator):</p>
          <img className="mfa-qr" src={faktor.qr} alt="2FA QR-Code" />
          <p className="klein">Manuell: <code>{faktor.secret}</code></p>
        </>
      ) : <p>Bitte den 6-stelligen Code aus deiner Authenticator-App eingeben.</p>}
      <label>Code<input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} required /></label>
      {fehler && <div className="hinweis rot">{fehler}</div>}
      <button className="btn gross">Bestätigen</button>
    </form>
  )
}

// Erste Anmeldung mit Startkennwort: eigenes Kennwort ist Pflicht
function PflichtPasswort() {
  const [pw, setPw] = useState('')
  const [pw2, setPw2] = useState('')
  const [fehler, setFehler] = useState('')
  const [busy, setBusy] = useState(false)
  async function speichern(e) {
    e.preventDefault(); setFehler('')
    if (pw.length < 8) return setFehler('Bitte mindestens 8 Zeichen.')
    if (pw !== pw2) return setFehler('Die beiden Eingaben stimmen nicht überein.')
    if (pw === 'UM-Fahrer-2026!') return setFehler('Bitte ein eigenes Kennwort wählen, nicht das Startkennwort.')
    setBusy(true)
    const { error } = await sb.auth.updateUser({ password: pw, data: { pw_aendern: false } })
    setBusy(false)
    if (error) setFehler(/same|different/i.test(error.message) ? 'Bitte ein anderes Kennwort als das Startkennwort wählen.' : fehlerText(error))
  }
  return (
    <form className="karte login" onSubmit={speichern}>
      <h2>Willkommen!</h2>
      <p>Bitte lege jetzt dein eigenes Kennwort fest. Das Startkennwort gilt danach nicht mehr.</p>
      <label>Neues Kennwort<input type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} required /></label>
      <label>Kennwort wiederholen<input type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} required /></label>
      {fehler && <div className="hinweis rot">{fehler}</div>}
      <button className="btn gross" disabled={busy}>{busy ? 'Speichern …' : 'Kennwort speichern'}</button>
    </form>
  )
}

function PasswortAendern() {
  const [offen, setOffen] = useState(false)
  const [pw, setPw] = useState('')
  const [msg, setMsg] = useState('')
  if (!offen) return <button onClick={() => setOffen(true)}>Passwort ändern</button>
  return (
    <form className="menu-form" onSubmit={async (e) => {
      e.preventDefault()
      if (pw.length < 10) return setMsg('Mindestens 10 Zeichen.')
      const { error } = await sb.auth.updateUser({ password: pw })
      setMsg(error ? fehlerText(error) : 'Passwort geändert.'); if (!error) setPw('')
    }}>
      <input type="password" placeholder="Neues Passwort" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} />
      <button className="btn">Speichern</button>
      {msg && <div className="klein">{msg}</div>}
    </form>
  )
}
