# Syke ja askeleet älykellosta

Syke ja askeleet näkyvät nopeuden vieressä: oikeassa yläkulmassa, tai oikeassa alakulmassa, kun subigoal tai subathon on käynnissä. Lukema näkyy vain, kun dataa tulee.

> **Tila:** syke on kokeiltu Denver SWC-187 -kellolla (Da Fit) StriimiLeiskan Android-sovelluksessa. Muut kellot, sykevyöt ja reitit A–C on testattu vain keinotekoisella datalla. Kokeile omasi ennen striimiä.

## Mitä tarvitset?

| Laite | Askeleet | Live-syke |
|---|---|---|
| Android-puhelin ja kello, joka tallentaa Health Connectiin (esim. Samsung, Fitbit, Garmin) | Reitti A, ilmainen | Reitti B |
| iPhone ja kello, joka tallentaa Apple Healthiin (esim. Apple Watch, Garmin) | Reitti A, sovellus 6,99 € kerran | Reitti C |
| Sykevyö tai kello, joka lähettää sykkeen Bluetoothilla | Reitti A, jos kellon sovellus tallentaa askeleet | Reitti B, ilmainen |

- **Askeleet eivät päivity joka sekunti.** StriimiLeiskan sovellus lukee ne Health Connectista kolmen minuutin välein. Life Dashboardissa väli on Androidilla vähintään 15 minuuttia. iPhone päättää hetken itse, usein kun avaat lukituksen. Life Dashboardissa on **Sync Now** heti lähettämiseen.
- **Askeleet ovat koko päivän summa**, eivät vain striimin aikana kertyneet.

## Helpoin tapa: Android-sovellus

StriimiLeiskan oma sovellus lukee askeleet Health Connectista ja sykkeen Bluetoothilla, joten reittejä A ja B ei tarvita. Se toimii Cloudflare-version kanssa. Asennus: [OHJE-ASENNUS.md](OHJE-ASENNUS.md).

1. Tarkista, että kellon oma sovellus tallentaa askeleet Health Connectiin.
2. Paina sovelluksessa **Ota askeleet käyttöön** ja salli askeleet, myös taustalla.
3. Laita sykkeen lähetys päälle kellosta tai pue sykevyö ja paina **Valitse sykevyö tai kello**.

### Da Fit -kello, esimerkiksi Denver

Google Fitiä tai Health Connectia ei tarvita. StriimiLeiska lukee sykkeen ja askeleet suoraan kellosta.

1. Yhdistä kello ensin Da Fit -sovellukseen niin kuin ennenkin ja pidä se ranteessa.
2. Paina StriimiLeiskassa **Valitse sykevyö tai kello** ja valitse kellosi nimi.
3. Kohtaa **Ota askeleet käyttöön** ei tarvita, koska askeleet tulevat kellosta. Jos se on päällä, kellon askelia käytetään vain, kun Health Connect on tyhjä.

Sovellus pyytää kelloa mittaamaan sykkeen noin 20 sekunnin välein, joten kellon akku kuluu nopeammin. Jos syke ei tule, sulje Da Fit ja yritä uudelleen. Syke on kokeiltu Denver SWC-187 -kellolla. Muita malleja ei ole kokeiltu.

Muut tavat ovat alla.

## Osoite ja avain

**Cloudflare-versio:** avaa asetussivusi ja etsi kohta **Kellon askeleet**. Siinä ovat osoite ja avain valmiina. Muuta ei tarvita, siirry reittiin A.

**Oman koneen versio:** tee ensin yhteys alla olevan kohdan mukaan. Osoite on `https://kone.verkko.ts.net/api/health`, ja avain on sana `Bearer`, välilyönti ja `sensorKey` tiedostosta `data/secrets.json`.

### Vain oman koneen versio: yhteys puhelimesta

Hub kuuntelee vain omaa konettaan. [Tailscale](https://tailscale.com/) tekee yksityisen yhteyden omien laitteidesi välille. Porttia ei avata internetiin.

1. Asenna Tailscale tietokoneelle ja puhelimeen ja kirjaudu molempiin samalla tilillä.
2. Aja tietokoneella:

   ```bash
   tailscale serve --bg 4747
   ```

3. Komento näyttää osoitteen, esimerkiksi `https://kone.verkko.ts.net`. Lisää se tiedostoon `config.json` ilman `https://`-alkua:

   ```json
   "publicHost": "kone.verkko.ts.net"
   ```

4. Käynnistä hub uudelleen. Osoitteesta pääsee vain kellon dataan, ei ohjauspaneeliin eikä overlayhin.

Pidä Tailscale päällä puhelimessa striimin ajan. Älä käytä komentoa `tailscale funnel`, koska se avaa osoitteen koko internetiin.

## Reitti A: askeleet

Sovellus on avointa lähdekoodia (MIT), eikä siinä ole tiliä tai kuukausimaksua.

1. Tarkista, että kellon oma sovellus tallentaa askeleet Health Connectiin (Android) tai Apple Healthiin (iPhone).
2. Asenna **Life Dashboard**:
   - **Android:** ilmaiseksi [F-Droidista](https://f-droid.org/packages/com.owen282000.lifedashboard/) tai [GitHubista](https://github.com/owen282000/life-dashboard-companion-app/releases/latest). Google Playssa 4,99 €.
   - **iPhone:** [App Store](https://apps.apple.com/app/id6824075761), nimellä Health Data for Home Assistant, 6,99 €.
3. Anna lupa vain askeliin. Muuta terveysdataa hub ei tarvitse.
4. Lisää **Health**-välilehdellä kohde (**Add destination**) ja osoitteeksi yllä oleva osoite, joka loppuu `/api/health`.
5. Lisää kohteelle otsake (**Headers**):
   - Nimi: `Authorization`
   - Arvo: avain, joka alkaa sanalla `Bearer`
6. Tallenna ja paina **Send test**. Testi tarkistaa yhteyden ja avaimen, mutta ei tuo askelia.
7. Aseta väliksi 15 minuuttia ja paina **Sync Now**. Askeleet tulevat ruudulle.

### Entä Google Fit tai kellon oma sovellus?

Niitä ei kytketä suoraan hubiin, vaan ne jakavat askeleet Health Connectiin, josta Life Dashboard lukee ne.

- **Google Fit:** sen kehittäjärajapinta loppuu vuoden 2026 lopussa, eikä uusia tunnuksia ole saanut 1.5.2024 jälkeen. Siksi hub ei käytä sitä. Jos Fit laskee askeleesi, kytke Fitin asetuksista synkronointi Health Connectiin.
- **Samsung Health, Garmin Connect, Fitbit:** kytke sovelluksen asetuksista Health Connect ja salli askeleet.
- **Muut, kuten Xiaomi, Amazfit, Huawei ja Polar:** katso sovelluksen asetuksista, löytyykö kohta Health Connect. Emme ole varmistaneet näitä.
- **Ei kelloa:** monissa puhelimissa askeleet saa myös puhelimen omasta laskurista, jos jokin sovellus tallentaa ne Health Connectiin.

Valitse yksi lähde askelille. Jos kaksi sovellusta laskee samat askeleet, katso Health Connectin asetuksista, kumpi on etusijalla.

## Reitti B: live-syke Bluetoothilla

Ei tiliä eikä erillistä sovellusta. Toimii sykevyöllä ja kellolla, jossa on sykkeen lähetys. Garminissa toiminnon nimi on yleensä *Broadcast Heart Rate*. Apple Watch ja useimmat Wear OS -kellot eivät lähetä sykettä näin ilman lisäsovellusta.

1. Laita sykkeen lähetys päälle kellosta.
2. Avaa Chromella tai Edgellä asetussivun osoite **Syke Bluetoothilla**. Oman koneen versiossa osoite näkyy hubin ikkunassa, ja siinä on `pulse.html`. Puhelimessa vaihda silloin alkuosan `http://localhost:4747` tilalle `https://kone.verkko.ts.net`.
3. Paina **Yhdistä kello** ja valitse laite.

Sivun pitää olla auki ja näkyvissä, ja kellon muutaman metrin päässä. **IRL-striimissä tarvitset siis yleensä toisen Android-puhelimen tai mukana kulkevan tietokoneen.** iPhonen Safari ei tue tätä.

## Reitti C: live-syke Pulsoidilla

**Vain oman koneen versiossa.** Cloudflare-versio ei tue tätä. Toimii Apple Watchilla ja monella muulla laitteella myös liikkeellä.

**Tämä maksaa:** Pulsoid antaa tunnuksen vain maksullisessa BRO-tilauksessa tai sen kokeilujaksolla. Syke kulkee Pulsoidin palvelimen kautta.

1. Asenna [Pulsoid](https://pulsoid.net/) ja yhdistä kello.
2. Luo tunnus sivulla <https://pulsoid.net/ui/keys>. Riittävä oikeus on `data:heart_rate:read`.
3. Luo projektin kansioon tiedosto `.env`:

   ```
   PULSOID_TOKEN=tunnus tähän
   ```

4. Käynnistä hub uudelleen komennolla `npm start`.

## Piilottaminen

`!health hide` piilottaa sykkeen, askeleet ja nopeuden, ja `!health show` palauttaa ne. Syke on terveystieto, ja katsojat voivat tallentaa sen.

- Syke himmenee eli sydän pysähtyy 20 sekunnin jälkeen ja katoaa 3 minuutin kuluttua viimeisestä lukemasta.
- Askeleet katoavat 12 tunnin kuluttua viimeisestä päivityksestä.

## Jos ei toimi

| Ongelma | Ratkaisu |
|---|---|
| Vastaus 401 | Avain on väärä. Arvon pitää alkaa `Bearer ` ja välilyönti. |
| Vastaus 403 (oma kone) | `publicHost` puuttuu tai on eri kuin osoite. Käynnistä hub uudelleen. |
| Vastaus 404 | Osoitteen lopusta puuttuu `/api/health`. |
| Ei yhteyttä (oma kone) | Tailscale on pois päältä puhelimessa tai tietokoneella. |
| Testi onnistuu, askelia ei näy | Paina **Sync Now** ja tarkista, että **Daily totals in payload** on päällä. |

## Oma laite tai sovellus

Lähetä `POST /api/health` otsakkeella `Authorization: Bearer <avain>` ja sisällöllä:

```json
{ "heartRate": 92, "steps": 12345 }
```

Kumpikin kenttä on valinnainen. Avaimella voi vain lähettää näitä tietoja, ei lukea mitään eikä ohjata striimiä.
