## v1.3.62
- Aparte pagina Boeken via Meer, privé voor Rinze en Christa, met eigen leeslijsten, zoeken en filters voor gelezen/nog te lezen.
- Boeken toevoegen, wijzigen, verwijderen en afvinken als gelezen; bestaande boeken blijven behouden.
- Importeren met vooraf getoonde aantallen en behoud van gelezen-vinkjes. Dubbele boeken worden overgeslagen en bestaande statussen blijven intact.
- Boekenwijzigingen gebruiken transacties en laten campingideeën ongemoeid. Leeslijsten worden niet in de openbare websitebestanden opgenomen.

## v1.3.61
- Tikken op een kalenderdag brengt de dagafspraken direct in beeld, onder de vaste kop. Ook een lege dag toont direct dat er niets gepland is.

## v1.3.60
- Maandkalender met kleurtjes en legenda per persoon, aantallen per dag en aanklikbare dagdetails; de afsprakenlijst blijft beschikbaar.
- Bij afspraken kan ‘Van wie?’ worden gekozen, los van wie de afspraak mag zien.
- Einddatum voor vakanties en andere meerdaagse afspraken, inclusief alle dagen in het overzicht, lopende vakanties op Home en correcte einddatum bij agenda-export.
- Herhalende meerdaagse afspraken behouden hun duur; één afspraak kan afzonderlijk worden aangepast.

## v1.3.59
- Gekochte boodschappen blijven aangevinkt en doorgestreept zichtbaar; uitvinken zet ze terug.
- Alle aangevinkte producten in het gekozen huishouden kunnen met één knop en bevestiging worden verwijderd.
- Uitvinken herstelt de voorraadverwerking, zodat opnieuw aanvinken niet dubbel telt.

## v1.3.58 – Boodschappenfoto’s en herhalende afspraken
- Foto maken/kiezen, tonen, vergroten, vervangen en verwijderen bij boodschappen.
- Herhalen per dag/week/twee weken/maand/jaar t/m een einddatum, maximaal 500 keer.
- Eén agenda-reeks opgeslagen; één keer of de hele reeks wijzigen/verwijderen.
- Bestaande zichtbaarheid en privé-opslag blijven behouden. Geen nieuwe Firebase-regels.

## v1.3.57 – Reserveringen automatisch bij je privé-cadeautjes
- Eigen gereserveerde en gekochte wensen verschijnen bij Cadeautjes voor anderen.
- Statuswijzigingen blijven gekoppeld; na vrijgeven verdwijnt de gekoppelde kaart.
- Bestaande reserveringen komen automatisch mee, zonder dubbele kopieën.
- Gedeelde boodschappenlijsten en Firebase-regels blijven ongewijzigd.

## v1.3.56 – Familielid toevoegen, alleen voor Rinze
- Nieuwe toevoegknop bij Familie en Accountbeheer voor het beheerdersaccount.
- Naam en geboortedatum invullen; e-mailadres optioneel. Daarna uitnodigen.
- Beveiligde familielijst in appAdmin/settings.familyMembers, met bestaande admin-only regels.
- Gedeelde updates kunnen die lijst niet overschrijven. Dubbele namen worden transactioneel voorkomen.

## v1.3.55 – Open taken vanaf hun datum bovenaan
- Open taken met een datum vandaag of eerder komen bovenaan in Mijn taken en op Home.
- Oudste open taak eerst; afgevinkte taken blijven onderaan en verdwijnen van Home.
- De ingestelde prioriteit en het label veranderen niet.
- De volgorde wordt bijgewerkt na een dagwisseling en bij terugkeren naar de app.
- Geen wijzigingen aan opgeslagen taken of Firebase-regels.

## v1.3.54 – Tessa kan Rivaldo helpen met zijn wensen
- Tessa kan bij + Wens kiezen tussen Tessa en Rivaldo.
- Tessa kan zichtbare wensen van Rivaldo bewerken; alleen Rivaldo kan ze verwijderen.
- Een bestaande wens blijft bij bewerken op dezelfde naam staan.
- Aankoopinformatie blijft gekoppeld aan het eigen account; Firebase-regels zijn ongewijzigd.

## v1.3.53 – Cadeauwensen blijven een verrassing
- Een bezette wens verdwijnt voor andere familieleden, ook bij cadeau-evenementen.
- De eigenaar blijft zijn eigen wens zien zonder aankoopinformatie.
- De reserveerder/koper behoudt de eigen wens en bediening.
- Na vrijgeven verschijnt de wens weer; tijdens laden worden andermans wensen nog niet getoond.
- Firebase-regels en bestaande reserveringen blijven ongewijzigd.

## v1.3.52 – Wensen reserveren en gekocht markeren
- Reserveren, direct gekocht markeren, terugzetten en vrijgeven op de wensenlijst.
- Status ook zichtbaar bij cadeau-evenementen, zonder de naam van de koper.
- Aankoopstatus verborgen voor de eigenaar via Firestore-regels.
- Aparte privéclaim en transactie voorkomen dubbele reserveringen.
- Nieuwe Firestore-regels moeten vóór de app worden gepubliceerd.
- Oude gedeelde evenementclaims worden niet automatisch gemigreerd.

## v1.3.49 – Weekmenu veilig verplaatsen
- Een gerecht naar een andere dag verplaatsen gebeurt nu in één Firestore-transactie.
- Als de doeldag al een gerecht heeft: kies omwisselen, vervangen of annuleren.
- Bij mislukken blijven de oorspronkelijke gerechten ongewijzigd.
- Firestore- en Storage-regels zijn ongewijzigd; de overige appfuncties zijn behouden.

## v1.3.48 – Gezinskluis
- Eigen mappen en submappen aanmaken, hernoemen en veilig verwijderen.
- Verwijderen alleen als map geen documenten (ook archief/prullenbak) en submappen bevat; bevestigen en mapnaam intypen.
- Opmerkingenknop per map, alleen voor Rinze en Christa.
- a.s.r. met Algemeen, Overlijdensrisicoverzekering en Spaarhypotheekverzekering.
- Fotoalbums met meerdere foto's, later foto's toevoegen en afzonderlijk naar prullenbak verplaatsen.
- BELANGRIJK: publiceer nieuwe firestore.rules voor folders-collectie.

## v1.3.47 – Gezinskluis: tellers en tekstweergave
- Maptellers tellen actieve bestanden in alle onderliggende mappen mee.
- Lange mapnamen en bestandsnamen breken netjes af op mobiele schermen.
- Bij mappen met alleen submappen staat een passende toelichting in plaats van een lege-bestandenmelding.
- Bestaande functies, documenten en Firebase-regels blijven ongewijzigd.

## v1.3.47 – Reparatie Gezinskluis upload
- Knop + Bestand opent het uploadvenster weer (ontbrekend meldingsveld hersteld).
- Meerdere bestanden in één keer selecteren ingeschakeld.
- Nieuwe polisversie en automatisch archiveren uit v1.3.45 behouden.
- Bestaande gegevens en Firebase-regels blijven ongewijzigd.

## v1.3.45 – Gezinskluis: Univé en meerdere bestanden
- Verzekeringen → Univé → Algemeen, Reisverzekering, Aansprakelijkheidsverzekering, Woonverzekering.
- Meerdere bestanden tegelijk selecteren en uploaden; per bestand eigen naam.
- Via Nieuwe versie een vervangende polis uploaden; na succesvol opslaan wordt de oude automatisch gearchiveerd.
- Bestaande documenten blijven ongewijzigd en in hun bestaande mappen.
- Firestore- en Storage-regels ongewijzigd.

## v1.3.44 – Archief in Gezinskluis
- Oude documenten kunnen handmatig naar het archief worden verplaatst, zonder ze te verwijderen.
- Archief heeft een eigen tegel; gearchiveerde bestanden zijn uit de gewone mappen verborgen.
- Openen, downloaden, terugzetten en naar prullenbak verplaatsen blijven mogelijk.
- Bestaande bestanden en Firebase-regels blijven behouden; geen datamigratie nodig.

# v1.3.43
- Onjuiste Firebase Messaging-serviceworker van andere app verwijderd; Hogeterpjes gebruikt deze niet.
- andere app-roadmap en -changelog verwijderd uit deze app.
- Firebase-configuratie, Firestore- en Storage-regels ongewijzigd.
- Weekmenuverbeteringen van v1.3.42 behouden.
- Cache en versieverwijzingen bijgewerkt.

# v1.3.42
- Weekmenu: compacte weergave van alle zeven dagen, vrijdag t/m donderdag.
- Weekmenu: maaltijd verplaatsen slaat eerst de nieuwe dag op, zonder vooraf een gerecht te wissen.
- Firebase: voorkomt herimport bij een tijdelijk lege weekmenu-listener na eerste synchronisatie.

# v1.3.41
- Persoonlijke to-do Firestore-regels vereenvoudigd naar eigenaar-op-UID; niet meer afhankelijk van `allowedEmails`.
- `subscribePrivateTodos()` stopt niet langer de listener van de privé camping- en boekenideeën.
- Versie/cacheverwijzingen bijgewerkt naar v1.3.41.
- Privéregels voor Rinze & Christa uit v1.3.40 behouden.

# Changelog

## v1.3.40
- Privé campingideeën voor Rinze en Christa toegevoegd, gegroepeerd per land.
- Privé boekenlijst voor Rinze en Christa toegevoegd.
- Boeken kunnen als gelezen worden gemarkeerd zonder uit de lijst te verdwijnen.
- Firestore-beveiliging toegevoegd voor `privateCoupleIdeas/rinze-christa`.
- Service-worker/cache en zichtbare versie bijgewerkt naar v1.3.40.
