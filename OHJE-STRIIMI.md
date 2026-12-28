# Striimin ohjaus chatista

> **Tila:** overlay on kokeiltu OBS 33:n selainlähteessä Linuxissa. OBS-ohjaus on testattu OBS 30.2.3:lla, mutta lähetyksen aloitusta ja lopetusta oikeaan Kickiin ei ole vielä kokeiltu.

## Komennot (vain striimaaja)

| Komento | Mitä tapahtuu |
|---|---|
| `!start` | Aloitusruutu näkyy minuutin, ja sitten kuva aukeaa itse. OBS-ohjauksen kanssa myös lähetys alkaa. |
| `!start 5` | Sama 5 minuutin laskurilla |
| `!live` | Avaa kuvan heti. Peruu myös lopetuksen. |
| `!brb`, `!brb 10` | Taukoruutu. Se pysyy päällä, kunnes kirjoitat `!live`, vaikka laskuri loppuisi. |
| `!stop` | Lopetusruutu ja kärkilistat 2 minuuttia, sitten OBS lopettaa lähetyksen, jos OBS-ohjaus on kytketty |

Moderaattorikin voi käyttää komentoa `!fix`: OBS käynnistää puhelimen kuvan ja äänen uudelleen, jos ääni jää jälkeen nettikatkon jälkeen. Yleensä sitä ei tarvita. Se vaatii OBS-ohjauksen.

**Mikki:** mykistä se striimisovelluksen omasta napista, esimerkiksi IRL Prossa. Jos OBS-ohjaus on kytketty, OBS mykistää mikin lisäksi itse aloitus-, tauko- ja lopetusruudun ajaksi. Komennot `!mute` ja `!unmute` toimivat silloin myös.

Moderaattorit eivät voi käyttää taulukon komentoja, koska ne avaavat kuvan ja äänen.

## Miten kuva kulkee

```
Puhelimen striimisovellus --SRT tai RTMP--> OBS tietokoneella --> Kick
```

**Jotta live ei katkea, kun puhelimen netti katkeaa,** laita väliin oma striimipalvelin. Ohje: [oma striimipalvelin](https://suorapuhe.github.io/StriimiLeiska/netti.html).

Komennot `!start` ja `!stop` voivat aloittaa ja lopettaa lähetyksen vain tällä reitillä. OBS Studio toimii Windowsissa, macOS:ssä ja Linuxissa, ei puhelimessa. Tietokone voi olla kotona tai vuokrattu palvelin.

**Jos puhelin lähettää suoraan Kickiin ilman OBS:ää,** hub ei voi aloittaa tai lopettaa lähetystä eikä mykistää mikrofonia. Lopetusruutu näkyy silloin vain, jos sovellus osaa näyttää selainlähteen, ja lähetys pitää sammuttaa sovelluksesta.

## OBS-ohjaus (vapaaehtoinen)

Overlay näkyy ilman tätäkin. Tämä tarvitaan vain, jos haluat ohjata OBS:ää komennoilla ja mykistää mikin itsestään tauolla. Puhelimen kuva ei kulje tämän kautta.

**Cloudflare-versio:**

1. OBS: **Työkalut > WebSocket-palvelimen asetukset**. Ota palvelin käyttöön, pidä tunnistautuminen päällä ja portti 4455.
2. Avaa asetussivulla kohdasta **Live, joka ei katkea** rivi **Ohjaa OBS:ää komennoilla**. Kirjoita siihen palvelimen salasana ja mikin nimi täsmälleen kuten OBS:n äänimikserissä. Tietoja ei tallenneta sivulle. Salasana menee vain osoitteen `#`-osaan, jota selain ei lähetä palvelimelle.
3. Paina **Kopioi osoite OBS:ään** ja liitä se OBS:n selainlähteen kohtaan URL vanhan tilalle. Älä näytä osoitetta striimissä.
4. Paina striimaajan näkymästä **Tauko**. Punaisen palkin pitää lukea "Mikki mykkä" ja OBS:n mikserin näyttää mikki mykkänä. Jos palkissa lukee "Ei vahvistettu", OBS ei ole vahvistanut mykistystä. Paina lopuksi **Live**. Ruudussa Overlay lukee "OBS-ohjaus toimii".

**Tietokoneversio:**

1. OBS: **Työkalut > WebSocket-palvelimen asetukset**. Ota palvelin käyttöön ja pidä tunnistautuminen päällä.
2. Luo projektin kansioon tiedosto `.env`:

   ```
   OBS_PASSWORD=OBS:n näyttämä salasana
   ```

3. Muuta tiedostoon `config.json`. `muteInputs` on puhelimen kuvalähteen nimi täsmälleen kuten OBS:ssä:

   ```json
   "obs": {
     "enabled": true,
     "url": "ws://127.0.0.1:4455",
     "muteInputs": ["Puhelin"]
   }
   ```

4. Käynnistä hub uudelleen. Ikkunassa lukee `OBS yhdistetty`.
5. Laita StriimiLeiska OBS:ssä ylimmäksi lähteeksi, jotta aloitus-, tauko- ja lopetusruutu peittävät kuvan.

Kokeile ennen striimiä: paina striimaajan näkymästä **Tauko** ja tarkista OBS:stä, että puhelimen ääni mykistyy.

## Ääni

- **Omat ilmoitusäänet:** paina asetussivulla kohdassa **Äänet** ilmoituksen vieressä **Oma ääni…**, valitse tiedosto ja paina **Tallenna**. Siitä soi enintään 10 sekuntia.
- **Tauolla:** ilman OBS-ohjausta katsojat kuulevat sinut taukoruudun alta. Mykistä mikki silloin striimisovelluksesta. Striimaajan näkymä muistuttaa siitä.
- **Melunpoisto:** tee se OBS:ssä: äänilähde > Suotimet > Melunvaimennus > RNNoise. StriimiLeiska ei tee tätä, koska OBS osaa sen itse.
- **Tuuli:** ohjelma korjaa tuulen kohinaa huonosti. Mikrofonin karvasuoja auttaa eniten.

## Subathon ja liven katkeaminen

Kello pysähtyy itse, kun Kick-live katkeaa, ja jatkuu samasta kohdasta, kun live palaa. Myös happy hour odottaa. Jos Kickin viesti katkeamisesta jää matkalle, katko huomataan tarkistuksella noin kahdessa minuutissa ja hukkaan mennyt aika palautetaan. Striimaajan oma `!subathon pause` ei jatku itsestään. Jos aloitat subathonin ennen liveä, kello lähtee vasta livestä.

Tämä toimii Cloudflare-versiossa. Oman koneen versio ei ole yhteydessä Kickiin, joten pysäytä kello siinä itse.

Kun live on ollut poikki yli tunnin, seuraava live on uusi striimi: kärkilistat ja reitti tyhjenevät. Subathonin aikana kärkilistat säilyvät.

## Happy hour

`!happyhour2` tuplaa subathonissa subien, lahjasubien ja Kicksien tuoman ajan tunniksi ja loppuu itse. `!happyhour3 30` on kolminkertainen 30 minuutin ajan, ja `!happyhour off` lopettaa heti. Myös moderaattorit voivat käyttää näitä.

## Kickin kytkentä

Ohje: [OHJE-ASENNUS.md](OHJE-ASENNUS.md). Erillistä bottitiliä ei tarvita.
