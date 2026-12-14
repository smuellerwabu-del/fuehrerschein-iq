# Führerschein IQ – Handbuch

Ulrich Müller GmbH · Version 1.2.0 · 14.12.2026

Digitale Führerscheinkontrolle (Halterpflicht nach § 21 StVG) für alle Mitarbeiter mit Firmenfahrzeug. Läuft im Browser jedes Handys, lässt sich als App-Symbol auf den Startbildschirm legen.

## Funktionsumfang

**Fahrer (Handy)**
- Ampelstatus: gültig / fällig in X Tagen / überfällig / wird geprüft, plus Warnung wenn die Karte bald abläuft
- Selbstkontrolle in 4 geführten Fotos: Vorderseite, Rückseite, Hologramm schräg, Selfie mit Führerschein
- Nur Live-Kamera: Fotos älter als 10 Minuten (z. B. aus der Galerie) werden abgewiesen
- Selbsterklärung (kein Fahrverbot/Entzug) muss vor dem Absenden bestätigt werden
- Persönlicher QR-Code für die Sichtprüfung im Büro

**Verwaltung (Browser, 2FA-Pflicht)**
- Übersicht mit Kennzahlen (anklickbar als Filter), Suche
- Prüfen: Fotos ansehen (Klick = groß), 5 Prüfpunkte, Klassen + Ablaufdatum erfassen, Freigeben oder Ablehnen mit Grund
- Sichtprüfung vor Ort: QR-Code des Fahrers mit der normalen Handykamera scannen → Formular öffnet sich direkt. Alternativ in der Übersicht „👁 Sicht“
- Fahrer anlegen/bearbeiten, Intervall je Fahrer (Standard 6 Monate), inaktiv setzen
- „Fällige erinnern“: öffnet eine fertige E-Mail an alle fälligen Fahrer (BCC)
- Protokoll je Jahr: Export als CSV (Excel) und Druck/PDF als Nachweis für Versicherung und Behörden

**Datenschutz**
- Fotos liegen in einem privaten Speicher, nur die Verwaltung kann sie sehen
- Nach Freigabe oder Ablehnung werden die Fotos automatisch gelöscht, es bleibt nur das Ergebnis (Datum, Klassen, Gültigkeit, Prüfer)
- Fahrer sehen nur ihre eigenen Daten (in der Datenbank abgesichert, nicht nur in der Oberfläche)

## Einrichtung (einmalig)

### 1. Datenbank in Supabase (Projekt inventur-iq)
1. supabase.com öffnen → Projekt **inventur-iq** → links **SQL Editor** → **New query**
2. Inhalt von `supabase/001_fuehrerschein_iq.sql` komplett einfügen → **Run**
3. Ergebnis muss „Success. No rows returned“ sein. Das Skript kann gefahrlos erneut ausgeführt werden.

Alle Tabellen beginnen mit `fs_`, die Inventur-Tabellen werden nicht berührt.

### 2. Benutzer anlegen
Wie bei Inventur IQ: **Authentication → Users → Add user → Create new user**, E-Mail + Startpasswort, „Auto Confirm User“ an.

Für die **Verwaltung** zusätzlich im SQL Editor (E-Mail und Name anpassen):
```sql
insert into public.fs_rollen (user_id, name)
select id, 'Vorname Nachname' from auth.users where email = 'buero@u-mueller.de';
```
Beim ersten Öffnen der Verwaltung richtet die App 2FA ein (QR-Code mit Microsoft Authenticator o. ä. scannen).

Die **Fahrer** legst du danach direkt in der App an (Verwaltung → „+ Fahrer“). Die E-Mail muss mit dem Supabase-Login übereinstimmen; bei der ersten Anmeldung verknüpft sich das Konto automatisch.

Wer sowohl Verwaltung als auch Fahrer ist, sieht oben einen Umschalter.

### 3. Code auf GitHub
1. Neues **privates** Repository `fuehrerschein-iq` anlegen
2. In Codespaces den Inhalt des ZIPs hineinziehen (ohne `node_modules`)
3. Committen und pushen

### 4. Veröffentlichen auf Cloudflare Pages
1. Cloudflare → **Workers & Pages → Create → Pages → Connect to Git** → Repo `fuehrerschein-iq`
2. Framework preset: **Vite** · Build command: `npm run build` · Output directory: `dist`
3. **Environment variables** (Production):
   - `VITE_SUPABASE_URL` = Supabase → inventur-iq → Project Settings → API → Project URL
   - `VITE_SUPABASE_ANON_KEY` = dort der **publishable** (anon) Key – niemals den service_role Key
4. **Save and Deploy**. Optional eigene Domain, z. B. `fuehrerschein.u-mueller.de`
5. In Supabase → Authentication → URL Configuration die Pages-Adresse als **Site URL** eintragen

### 5. Für die Mitarbeiter
Link per SMS/WhatsApp/E-Mail verschicken. Auf dem Handy: Link öffnen → Teilen → „Zum Home-Bildschirm“ (iPhone) bzw. Menü → „App installieren“ (Android).

## Ablauf im Alltag
1. Fahrer erhält Erinnerung (Button „Fällige erinnern“), öffnet die App, macht 4 Fotos, sendet ab (ca. 2 Minuten)
2. Büro sieht unter **Prüfen** die rote Zahl, prüft, gibt frei → nächster Termin wird automatisch +6 Monate gesetzt
3. Neue Mitarbeiter und Zweifelsfälle: Original im Büro zeigen, QR-Code scannen, Sichtprüfung bestätigen
4. Einmal im Jahr bzw. auf Anfrage: **Protokoll** → PDF/CSV ablegen

## Rechtlicher Hinweis
Die Rechtsprechung verlangt die Kontrolle des Originals. Die Handy-Kontrolle mit Hologramm-Foto und Selfie ist gängige Praxis, aber eine Grauzone. Empfehlung: Erstkontrolle bei Einstellung und mindestens eine Kontrolle pro Jahr als Sichtprüfung vor Ort, die Zwischenkontrolle per Handy. Zur Absicherung eine schriftliche Dienstanweisung zur Führerscheinkontrolle (Meldepflicht bei Fahrverbot/Entzug) unterschreiben lassen.

## Dateien
| Datei | Zweck |
|---|---|
| `supabase/001_fuehrerschein_iq.sql` | Tabellen, Rechte, Speicher, Automatik |
| `supabase/002_fahrer_import_14.12.2026.sql` | Import Fahrer + Logins (Startkennwort `UM-Fahrer-2026!`) |
| `src/App.jsx` | Anmeldung, 2FA, Rollen, QR-Link |
| `src/Fahrer.jsx` | Handy-Ansicht und Foto-Assistent |
| `src/Verwaltung.jsx` | Übersicht, Prüfen, Sichtprüfung, Fahrer, Protokoll |
| `src/lib.js` | Supabase-Verbindung, Status-Logik, Bild-Komprimierung, CSV |
| `src/styles.css` | Gestaltung in UM-Blau |
| `public/` | Logo (transparent), App-Symbole, Manifest |

## Changelog
**1.2.0 (14.12.2026)** – Geschäftsstelle aus App und Datenbank-Pflichtfeldern entfernt (wird nicht genutzt). Import ohne Geschäftsstelle und Kennzeichen; bereinigt ggf. früher importierte Werte.

**1.1.0 (14.12.2026)** – Pflicht-Kennwortwechsel bei der ersten Anmeldung (Konten mit Startkennwort). Import-Skript `supabase/002_fahrer_import_14.12.2026.sql` für 22 Fahrer aus der Fuhrparkliste. Verständliche Meldung bei nicht freigeschaltetem Konto.

**1.0.0 (10.12.2026)** – Erste Version: Handy-Selbstkontrolle mit 4 Fotos, Sichtprüfung per QR, Verwaltung mit 2FA, automatische Fotolöschung, Protokoll-Export, halbjährliches Intervall.
