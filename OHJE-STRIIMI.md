# Striimin ohjaus chatista

> **Tila:** mikin mykistys on testattu oikealla OBS 30.2.3:lla Linuxissa. OBS:n omaa selainlähdettä sekä lähetyksen aloitusta ja lopetusta oikeaan Kickiin ei ole vielä kokeiltu.

## Komennot (vain striimaaja)

| Komento | Mitä tapahtuu |
|---|---|
| `!start` | OBS aloittaa lähetyksen ja aloitusruutu näkyy minuutin. Sitten kuva ja ääni aukeavat itse. |
| `!start 5` | Sama 5 minuutin laskurilla |
| `!live` | Avaa kuvan heti. Peruu myös lopetuksen. |
| `!brb`, `!brb 10` | Taukoruutu. Se pysyy päällä, kunnes kirjoitat `!live`, vaikka laskuri loppuisi. |
| `!stop` | Lopetusruutu ja kärkilistat 2 minuuttia, sitten OBS lopettaa lähetyksen |
| `!mute`, `!unmute` | Mikki mykäksi tai auki. Oma mykistys pysyy päällä, vaikka kuva aukeaa. |

Moderaattorikin voi käyttää komentoa `!fix`: OBS käynnistää puhelimen kuvan ja äänen uudelleen, jos ääni jää jälkeen nettikatkon jälkeen. Yleensä sitä ei tarvita. Mykistettävän äänilähteen pitää olla puhelimen medialähde.

Mikki on aina mykkä aloitus-, tauko- ja lopetusruudussa.

Moderaattorit eivät voi käyttää taulukon komentoja, koska ne avaavat kuvan ja äänen.

## Miten kuva kulkee

```
Puhelimen striimisovellus --SRT tai RTMP--> OBS tietokoneella --> Kick
```

**Jotta live ei katkea, kun puhelimen netti katkeaa,** laita väliin oma striimipalvelin. Ohje: [oma striimipalvelin](https://suorapuhe.github.io/StriimiLeiska/netti.html).

`!start` ja `!stop` vaativat tämän reitin. OBS Studio toimii Windowsissa, macOS:ssä ja Linuxissa, ei puhelimessa. Tietokone voi olla kotona tai vuokrattu palvelin.

**Jos puhelin lähettää suoraan Kickiin ilman OBS:ää,** hub ei voi aloittaa tai lopettaa lähetystä eikä mykistää mikrofonia. Lopetusruutu näkyy silloin vain, jos sovellus osaa näyttää selainlähteen, ja lähetys pitää sammuttaa sovelluksesta.

## OBS:n kytkentä

**Cloudflare-versio:**

1. OBS: **Työkalut > WebSocket-palvelimen asetukset**. Ota palvelin käyttöön, pidä tunnistautuminen päällä ja portti 4455.
2. Avaa asetussivulla kohdasta **Overlay OBS:ään** rivi **Ohjaa OBS:ää komennoilla**. Kirjoita siihen palvelimen salasana ja mikin nimi täsmälleen kuten OBS:n äänimikserissä. Salasana menee vain osoitteen `#`-osaan, jota selain ei lähetä palvelimelle.
3. Paina **Kopioi osoite OBS:ään** ja liitä se OBS:n selainlähteen kohtaan URL vanhan tilalle. Älä näytä osoitetta striimissä.
4. Paina striimaajan näkymästä **Tauko**. Punaisen palkin pitää lukea "Mikki mykkä" ja OBS:n mikserin näyttää mikki mykkänä. Jos palkissa lukee "Ei vahvistettu", OBS ei ole vahvistanut mykistystä. Paina lopuksi **Live**.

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

Kokeile ennen striimiä: paina paneelista **Tauko (BRB)** ja tarkista OBS:stä, että puhelimen ääni mykistyy.

## Ääni

- **Mykistys:** lähteet kohdassa `muteInputs` ovat mykkinä aloitus-, tauko- ja lopetusruudun ajan. Jos lista on tyhjä, katsojat kuulevat sinut BRB-ruudun alta, ja striimaajan näkymä varoittaa siitä.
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
