# StriimiLeiska

Avoin, pelityylinen HUD Kickin IRL-striimeihin. Sää, sijainti, kello, akku, kääntyvä kartta, subigoal, subathon, tehtävät, äänestykset, syke, askeleet, XP ja tasot samassa overlayssa. Asennus ja striimi onnistuvat pelkällä Android-puhelimella: tietokonetta ei tarvita.

**[Avaa ohjesivu](https://suorapuhe.github.io/StriimiLeiska/)**: asennus pelkällä puhelimella vaihe kerrallaan, vapaaehtoinen oma striimipalvelin, striimireppu, KickBot ja striimipäivän lista.

**[Lataa Android-sovellus](https://github.com/Suorapuhe/StriimiLeiska/releases/latest/download/StriimiLeiska.apk)** (Android 12 tai uudempi)

[![Asenna Cloudflareen](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/Suorapuhe/StriimiLeiska)

![StriimiLeiska ruudulla: kompassi, kartta, sää, subigoal, syke ja XP](docs/kuvat/hud.webp)

> **Tila:** asennus Cloudflareen, Kick-kirjautuminen ja chatin viestit on kokeiltu oikealla Kick-tilillä. Overlay ja kartta on kokeiltu OBS 33:ssa Linuxissa ja syke Denver SWC-187 -kellolla. Asennusnappi, asennus pelkällä puhelimella, Kickin oma polli ruudulla ja pitkä striimi ulkona ovat vielä kokeilematta. Muut osat on testattu keinotekoisella Kickillä.

## 9 teemaa

![Yhdeksän teemaa vuorotellen saman kadun päällä](docs/kuvat/teemat.webp)

Liikennekyltti, Ruusukulta, Laventeli, Auringonlasku, Revontulet, Smaragdi, Jääkristalli, Musta ja kulta ja Tumma pelipaneeli. Teema vaihtaa koko overlayn: kartan, pollit, ilmoitukset ja lopetusruudun. Vaihda se asetussivulla kohdassa **Ulkoasu**. [Selaa kuvia ohjesivulla](https://suorapuhe.github.io/StriimiLeiska/#teemat).

### Piilota, mitä et tarvitse

Striimaajan näkymän kohdassa **Mitä ruudulla näkyy** on nappi jokaiselle osalle. Samat valinnat ovat asetussivulla.

| Osa | Kun piilotat sen | Komento |
|---|---|---|
| Kompassi | Kello ja sää nousevat ylemmäs | `!compass hide` |
| Syke, askeleet ja nopeus | Koko laatikko lähtee | `!health hide` |
| Tasot ja XP | Kartta, 1/2-äänestys ja syke laskeutuvat alemmas | `!levels hide` |
| Kartta | Kompassi lähtee samalla ja palaa kartan mukana | `!map hide` |

## Kolme tapaa käyttää

| Tapa | Kenelle |
|---|---|
| **Cloudflare, ilmainen** | Oikeaan striimiin. Pelkkä puhelin riittää. Ohje: [OHJE-ASENNUS.md](OHJE-ASENNUS.md) |
| **Cloudflare ja oma tietokone** | Vapaaehtoinen lisä: OBS pitää liven päällä, vaikka puhelimen netti katkeaa. [Ohje](https://suorapuhe.github.io/StriimiLeiska/netti.html) |
| **Pelkkä oma kone** | Demo ja muokkaus. Kick toimii vain Cloudflare-versiossa. |

## Mistä tiedot tulevat

| Tieto | Lähde | Hinta |
|---|---|---|
| Chat, seuraajat, subit, lahjasubit, Kicksit, katsojat | Kickin virallinen rajapinta | ilmainen |
| Kickin oma `/poll` ja raidit | Ilmainen silta KickBotin kautta, [ohje](https://suorapuhe.github.io/StriimiLeiska/botti.html#silta) | ilmainen, valinnainen |
| Kartta | OpenFreeMap ja OpenStreetMap | ilmainen |
| Kaupunki ja sää | Nominatim ja Open-Meteo, varalla Photon ja MET Norway | ilmainen, Open-Meteo ei-kaupalliseen käyttöön |
| Sijainti, akku, askeleet ja syke | oma puhelin ja kello | ilmainen |

Ainoa rahalahja on Kicks. Muita lahjoituspalveluja ei käytetä.

## Mitä OBS tekee ja mitä StriimiLeiska

OBS on vapaaehtoinen. Pelkällä puhelimella striimisovellus tekee sen työn. Jos käytät OBS:ää, OBS tekee kaiken kuvalle ja äänelle: lähetyksen, kamerat, mikserin, melunpoiston ja tallennuksen. StriimiLeiska ei tee näitä uudelleen. Se tuo sen, mitä OBS ei tiedä: Kickin tapahtumat, kartan, sään, sykkeen, tavoitteet, äänestykset ja subathon-kellon. Halutessasi se ohjaa OBS:stä sitä, mikä pitää onnistua puhelimella kesken kävelyn: lähetys päälle ja pois, jumiin jääneen kuvan uudelleenkäynnistys (`!fix`) ja mikki kiinni taukoruudun ajaksi. Muuten mykistä mikki striimisovelluksen omasta napista.

## Äänet

Seuraajalle, tilaajalle, lahjatilaukselle, Kickseille, raidille ja tehtävälle tai uudelle tasolle voi valita oman äänen tai hiljaisuuden. Valinta tehdään asetussivulla, jossa äänen voi myös kuunnella. Napilla **Oma ääni…** lisäät oman tiedoston, esimerkiksi MP3:n: siitä soi enintään 10 sekuntia. Selain muuntaa tiedoston ennen lähetystä, joten alkuperäinen tiedosto ja sen nimi pysyvät koneellasi. Ääni tallentuu omaan Cloudflareesi. Käytä vain ääniä, joihin sinulla on lupa. Omat äänet toimivat Cloudflare-versiossa. Omalla koneella valinta on asetuksissa kohdassa `sounds`: `kilahdus`, `kolikko`, `kassa`, `fanfaari`, `nousu`, `kumu` tai `off`, ja `volume` on 0–100. Äänet tehdään koodilla (`src/overlay/sounds.ts`), joten niissä ei ole tekijänoikeuksia.

## Kokeile demoa

Tarvitset [Node.js](https://nodejs.org/) -version 20.19 tai uudemman.

```bash
npm ci
```

```bash
npm run demo
```

Ikkunaan tulostuu kolme osoitetta: OBS-lähde, esikatselu selaimeen ja ohjauspaneeli. Lisää ensimmäinen OBS:ään selainlähteeksi koossa 1920 x 1080.

**Älä näytä osoitteita striimissä.** Niissä on avain. Jos avain vuotaa, sulje ohjelma, poista `data/secrets.json` (demossa `data/demo/secrets.json`) ja käynnistä uudelleen.

## Komennot

Sama lista on striimaajan näkymässä kohdassa **Kaikki komennot**. Vain striimaaja ja moderaattorit voivat käyttää komentoja. `!start`, `!live`, `!brb`, `!stop` ja `!xp` ovat vain striimaajalla: [OHJE-STRIIMI.md](OHJE-STRIIMI.md).

| Komento | Toiminta |
|---|---|
| `!addgoal Löydä korvapuusti` | Lisää tehtävän, enintään 20. Ruudulla näkyy viisi kerrallaan, ja pidempi lista vierii itse. |
| `!tasks`, `!tasks hide` | Näyttää tehtävät 30 sekuntia tai piilottaa ne. Moderaattori voi näyttää ne uudelleen 5 minuutin päästä, striimaaja milloin vain. |
| `!goal1done`, `!goal1undo`, `!goal1remove` | Merkitsee tehdyksi (+250 XP), peruu (ottaa XP:n pois) tai poistaa |
| `!map hide`, `!map show` | Piilottaa tai näyttää kartan ja kompassin. Kaupunki, sää ja nopeus näkyvät silti, mutta nopeus on nollassa. |
| `!vote`, `!vote 60`, `!vote stop` | 1/2-äänestys. Alkaa myös itsestään, kun kolme eri katsojaa kirjoittaa 1 tai 2 |
| `!poll Minne? Satama, Tori` | Polli, chat vastaa A, B, C |
| `!start`, `!live`, `!brb`, `!stop` | Aloitus, kuva auki, tauko ja lopetus. Jos OBS-ohjaus on kytketty, lähetys alkaa ja loppuu samalla ja mikki on mykkä, kun kuva on piilossa. |
| `!poll stop` | Lopettaa pollin |
| `!health hide`, `!health show` | Piilottaa tai näyttää sykkeen, askeleet ja nopeuden |
| `!compass hide`, `!compass show` | Piilottaa tai näyttää kompassin. Se näkyy vain, kun kartta on päällä. |
| `!levels hide`, `!levels show` | Poistaa tasot käytöstä tai palauttaa ne. Piilossa XP:tä ei kerry. |
| `!subathon start`, `pause`, `resume`, `off`, `add 10` | Subathon-kello |
| `!subs 68` | Asettaa subien määrän |
| `!happyhour2`, `!happyhour off` | Tuplaa tuen tuoman subathon-ajan tunniksi |
| `!xp 12000` | Vain striimaaja: asettaa XP:n kokonaismäärän, `!xp 0` nollaa |
| `!cam` | Kehys toiselle kameralle oikeaan alakulmaan. Sama uudelleen poistaa. |
| `!fix` | Vain OBS:n kanssa: käynnistää puhelimen kuvan ja äänen uudelleen, jos ääni jää jälkeen |
| `!calm` | Piilottaa sivujen paneelit |
| `!newstream` | Tyhjentää reitin, kärkilistat ja tehtävät |

Polli ja 1/2-äänestys voivat olla auki yhtä aikaa: `1` ja `2` lasketaan 1/2-äänestykseen, kirjaimet A–E polliin. Kickin oma `/poll` tulee `!poll`-pollin tilalle.

## Asetukset

Kopioi `config.example.json` nimelle `config.json` ja käynnistä komennolla `npm start`.

- `hiddenWidgets`: piilotettavat osat, esimerkiksi `["missions", "compass"]`. Nimet ovat kansioita paikassa `src/overlay/widgets`.
- `startSeconds`, `endSeconds`: aloitus- ja lopetusruudun kesto
- `obs`: OBS:n ohjaus, vapaaehtoinen, katso [OHJE-STRIIMI.md](OHJE-STRIIMI.md)
- `chatIgnore`: botit, joita ei lasketa kovimpiin chattaajiin
- `theme`: `kyltti` (oletus), `ruusukulta`, `laventeli`, `auringonlasku`, `revontulet`, `smaragdi`, `jaakristalli`, `mustakulta` tai `peli`
- `missions`: `command` (tehtävät näkyvät komennolla `!tasks`), `always` (aina), `subathon` (koko subathonin ajan) tai `off`
- `feedSeconds`: kuinka kauan uusi tukija näkyy vasemmassa yläkulmassa (60 s, 0 = kunnes uudempi tulee)
- `taskSeconds` ja `taskCooldownSeconds`: kuinka kauan `!tasks` näyttää listan (30 s) ja moderaattorin jäähy (300 s)
- `xp`: XP:n määrät, katso alta. `"enabled": false` poistaa tasot.
- `subathon`: ajat sekunteina. Oletuksena 500 Kicksiä, subi ja lahjasubi tuovat kukin 5 minuuttia.
- `map.delaySeconds`: kartan viive sekunteina. 0 = ei viivettä (oletus).
- `map.enabled`: kartta on oletuksena pois. Se vaatii vähintään yhden alueen kohtaan `map.privacyZones`, esimerkiksi `{ "lat": 60.1, "lon": 24.9, "radiusM": 500 }`.

## XP ja tasot

| Tapahtuma | XP |
|---|---|
| 1 askel | 1 |
| Suoritettu tehtävä | 250 |
| 1 subi tai lahjasubi | 10 |
| 100 Kicksiä | 2 |

Taso 2 vaatii 1 000 XP:tä ja jokainen seuraava taso 500 enemmän kuin edellinen. XP säilyy striimistä toiseen, myös komennon `!newstream` jälkeen. Samat askeleet lasketaan vain kerran. Lopetusruudun XP on vain tältä striimiltä: ennen sitä kävellyt askeleet näkyvät tasossa, eivät siinä.

Syke, askeleet ja nopeus ovat yhtenä boksina oikeassa alakulmassa, tai oikeassa yläkulmassa, kun subigoalia tai subathonia ei ole. Taso ja XP ovat viivana koko alareunan leveydellä. Vasemmassa yläkulmassa ovat kolme uusinta tukijaa. Nopeus tulee puhelimen GPS:stä, ei arviosta: jos GPS ei mittaa varmaa liikettä, nopeus on 0. Android-sovelluksen kanssa nopeus ja suunta päivittyvät noin sekunnissa, ja liikkeelle lähtö näkyy noin kolmessa sekunnissa. Kun kartta on piilossa, nopeus on nollassa. Komento `!map hide` piilottaa myös kompassin.

## Syke ja askeleet

Askeleet tulevat kellosta, joka laskee ne käden liikkeestä. Auto-, bussi- tai junamatka ei siis lisää askelia, vaikka puhelin liikkuu. Lopetusruudun matka lasketaan GPS:stä, ja siinä ovat yhdessä kävely, pyöräily ja kyydit.

Ohje kellon kytkemiseen: [OHJE-ALYKELLO.md](OHJE-ALYKELLO.md).

## Android-sovellus

Kansiossa `android/`. Se lähettää sijainnin, akun, askeleet ja sykkeen näyttö kiinni ja avaa striimaajan näkymän. Avaimet ovat puhelimessa salattuina, yhteys on aina HTTPS, eikä sovelluksessa ole mainoksia, seurantaa tai Googlen palveluja. Kuvaa se ei lähetä: sen tekee striimisovellus.

Oma APK: asenna JDK 21 ja Android SDK ja aja kansiossa `android`:

```bash
./gradlew testDebugUnitTest lintDebug assembleDebug
```

## Sijainnin turvallisuus

Livesijainti on oikea riski. Lue tämä ennen kuin kytket kartan päälle.

Kartta on aluksi pois. Se tulee näkyviin, kun painat striimaajan näkymässä **Näytä kartta** tai suojaat jonkin paikan. Suojat ovat vapaaehtoisia. Jos avaat kartan ilman suojaa, katsojat näkevät missä olet, myös kotona. Lopetusruutu ei silti näytä kotia.

**Mitä suoja tekee**

- Piilotetulla alueella koordinaatteja, reittiä ja nopeutta ei lähetetä overlayhin lainkaan. Kartta katoaa.
- Striimin lähtöpaikka (koti, hotelli) piilotetaan itsestään, vaikka et olisi lisännyt sitä. Kartta tulee näkyviin, kun lähdet alueelta tai painat **Näytä kartta**. Säde on valittavissa: kaupunki 400 m, haja-asutus 3 km tai pois päältä.
- Striimaajan näkymän napit **Kaupunki 500 m** ja **Haja-asutus 3 km** piilottavat nykyisen paikan heti ja poistavat jo näkyneen reitin sieltä.
- Alueen keskipiste siirretään satunnaisesti, joten kotia ei voi laskea kohdasta, jossa kartta katoaa.
- Kompassi ja nopeus näkyvät aina, mutta piilotetulla alueella molemmat ovat nollassa. Käännöksistä ja nopeudesta voisi muuten laskea reitin ovelle.
- **Kartassa ei ole oletuksena viivettä.** Katsojat näkevät tarkan paikkasi heti, joten joku voi tulla luoksesi kesken striimin. Voit itse laittaa viiveen asetussivun kohdasta **Viive sekunteina**. Esimerkiksi 120 näyttää, missä olit kaksi minuuttia sitten. Kaupunki ja sää tulevat aina heti.
- Kun viive on 0, kartta alkaa heti karkeasta arviosta (enintään 1 km) ja tarkentuu, kun GPS löytyy. Arviota ei näytetä, jos suojattu alue osuu sen säteelle tai lähtöpaikan piilotus on voimassa. Reittiin ja matkaan kelpaa vain vähintään 200 metrin tarkkuus.
- Jos GPS katkeaa, kartta jää viimeiseen paikkaan enintään 2 tunniksi. Jos puhelimelta ei kuulu mitään, kartta poistuu 30 minuutissa.
- Sovelluksen **Lopeta** ja striimaajan näkymän **Lopeta keräys** poistavat kaikki tiedot ruudulta heti. Jos pakotat sovelluksen kiinni painamatta Lopeta, kartta voi näkyä vielä 30 minuuttia.

**Mitä se ei voi estää**

- Kuva paljastaa usein enemmän kuin kartta: kadunnimet, talot ja näkymä ikkunasta. Käytä `!brb`-ruutua kodin lähellä.
- Kaupunki ja sää näkyvät aina. Hyvin pienellä paikkakunnalla jo nimi voi riittää.
- Sää- ja paikannimipalvelut (Open-Meteo, MET Norway, OpenStreetMap ja Photon) saavat sijainnin noin kilometrin tarkkuudella.
- Karttakuvat haetaan OpenFreeMapista, joten se näkee, mitä aluetta katsotaan.
- Lupa kirjoittaa chattiin on vapaaehtoinen. Jos annat sen, avain säilyy omassa Cloudflaressasi ja striimaajan näkymästä voi kirjoittaa nimelläsi. Näkymään pääsee vain kanavan omistajan Kick-kirjautumisella. Luvan voi poistaa asetussivulta.
- Reitti poistuu 12 tunnin kuluttua viimeisestä sijainnista ohjelman ollessa käynnissä.

## Muokkaaminen

Widgetin voi poistaa poistamalla sen kansion. Tekoälyavustajan ohjeet ovat tiedostossa [CLAUDE.md](CLAUDE.md). Aja muutosten jälkeen:

```bash
npm run check
```

## Lisenssi

Koodi on [MIT](LICENSE). Säätiedot: [Open-Meteo](https://open-meteo.com) (CC BY 4.0), ilmainen ei-kaupalliseen käyttöön, ja [MET Norway](https://api.met.no) (CC BY 4.0). Karttatiedot ja paikannimet: © OpenMapTiles, © OpenStreetMap-tekijät. Fontti: Barlow Condensed (SIL OFL).
