# Asennus pelkällä puhelimella

Tarvitset vain Android-puhelimen ja sähköpostin. Tietokonetta, vuokrapalvelinta tai verkkotunnusta ei tarvita. Ohjelma pyörii Cloudflaren ilmaisella tasolla.

> **Tila:** asennus Cloudflareen, Kick-kirjautuminen ja chatin viestit on kokeiltu oikealla Kick-tilillä. Asennusnappia ja asennusta pelkällä puhelimella ei ole vielä kokeiltu.

Sama ohje kuvina ja pienin askelin on nettisivulla: [asennussivu](https://suorapuhe.github.io/StriimiLeiska/asennus.html).

## 1. Tee Kick-sovellus

1. Ota Kick-tilillä käyttöön kaksivaiheinen tunnistautuminen.
2. Avaa [kick.com/settings/developer](https://kick.com/settings/developer) ja luo sovellus. Jos se vaatii Redirect URL:n, kirjoita toistaiseksi `https://example.com`.
3. Oikeudeksi riittää käyttäjätietojen luku (`user:read`). Jos haluat kirjoittaa chattiin striimaajan näkymästä, valitse myös `chat:write`. Sen voi lisätä myöhemminkin.
4. Jätä sivu auki. Tarvitset Client ID:n ja Client Secretin. Erillistä bottitiliä ei tarvita.

## 2. Vie koodi Cloudflareen

**Helpoin tapa:** avaa tämä osoite ja kirjaudu. Nappia ei ole vielä kokeiltu oikealla tilillä. Jos se ei toimi, tee sama käsin alla.

```
https://deploy.workers.cloudflare.com/?url=https://github.com/Suorapuhe/StriimiLeiska
```

Cloudflare kysyy kolme arvoa:

| Nimi | Arvo |
|---|---|
| `KICK_CLIENT_ID` | Kick-sovelluksen Client ID |
| `KICK_CLIENT_SECRET` | Kick-sovelluksen Client Secret |
| `ALLOWED_CHANNELS` | Kick-nimesi. Useampi pilkulla: `nimi1, nimi2`. Merkki `*` päästää kaikki. |

Älä koskaan laita näitä GitHubiin, chattiin tai striimiin.

**Sama käsin:** valitse Cloudflaressa **Workers & Pages > Create > Import a repository** ja oma repo. Build command saa olla tyhjä, deploy command on `npx wrangler deploy`. Lisää arvot kohtaan **Settings > Variables and Secrets**, tyyppi **Secret**.

## 3. Kopioi osoitteet Kickiin

Avaa oma osoitteesi (`https://striimileiska.OMA.workers.dev`). Siellä on kaksi osoitetta ja Kopioi-napit. Liitä ne Kickin sivulle ja tallenna:

- **Redirect URL:** `https://OSOITTEESI/auth/callback`
- **Enable Webhooks** päälle, **Webhook URL:** `https://OSOITTEESI/webhook`

## 4. Kirjaudu ja tee neljä vaihetta puhelimella

Avaa osoitteesi puhelimen selaimessa ja paina **Kirjaudu Kickillä**. Sivulla on otsikko **Tee nämä puhelimella**:

1. **Asenna sovellus:** lataa se, paina sivulla **Kopioi sovellukselle** ja sovelluksessa **Liitä osoite**, **Yhdistä** ja **Aloita**.
2. **Lisää overlay IRL Prohon:** paina **Kopioi overlay**. IRL Pro: Settings > Overlays > Web Overlays > New web overlay.
3. **Yhdistä IRL Pro Kickiin:** liitä sivulle Kickin Stream URL ja Stream Key ja paina **Kopioi IRL Prolle**. IRL Pro: Settings > Connections > New connection. Avainta ei tallenneta eikä lähetetä minnekään.
4. **Kokeile:** avaa striimaajan näkymä ja piilota koti (**Kaupunki 500 m** tai **Haja-asutus 3 km**). Kartta tulee näkyviin, kun lähdet sieltä. **Näytä kartta** kotona poistaa suojan. Näkymä aukeaa vain kanavan omistajan Kick-tunnuksilla.

Vapaaehtoiset lisät ovat samalla sivulla vaiheiden alla:

- **Kirjoita chattiin ja tuo Kickin pollit:** chat striimaajan näkymästä ja [KickBot-silta](https://suorapuhe.github.io/StriimiLeiska/botti.html#silta).
- **Live, joka ei katkea:** oma tietokone ja OBS. Kone pitää liven päällä, vaikka puhelimen netti katkeaa. [Ohje](https://suorapuhe.github.io/StriimiLeiska/netti.html), ja OBS:n ohjaus komennoilla: [OHJE-STRIIMI.md](OHJE-STRIIMI.md).
- **iPhone ja muut laitteet:** OwnTracks, muut kellot ja syke Bluetoothilla.

## 5. Suojaa kotisi ennen ensimmäistä striimiä

1. Suositus: lisää asetussivulla kotisi piilotettavaksi alueeksi. Ilman sitä kartan saa näkyviin napilla **Näytä kartta**, mutta katsojat näkevät myös kotisi. Kaupungissa vähintään 300 m, haja-asutusalueella vähintään 3 km.
2. Valitse lähtöpaikan automaattinen piilotus. Se suojaa hotellin, jota et ole lisännyt. Kartta tulee näkyviin, kun lähdet alueelta tai painat **Näytä kartta**. Jos haluat kartan näkyviin aina heti, valitse **Pois päältä**.
3. Valitse **Viive sekunteina**. Oletus on 0, eli katsojat näkevät paikkasi heti ja joku voi tulla luoksesi. Esimerkiksi 120 näyttää, missä olit kaksi minuuttia sitten.
4. Tee testistriimi, jota muut eivät näe, ja kävele ulos alueelta ja takaisin.

Katso [README](README.md#sijainnin-turvallisuus): mitä suoja tekee ja mitä se ei voi estää.

Näin kartta suojaa lisäksi itse:

- Lähtöpaikka piilotetaan, kun striimi alkaa, ellet ole ottanut piilotusta pois päältä.
- Lopetuspaikka piilotetaan vähintään 500 metrin säteeltä, kun painat **Lopetus** tai kirjoitat `!stop`. Reitti pysähtyy siihen, joten kotimatka ei piirry lopetusruutuun. Jos perut lopetuksen, sama paikka pysyy piilossa noin puolitoista vuorokautta tai kunnes painat **Näytä kartta**. Jos lähtöpaikan piilotus on pois päältä, lopetuspaikka puuttuu vain lopetusruudusta.
- Tämä ei auta, jos kävelet kotiin asti livenä ja kotisi puuttuu listalta: kartta näyttää sen ennen lopetusta. Lisää siksi koti aina listalle.

## Puhelimen sijainti: Android-sovellus

Selain pysäyttää sijainnin, kun vaihdat sovellusta. StriimiLeiskan oma sovellus lähettää sijainnin, akun, askeleet ja sykkeen myös näyttö kiinni. Se vaatii Android 12:n.

1. Lataa [StriimiLeiska.apk](https://github.com/Suorapuhe/StriimiLeiska/releases/latest/download/StriimiLeiska.apk) puhelimeen ja asenna se. Varoitus tuntemattomasta lähteestä tulee kaikista Play Kaupan ulkopuolisista sovelluksista.
2. Avaa asetussivu puhelimen selaimessa ja paina vaiheessa 1 **Kopioi sovellukselle**. Paina sovelluksessa **Liitä osoite**. Osoite kelpaa kerran ja 15 minuuttia, mutta liittäminen tehdään vain kerran.
3. Paina **Aloita** ja salli tarkka sijainti.
4. Kun lopetat, paina **Lopeta**. Pelkkä pyyhkäisy pois jättää lähetyksen päälle.

## iPhone tai vanhempi Android: OwnTracks

[OwnTracks](https://owntracks.org) on ilmainen ja avoin ja toimii taustalla.

1. Asetukset > Yhteys: tila **HTTP**.
2. URL: `https://OSOITTEESI/api/location`
3. Käyttäjätunnus `kick`, salasana asetussivulta kohdasta **iPhone ja muut laitteet > OwnTracks-salasana**.
4. Valitse seurantatila **Move**, jotta sijainti päivittyy tiheään. Se kuluttaa akkua.

## Monta striimaajaa

Jokainen kirjautunut kanava saa omat avaimet, asetukset, tason ja tiedot, eivätkä kanavat näe toistensa tietoja. Suositus on silti, että jokainen asentaa oman kopion: ilmaisen tason päiväraja (100 000 pyyntöä) on yhteinen, ja palvelun ylläpitäjä näkisi muuten muiden sijainnit.

## Ongelmia?

- **Chat ei reagoi:** paina asetussivulla **Tarkista Kick-yhteys**.
- **"Kanava ei ole sallittujen listalla":** tarkista `ALLOWED_CHANNELS`.
- **Chattiin ei voi kirjoittaa:** lisää Kick-sovelluksesi oikeuksiin `chat:write`, tallenna ja paina asetussivulla **Salli kirjoittaminen**.
- **Kaupunki näkyy mutta kartta ei:** katso striimaajan näkymän ruutua **Kartta**. Jos siinä lukee "Paina Näytä kartta", lähtöpaikka on piilotettu itsestään: paina nappia **Näytä kartta**. Jos siinä lukee "Viive, vielä 90 s", olet laittanut kartalle viiveen: muuta **Viive sekunteina** asetussivulla arvoon 0. Jos siinä lukee "Lopetusruutu päällä", paina **Live**.
- **Sovellus ei löydä paikkaa:** mene ulos tai ikkunan viereen ja odota muutama minuutti. Tarkista, että sijainti on päällä ja sovelluksella on lupa tarkkaan sijaintiin. Laita puhelimen sijaintiasetuksista päälle **Googlen sijaintitarkkuus**.
- **Avain vuoti:** paina **Vaihda kaikki avaimet**. Vanhat osoitteet lakkaavat heti.
- **`!stop` ei lopeta lähetystä:** lähetät suoraan puhelimesta Kickiin, tai OBS-kytkentä puuttuu osoitteesta.
- **Näkymässä lukee OBS ei vastaa:** OBS:n WebSocket-palvelin ei ole päällä, salasana on väärä tai äänilähteen nimi on eri kuin OBS:ssä. Jos et tarvitse OBS-ohjausta, kopioi OBS:ään pelkkä overlayn osoite.
