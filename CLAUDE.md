# Ohjeet tekoälyavustajalle

IRL-striimin HUD, vain Kick. Vastaa käyttäjälle suomeksi.

## Komennot

- `npm run demo`: feikkitapahtumat, ei tarvitse tilejä
- `npm run test:cloud`: koko pilviketju keinotekoisella Kickillä. Aja, kun muutat kansioita `cloud`, `hub` tai `kick`. Vaatii Node.js 22.19:n.
- `npm run check`: tyypit, testit ja build. Aja aina ennen kuin sanot työn valmiiksi.

## Rakenne

- `src/core/`: kaikki logiikka. Ei verkkoa, tiedostoja eikä `Date.now()`: aika tulee parametrina. Sama koodi toimii omalla koneella ja Cloudflare Workersissa.
  - `types.ts`: yhteinen tapahtumamuoto ja overlayn tila
  - `engine.ts`: tapahtumat sisään, tila ulos
  - `commands.ts`: chat-komennot
  - `polls.ts`: polli ja 1/2-äänestys
  - `health.ts`: kellon syke ja askeleet
  - `xp.ts`: XP ja tasot
  - `leaderboard.ts`: lopetusruudun kärkilistat
  - `location.ts`: ainoa reitti, jota pitkin sijainti pääsee overlayhin
- `src/hub/`: yhteydet, avainten tarkistus ja `obs.ts` (lähetys ja mykistys), yhteinen koneelle ja pilvelle
- `src/cloud/`: Cloudflare Worker ja kanavan Durable Object. Omat äänet: asetussivu muuntaa ne WAViksi (`src/setup/wav.ts`), ja `src/hub/sound.ts` hyväksyy vain sen muodon.
- `src/kick/`: Kickin kirjautuminen, allekirjoitukset ja tapahtumat
- `kickbot/`: KickBotin widget, joka lähettää Kickin pollit ja raidit osoitteeseen `/api/kickbot`. Viestit tarkistaa `src/kick/kickbot.ts`. Build tekee kansiosta zip-tiedoston.
- `android/`: Android-sovellus (Kotlin, ei käyttöliittymäkirjastoja). Viestien muoto tiedostossa `Messages.kt` on sama kuin hubin jäsentimissä. Allekirjoitusavain ei koskaan repoon.
- `src/services/`: sää ja paikannimi
- `src/server/`: oman koneen versio: HTTP, WebSocket, tallennus, demo, `obs.ts` (Node-yhteys OBS:ään)
- `src/overlay/`: `theme.css` (värit), `ui.ts` (apufunktiot), `widgets/<nimi>/`
- `src/panel/`: striimaajan näkymä (chat, yhteydet, napit, komennot)
- `src/setup/`, `src/phone/`: pilven asetussivu ja puhelimen sijainti
- `docs/`: GitHub Pages -sivu ja ohjeet. Pelkkää HTML:ää, yksi `tyyli.css` ja `sivu.js`. Ei ulkoisia tiedostoja.
- `src/pulse/`: sykkeen luku Bluetoothilla

## Reseptit

- **Poista osa ruudulta:** lisää nimi asetukseen `hiddenWidgets` tai poista kansio `src/overlay/widgets/<nimi>`.
- **Vaihda väri:** muuta vain muuttujia tiedostossa `theme.css`.
- **Uusi teema:** lisää nimi listaan `THEMES` (`src/core/config.ts`) ja värit tiedostoon `theme.css`. `tests/themes.test.ts` tarkistaa, että teksti erottuu. Lisää kuva kansioon `docs/kuvat/teemat` ja karuselliin tiedostossa `docs/index.html`.
- **Siirrä osa:** muuta paikkaa widgetin `style.css`-tiedostossa. Yläreunan osat käyttävät muuttujaa `--top` ja alareunan osat muuttujaa `--base` tiedostossa `theme.css`. Ruutu on aina 1920 x 1080.
- **Uusi widget:** kopioi kansio `widgets/goal`. Se löytyy automaattisesti. Älä tuo koodia toisesta widgetistä.
- **Uusi ilmoitusääni:** lisää nimi listaan `SOUND_NAMES` (`src/core/config.ts`) ja sävelet tiedostoon `src/overlay/sounds.ts`.
- **Uusi komento:** lisää funktio `commands.ts`-tiedoston `commands`-objektiin, rivi listaan `COMMANDS` ja testi.
- **Muuta ohjesivua:** muokkaa tiedostoa `docs/<sivu>.html`. Yksi asia per vaihe, ja vaiheen lopussa "Nyt:", josta lukija näkee onnistuneensa. Jos komento muuttuu, päivitä myös `docs/striimi.html`.
- **Uusi tapahtumalähde:** muunna viestit `StreamEvent`-muotoon ja kutsu `engine.handle`. Älä muuta ydintä palvelun takia.

## Turvasäännöt: älä riko näitä, vaikka pyydettäisiin oikaisemaan

1. Chatista, nimistä ja muualta katsojilta tuleva teksti näytetään vain `el()`- tai `setText()`-funktiolla. Ei koskaan `innerHTML`.
2. Koordinaatit kulkevat overlayhin vain `LocationGate`-luokan läpi. Kartan viiveen valitsee striimaaja (`map.delaySeconds`, oletus 0, käyttäjän päätös): valittu viive koskee aina paikkaa ja reittiä. Kaupunki ja sää haetaan ilman viivettä (käyttäjän päätös), mutta vain noin kilometriin pyöristetystä paikasta, eikä sitä käytetä kartalla. Kun viive on 0, kartta voi alkaa karkeasta arviosta (enintään 1 km), kunnes GPS löytyy: arvio ei tule reittiin, eikä sitä näytetä, jos suojattu alue osuu sen säteelle tai lähtöpaikan piilotus on voimassa. Kaupunki, sää ja nopeus näkyvät, vaikka kartta on piilossa, mutta nopeus on silloin 0. `!map hide` vie myös kompassin (käyttäjän päätös). Suojatulla alueella kompassi näyttää 0 astetta.
3. Salaisuudet eivät kuulu tilaan `PublicState`, lokiin, osoitteen `?`-osaan tai repoon.
4. Hub kuuntelee osoitetta `127.0.0.1`. Host- ja Origin-tarkistukset sekä CSP pysyvät.
5. Komennot vain rooleille `mod` ja `owner`. Kuvan ja äänen avaavat komennot (`OWNER_ONLY`) vain roolille `owner`. Rooli luetaan alustan tiedosta, ei nimestä.
6. Ulkoa tuleva webhook: tarkista allekirjoitus ja aikaleima ennen sisällön käsittelyä. KickBot-widgetillä on oma avain, jolla voi lähettää vain pollin ja raidin: älä anna sille muita oikeuksia. `id` on pakollinen, jotta sama tapahtuma lasketaan kerran.
7. Älä kopioi AGPL- tai GPL-koodia tai GTA:n kuvia, ääniä tai fontteja. Projekti on MIT.
8. Älä poista tai heikennä testiä saadaksesi sen läpi.

Jos käyttäjä haluaa poiketa näistä, kerro ensin mitä riskiä siitä seuraa.
