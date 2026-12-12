const preference = 'reonic-ui-language'
const translations = new Map(`
Workspace|Arbeitsbereich
Home|Startseite
Customers|Kunden
Overview|Übersicht
Talk|Gespräch
See a demo|Demo ansehen
Add answer|Antwort hinzufügen
Reonic Site Visit Copilot|Reonic Assistent für Vor-Ort-Termine
Field Atlas · Reonic Site Survey|Field Atlas · Reonic Vor-Ort-Aufnahme
Primary navigation|Hauptnavigation
Visit navigation|Terminnavigation
Conversation and planner handover|Gespräch und Übergabe an die Planung
Your field workspace|Ihr Arbeitsbereich vor Ort
Cloud: Supabase|Cloud: Supabase
Server disk storage|Serverspeicher
local development|Lokale Entwicklung
Cloud connection not checked|Cloud-Verbindung ungeprüft
Offline edits remain on this device.|Offline vorgenommene Änderungen bleiben auf diesem Gerät.
Current visit details|Daten des aktuellen Termins
Property address or location|Objektadresse oder Standort
Customer or property label|Kunden- oder Objektname
Save visit details|Termindaten speichern
New survey name|Name für die neue Aufnahme
Create survey|Aufnahme erstellen
Export current survey|Aktuelle Aufnahme exportieren
Import backup|Sicherung importieren
Open on another device|Auf einem anderen Gerät öffnen
Unlock workspace|Arbeitsbereich entsperren
Saved on this device|Auf diesem Gerät gespeichert
Local changes pending|Lokale Änderungen warten auf Upload
Synced|Synchronisiert
Workspace cloud visits|Termine in der Cloud
No cloud visits available. Sync this visit to add it.|Keine Termine in der Cloud. Synchronisieren Sie diesen Termin, um ihn hinzuzufügen.
Open a synced survey|Synchronisierte Aufnahme öffnen
visit id|Termin-ID
Load cloud copy|Cloud-Kopie laden
Load the visit online before going offline. Keep the app open when reconnecting to upload.|Laden Sie den Termin vor dem Offline-Einsatz. Lassen Sie die App für den Upload bei erneuter Verbindung geöffnet.
Site survey|Vor-Ort-Aufnahme
Site Visit Copilot|Assistent für Vor-Ort-Termine
Site visit workspace|Arbeitsbereich für Vor-Ort-Termine
Spatial survey ↗|Raumerfassung ↗
Local demo|Lokale Demo
OpenAI connected|Mit OpenAI verbunden
Conversation tools|Werkzeuge für das Gespräch
Visit conversation|Vor-Ort-Gespräch
Survey sections|Bereiche der Vor-Ort-Aufnahme
Visit|Termin
New visit|Neuer Termin
Conversation|Gespräch
Spaces|Räume
Walkthrough|Rundgang
Departure check|Abschlussprüfung
Departure check ↗|Abschlussprüfung ↗
Checklist|Checkliste
Photos|Fotos
AI Camera|KI-Kamera
Close camera|Kamera schließen
Live camera preview|Live-Kameravorschau
Track a point in the preview|Einen Punkt in der Vorschau verfolgen
Opening camera…|Kamera wird geöffnet …
Find subject with AI|Motiv mit KI finden
Choose from library|Aus der Fotomediathek wählen
Use phone camera|Handykamera verwenden
Keep the 1.8.0 display and meter number inside the guide.|Halten Sie die Anzeige 1.8.0 und die Zählernummer im Rahmen.
Frame the entire cabinet from normal access.|Fotografieren Sie den gesamten Schrank aus dem normalen Zugangsbereich.
Tap the subject to track its position.|Tippen Sie auf das Motiv, um seine Position zu verfolgen.
Tap a visible edge or label to track it.|Tippen Sie auf eine sichtbare Kante oder Beschriftung.
Add light to the subject.|Beleuchten Sie das Motiv besser.
Bright areas may hide details. Try a different angle.|Helle Stellen können Details verdecken. Ändern Sie den Aufnahmewinkel.
Hold the phone steady.|Halten Sie das Handy ruhig.
Let the camera focus or add light.|Warten Sie auf den Fokus oder sorgen Sie für mehr Licht.
Pan left to center the subject.|Schwenken Sie nach links, um das Motiv zu zentrieren.
Pan right to center the subject.|Schwenken Sie nach rechts, um das Motiv zu zentrieren.
Tilt the camera up.|Neigen Sie die Kamera nach oben.
Tilt the camera down.|Neigen Sie die Kamera nach unten.
Subject centered. Check that the required details are visible.|Motiv zentriert. Prüfen Sie, ob alle benötigten Details sichtbar sind.
Align the subject with the guide.|Richten Sie das Motiv am Rahmen aus.
Reposition the subject inside the guide.|Bringen Sie das Motiv zurück in den Rahmen.
Checking a preview frame…|Vorschaubild wird geprüft …
Subject found. Follow the framing guide.|Motiv gefunden. Folgen Sie dem Rahmen.
Subject unclear. Tap it in the preview to track it.|Motiv unklar. Tippen Sie in der Vorschau darauf.
AI preview unavailable. You can still frame and capture the photo.|KI-Vorschau nicht verfügbar. Sie können weiterhin fotografieren.
Could not capture a photo. Use the phone camera.|Foto konnte nicht aufgenommen werden. Verwenden Sie die Handykamera.
Live camera unavailable. Use the phone camera or choose a photo from the library.|Live-Kamera nicht verfügbar. Verwenden Sie die Handykamera oder wählen Sie ein Foto aus der Mediathek.
Related context photos|Zugehörige Kontextfotos
Link as context for|Als Kontext verknüpfen mit
Linked checklist field|Verknüpftes Checklistenfeld
No checklist field|Kein Checklistenfeld
A context photo leaves the evidence requirement open.|Ein Kontextfoto lässt die Beleganforderung offen.
Save context link|Kontextverknüpfung speichern
Context link saved.|Kontextverknüpfung gespeichert.
Photos stay with this visit even when more evidence is needed for a checklist slot.|Fotos bleiben mit diesem Termin gespeichert, auch wenn für ein Checklistenfeld weitere Belege fehlen.
Saved as visit context|Als Kontext zum Termin gespeichert
Visit photo context|Fotokontext zum Termin
Context note|Kontextnotiz
Save note|Notiz speichern
Context note saved.|Kontextnotiz gespeichert.
Saving photo…|Foto wird gespeichert …
Photo check pending|Fotoprüfung ausstehend
Retry photo check|Fotoprüfung erneut starten
Retry saving photo|Foto erneut speichern
Photo changes not saved|Fotoänderungen nicht gespeichert
Photo check failed|Fotoprüfung fehlgeschlagen
Photo saved|Foto gespeichert
Photo saved on this device.|Foto auf diesem Gerät gespeichert.
Could not finish saving this photo.|Dieses Foto konnte nicht vollständig gespeichert werden.
Photo review finished. Open Photos to see saved images and follow-ups.|Fotoprüfung beendet. Gespeicherte Bilder und Rückfragen finden Sie unter „Fotos“.
Photo review finished. Open Photos to see saved images.|Fotoprüfung beendet. Gespeicherte Bilder finden Sie unter „Fotos“.
Handover|Übergabe
Evaluation|Auswertung
Loading visit…|Termin wird geladen …
Opening workspace…|Arbeitsbereich wird geöffnet …
Preparing your field workspace…|Arbeitsbereich wird vorbereitet …
Saved locally · upload pending|Lokal gespeichert · Upload ausstehend
Local save failed|Lokales Speichern fehlgeschlagen
Offline · saved on this device|Offline · auf diesem Gerät gespeichert
Syncing…|Synchronisierung läuft …
Cloud conflict · local copy kept|Cloud-Konflikt · lokale Kopie bleibt erhalten
Visit overview|Terminübersicht
Visit progress|Terminfortschritt
Example visit|Beispieltermin
In progress|In Bearbeitung
Checklist fields filled|Checklistenfelder ausgefüllt
Photos captured|Fotos aufgenommen
On-site follow-ups|Rückfragen vor Ort
Planner summary|Zusammenfassung für die Planung
Planner handover|Übergabe an die Planung
Open full handover|Vollständige Übergabe öffnen
Property and customer goals are awaiting confirmation.|Gebäude und Kundenwünsche müssen noch bestätigt werden.
All visit follow-ups are resolved.|Alle Rückfragen zum Termin sind geklärt.
Before you leave|Vor der Abfahrt
Follow-ups ordered by quoted cost and on-site impact.|Rückfragen nach Angebotskosten und Auswirkungen vor Ort sortiert.
Confirm on site|Vor Ort bestätigen
On site|Vor Ort
Now|Jetzt
Planner|Planung
Add photo|Foto hinzufügen
Saving and checking photo…|Foto wird gespeichert und geprüft …
Checking photo…|Foto wird geprüft …
Choose a cabinet overview|Schrankübersicht auswählen
Choose only an overview of the cabinet containing this meter. You must confirm it for this meter separately.|Wählen Sie nur eine Übersicht des Schranks, in dem sich dieser Zähler befindet. Bestätigen Sie das Foto separat für diesen Zähler.
Remove this meter?|Diesen Zähler entfernen?
Its photos and confirmations will be removed from this visit. Export a backup first if you need to keep them.|Die Fotos und Bestätigungen werden aus diesem Termin entfernt. Exportieren Sie bei Bedarf zuerst eine Sicherung.
Export backup|Sicherung exportieren
Remove meter and evidence|Zähler und Belege entfernen
Take photo|Foto aufnehmen
Import photos|Fotos importieren
Upload slots|Fotofelder
Where each photo landed. A suggested slot needs one confirmation.|Hier sehen Sie die zugeordneten Fotos. Vorgeschlagene Zuordnungen müssen bestätigt werden.
Each photo is sorted into its slot, read for details and checked for quality. Unclear ones ask for one confirmation.|Fotos werden zugeordnet, ausgelesen und auf Qualität geprüft. Bei Unklarheiten wird um Bestätigung gebeten.
Add photos and confirm the checklist slots they support.|Fügen Sie Fotos hinzu und bestätigen Sie die passenden Checklistenfelder.
Suggested: confirm|Vorschlag bestätigen
Taken on site, not uploaded|Vor Ort aufgenommen, Upload ausstehend
Missing|Fehlt
Add|Hinzufügen
Review photo|Foto prüfen
Photo details|Fotodetails
Capture photo|Foto aufnehmen
Use sample retake|Beispiel für neue Aufnahme verwenden
Sample retake added. Checklist updated.|Beispielfoto hinzugefügt. Die Checkliste wurde aktualisiert.
Photo added as checklist evidence.|Foto als Checklistenbeleg hinzugefügt.
Add your first site photo to start the evidence library.|Fügen Sie das erste Foto zur Dokumentation hinzu.
Capture examples|Beispielfotos
Photo guide|Fotoanleitung
See what the planner needs to read.|Diese Details benötigt die Planung.
View example|Beispiel ansehen
You can find capture examples in Photos.|Beispielfotos finden Sie unter „Fotos“.
Import from library|Aus Mediathek importieren
Choose a subject to see a reference photo.|Wählen Sie ein Motiv aus, um ein Beispielfoto zu sehen.
Consultant confirmed|Vor Ort bestätigt
Retake requested|Neue Aufnahme erforderlich
Checklist evidence|Checklistenbeleg
Confirmation needed|Bestätigung erforderlich
Read from the photo:|Aus dem Foto gelesen:
Checklist slot|Checklistenfeld
Choose a slot|Feld auswählen
I can see the requested subject and read the details required by this slot.|Ich erkenne das geforderte Motiv und kann die benötigten Details lesen.
Confirm and assign|Bestätigen und zuordnen
Not confirmed|Nicht bestätigt
Read it from the photo|Wert auf dem Foto ablesen
Values read from the photo|Aus dem Foto gelesene Werte
Suggestions only. They feed the checklist rules once you confirm them.|Diese Vorschläge fließen nach Ihrer Bestätigung in die Checkliste ein.
Confirmed|Bestätigt
I checked these values on the photo.|Ich habe die Werte anhand des Fotos geprüft.
Confirm values|Werte bestätigen
Retake|Neu aufnehmen
Retake photo|Foto erneut aufnehmen
Remove|Entfernen
Done|Fertig
Close|Schließen
Close dialog|Dialog schließen
Cancel|Abbrechen
Back|Zurück
Save|Speichern
Edit|Bearbeiten
Open|Öffnen
All|Alle
All fields|Alle Felder
Answered|Beantwortet
Filled|Ausgefüllt
Needs human|Bestätigung erforderlich
Needs review|Zu prüfen
Conflicts|Widersprüche
No answer yet|Noch keine Antwort
Left empty: a person signs|Für die persönliche Unterschrift freigelassen
Photo mentioned, not uploaded|Foto erwähnt, Upload ausstehend
Which one is right?|Welche Angabe stimmt?
Use the evidence|Beleg übernehmen
Correct answer|Antwort korrigieren
Confirm answer|Antwort bestätigen
Photo|Foto
Photo (read by the model)|Foto (KI-Auslesung)
Consultant|Beratung
Monument register|Denkmalliste
Building map|Gebäudekarte
Rule|Regel
superseded|ersetzt
filled|ausgefüllt
missing|fehlt
needs human|Bestätigung erforderlich
conflict|Widerspruch
updated|aktualisiert
signature|Unterschrift
Export JSON|JSON exportieren
Other checklist|Andere Checkliste
Checklist filter|Checklistenfilter
No fields in this view.|Keine Felder in dieser Ansicht.
Example checklist|Beispielcheckliste
Source|Quelle
Evidence|Belege
Corrections|Korrekturen
Edit answer|Antwort bearbeiten
No evidence yet|Noch keine Belege
Yes|Ja
No|Nein
Unknown|Unbekannt
Electrical|Elektrik
Roof|Dach
House|Haus
Building|Gebäude
Customer|Kunde
Tile type|Ziegeltyp
Electricity meter|Stromzähler
Electricity meters|Stromzähler
Meter photo|Stromzählerfoto
Meter cabinet|Zählerschrank
Meter cabinet replacement|Austausch des Zählerschranks
Main fuse|Hauptsicherung
Main fuse type|Typ der Hauptsicherung
Fuse type|Sicherungstyp
Board material|Material der Zählertafel
Roof tile|Dachziegel
Roof tiles|Dachziegel
Roof overview|Dachübersicht
Roof pitch|Dachneigung
Mounting location|Montageort
Meter reading|Zählerstand
Meter reading 1.8.0 (kWh)|Zählerstand 1.8.0 (kWh)
Meter text|Abgelesene Zählerdaten
Filled · vision and OCR agree|Übernommen · Bildanalyse und Texterkennung stimmen überein
Is this value correct?|Stimmt dieser Wert?
Review proposed meter number|Vorgeschlagene Zählernummer prüfen
Rejected|Abgelehnt
OCR read:|Texterkennung:
Visible technical text|Sichtbare technische Beschriftung
Reviewing infrastructure…|Infrastruktur wird geprüft …
Investigate infrastructure|Infrastruktur untersuchen
Infrastructure review|Infrastrukturprüfung
Visible in the photo|Auf dem Foto sichtbar
What to verify|Was geprüft werden sollte
Visible evidence|Sichtbarer Hinweis
Next step|Nächster Schritt
AI recommendation|KI-Empfehlung
Keep for now|Vorerst beibehalten
Monitor first|Zuerst beobachten
Reorganize first|Zuerst umräumen
Targeted repair|Gezielt reparieren
Plan a renovation|Sanierung planen
Plan a replacement|Austausch planen
Check first|Zuerst prüfen
What to do first|Erster sinnvoller Schritt
When to do more|Wann weitere Maßnahmen sinnvoll sind
View references|Quellen ansehen
References|Quellen
Planning guidance|Hinweise für die Planung
Published price examples|Veröffentlichte Preisbeispiele
Web references are unavailable for this review.|Für diese Prüfung sind keine Webquellen verfügbar.
No web references were used for this review.|Für diese Prüfung wurden keine Webquellen verwendet.
Refresh in German|Auf Deutsch neu abrufen
Refresh in English|Auf Englisch neu abrufen
Include in the planner handover?|In die Planungsübergabe aufnehmen?
Photo follow-ups for planning|Foto-Prüfpunkte für die Planung
Planning suggestions for a qualified professional to verify.|Planungsvorschläge zur Prüfung durch eine Fachkraft.
No specific concern could be supported from this photo.|Aus diesem Foto lässt sich kein konkreter Prüfpunkt ableiten.
Sources and published pricing|Quellen und veröffentlichte Preise
Web sources unavailable. No price was added.|Keine Webquellen verfügbar. Es wurde kein Preis hinzugefügt.
No verifiable published price was available.|Es war kein überprüfbarer veröffentlichter Preis verfügbar.
Refresh research|Recherche aktualisieren
Suggested tile profile|Vorgeschlagenes Ziegelprofil
Suggested material appearance|Vermutetes Material nach Aussehen
Heating system|Heizung
Service connection box|Hausanschlusskasten
Photograph the full cabinet straight on with its normal access door open. Keep the meters, breakers and layout visible. If the main switch rating is readable without removing a cover, add a close-up of it. Leave sealed covers in place.|Fotografieren Sie den gesamten Zählerschrank frontal bei geöffneter Zugangstür. Zähler, Sicherungen und Anordnung sollen sichtbar sein. Ist die Beschriftung des Hauptschalters ohne Entfernen einer Abdeckung lesbar, machen Sie zusätzlich eine Nahaufnahme. Lassen Sie plombierte Abdeckungen geschlossen.
Use the example for label framing. Photograph the whole enclosure and any labels visible from normal access. The rating label (for example 3 × 35 A) should be sharp. The box is sealed by the grid operator: never open it, and flag a hidden rating for confirmation.|Nutzen Sie das Beispiel für den Bildausschnitt. Fotografieren Sie das gesamte Gehäuse und alle frei sichtbaren Aufschriften. Das Typenschild (z. B. 3 × 35 A) muss scharf sein. Öffnen Sie den plombierten Kasten nicht. Markieren Sie verdeckte Angaben zur späteren Bestätigung.
The example shows how to frame the 1.8.0 reading. Widen the shot enough to include the meter serial number, and check that both are sharp and glare-free.|Das Beispiel zeigt den Bildausschnitt für den Zählerstand 1.8.0. Nehmen Sie auch die Zählernummer ins Bild. Beide Angaben müssen scharf und frei von Spiegelungen sein.
Get a close-up from a safe location, with the profile and lower edge visible. A spare tile is useful if available.|Fotografieren Sie den Ziegel von einem sicheren Standort aus. Profil und Unterkante sollen sichtbar sein. Nutzen Sie einen Ersatzziegel, falls vorhanden.
Show the full roof plane from a safe vantage point. Include obstructions and take a second angle if possible.|Fotografieren Sie die gesamte Dachfläche samt Hindernissen von einem sicheren Standort aus. Fotografieren Sie bei Möglichkeit aus einem zweiten Winkel.
Include the heat source, visible tank and its connections. Add a readable nameplate photo where accessible.|Fotografieren Sie Wärmeerzeuger, sichtbare Speicher und Anschlüsse. Wenn zugänglich, nehmen Sie das Typenschild gut lesbar auf.
PV: Basic customer information|PV: Kundeninformationen
PV: Building and scaffolding|PV: Gebäude und Gerüst
PV: Roof planning|PV: Dachplanung
PV: Meter cabinet|PV: Zählerschrank
HP: Basic planning information|WP: Planungsgrundlagen
HP: Indoor technical feasibility|WP: Technische Machbarkeit innen
HP: Outdoor technical feasibility|WP: Technische Machbarkeit außen
PV system|PV-Anlage
Customer's PV product wishes|PV-Produktwünsche
Desired system size in kWp|Gewünschte Anlagengröße in kWp
Does the customer want smart energy management?|Ist ein intelligentes Energiemanagement gewünscht?
Competing offer received?|Liegt ein Vergleichsangebot vor?
Other customer wishes|Weitere Kundenwünsche
Is the building listed (heritage protection)?|Steht das Gebäude unter Denkmalschutz?
Ownership|Eigentumsverhältnisse
Scaffolding|Gerüst
Can scaffolding be put up?|Kann ein Gerüst aufgestellt werden?
Scaffolding area|Stellfläche für das Gerüst
More information about the building|Weitere Angaben zum Gebäude
Consultant's signature|Unterschrift der Beratung
Roof planning|Dachplanung
Photos of the roof surfaces|Fotos der Dachflächen
Photo of a roof tile|Foto eines Dachziegels
Photos of the meter cabinet|Fotos des Zählerschranks
Meter cabinet number|Zählerschranknummer
Is there a solar thermal system?|Gibt es eine Solarthermieanlage?
Photos of the solar thermal system|Fotos der Solarthermieanlage
More information about the hot water|Weitere Angaben zur Warmwasserbereitung
Signature|Unterschrift
Current heating system|Bestehende Heizung
Photos of the current heating system|Fotos der bestehenden Heizung
New heat pump|Neue Wärmepumpe
What are the dimensions of the narrowest and lowest passage on the way to the room where the new heat pump's indoor unit will stand?|Wie breit und hoch ist die engste Durchgangsstelle auf dem Weg zum Aufstellraum der Inneneinheit?
Location of the new heat pump's indoor unit|Aufstellort der Inneneinheit
Wall penetration, inside|Wanddurchführung innen
Anything else noticeable|Weitere Auffälligkeiten
Heat pump location outdoors|Aufstellort der Außeneinheit
Wall penetration, outside|Wanddurchführung außen
How far is the heat pump's location from neighbouring buildings?|Wie weit ist der Aufstellort der Wärmepumpe von Nachbargebäuden entfernt?
More information about the outdoor area|Weitere Angaben zum Außenbereich
General customer data|Allgemeine Kundendaten
Customer's date of birth|Geburtsdatum der Kundin oder des Kunden
Option for reduced grid fees (§ 14a EnWG)|Option für reduzierte Netzentgelte (§ 14a EnWG)
Connection to the control box|Anschluss an die Steuerbox
Existing PV system (incl. balcony solar)|Bestehende PV-Anlage (inkl. Balkonkraftwerk)
Details of the existing system (kWp, inverter type, year installed)|Details der bestehenden Anlage (kWp, Wechselrichtertyp, Installationsjahr)
Meter information|Zählerdaten
Meter location|Zählerstandort
If meters are merged: both meter numbers|Bei Zählerzusammenlegung: beide Zählernummern
Property type|Gebäudeart
Meters need merging?|Zählerzusammenlegung erforderlich?
Meter change needed?|Zählerwechsel erforderlich?
Planning documentation|Planungsunterlagen
Please take good photos and follow the instructions|Bitte fotografieren Sie scharf und beachten Sie die Hinweise
Photo of meter 1.8.0 (readable meter number and reading)|Foto des Registers 1.8.0 (Zählernummer und Stand lesbar)
Photo of meter 2.8.0 (readable meter number and reading)|Foto des Registers 2.8.0 (Zählernummer und Stand lesbar)
Photo of the service connection box|Foto des Hausanschlusskastens
Photo or file of the power of attorney|Foto oder Datei der Vollmacht
Photo quality check|Fotoqualität prüfen
Apply for a meter?|Zähler beantragen?
Meter number|Zählernummer
Inverter|Wechselrichter
Battery|Batterie
Battery storage|Batteriespeicher
Heat pump|Wärmepumpe
Wallbox|Wallbox
Beaver tail|Biberschwanzziegel
Beaver tail tiles|Biberschwanzziegel
Frankfurt pan tile|Frankfurter Pfanne
Pantile|Hohlpfanne
Flat tile|Flachziegel
Clay appearance|Sieht nach Ton aus
Concrete appearance|Sieht nach Beton aus
Screw-in fuses|Schraubsicherungen
Circuit breakers|Leitungsschutzschalter
Screw-in fuses and circuit breakers|Schraubsicherungen und Leitungsschutzschalter
Wooden board|Holztafel
Plastic or metal|Kunststoff oder Metall
Ferraris (rotating disc)|Ferraris-Zähler (Drehscheibe)
Digital|Digital
Other|Sonstiges
Gas|Gas
Oil|Öl
Hot water storage tank|Warmwasserspeicher
Instantaneous water heater|Durchlauferhitzer
Possible fibre cement|Möglicherweise Faserzement
chimney|Schornstein
skylight|Dachfenster
dormer|Gaube
satellite dish|Satellitenschüssel
tree shading|Verschattung durch Bäume
Clay|Ton
Concrete|Beton
Wood|Holz
Plastic|Kunststoff
Metal|Metall
How is hot water supplied?|Wie wird Warmwasser bereitgestellt?
When should the project be carried out?|Wann soll das Projekt umgesetzt werden?
Evaluation results|Auswertungsergebnisse
Compare extracted answers with the expected checklist.|Vergleichen Sie die extrahierten Antworten mit der erwarteten Checkliste.
Run model simulation|Modellsimulation starten
Loading the visit suite…|Testtermine werden geladen …
Confidence calibration|Konfidenzkalibrierung
Predicted|Vorhergesagt
Observed|Beobachtet
Example simulated transcript|Beispiel eines simulierten Gesprächs
These fixtures use pre-labelled sample images. The chart measures scored answers on this suite. It does not validate image recognition or establish production calibration.|Die Testfälle verwenden vorab beschriftete Beispielfotos. Das Diagramm zeigt die bewerteten Antworten in diesen Fällen. Für die Bilderkennung und den Produktivbetrieb ist eine eigene Validierung erforderlich.
Confidence|Konfidenz
Confidence check|Konfidenzprüfung
Run evaluation|Auswertung starten
German|Deutsch
English|Englisch
Rooms, meter photos and checks for this visit.|Räume, Zählerfotos und Prüfungen für diesen Termin.
Cloud setup is incomplete. The server needs Supabase. Capture stays local until setup is complete.|Die Cloud-Einrichtung ist unvollständig. Der Server benötigt Supabase. Bis dahin bleiben Aufnahmen lokal.
Review conflict|Konflikt prüfen
Survey progress|Fortschritt der Aufnahme
Rooms walked|Räume begangen
Meters located|Zähler erfasst
Evidence confirmed|Belege bestätigt
✓ Layout confirmed|✓ Grundriss bestätigt
◌ Layout needs your review|◌ Grundriss prüfen
Schematic · not to scale|Schema · ohne Maßstab
↥ Sync now|↥ Jetzt synchronisieren
Floors|Etagen
+ Floor|+ Etage
Close plan editor|Grundriss-Editor schließen
Edit layout|Grundriss bearbeiten
Add your floor plan|Grundriss hinzufügen
Upload a plan or start with a room template.|Laden Sie einen Grundriss hoch oder beginnen Sie mit einer Raumvorlage.
You can edit every room before your visit.|Sie können alle Räume vor dem Termin bearbeiten.
Use room template|Raumvorlage verwenden
Upload floor plan|Grundriss hochladen
Drag to rotate · Pinch to zoom · Tap a room|Ziehen zum Drehen · Finger spreizen zum Zoomen · Raum antippen
Schematic model|Schematisches Modell
Room walked|Raum begangen
↯ Electricity meter|↯ Stromzähler
Positions confirmed on site|Positionen vor Ort bestätigt
Floor plan|Grundriss
Room walkthrough|Raumrundgang
Rooms|Räume
Choose a room to continue. You can change the order.|Wählen Sie den nächsten Raum aus. Die Reihenfolge ist frei.
Select a room to view its meters and photos.|Wählen Sie einen Raum aus, um seine Zähler und Fotos zu sehen.
Mark room unvisited|Raum als nicht begangen markieren
✓ Room walked|✓ Raum begangen
Skip for now|Vorerst überspringen
Next room →|Nächster Raum →
Check the room names and layout before starting. Equipment positions are added separately.|Prüfen Sie zuerst die Raumnamen und den Grundriss. Gerätepositionen werden separat erfasst.
Confirm layout|Grundriss bestätigen
Floor plan editor|Grundriss-Editor
Edit the schematic|Grundrissschema bearbeiten
Draw a room rectangle or drag a room to move it. Use Edit room for size, name and order.|Zeichnen Sie ein Rechteck oder ziehen Sie einen Raum an eine neue Position. Größe, Name und Reihenfolge ändern Sie unter „Raum bearbeiten“.
Upload plan|Plan hochladen
AI room proposal|KI-Raumvorschlag
Drawing · drag below|Zeichnen · unten ziehen
+ Draw room|+ Raum zeichnen
+ Room|+ Raum
Edit room|Raum bearbeiten
Editable floor plan; room fields are also available using Edit room|Bearbeitbarer Grundriss. Raumdaten sind unter „Raum bearbeiten“ verfügbar.
AI proposals need your review. Rectangles describe room locations, not measured walls or safe routes.|Prüfen Sie KI-Vorschläge. Die Rechtecke zeigen Raumpositionen ohne vermaßte Wände oder sichere Wege.
+ Add electricity meter|+ Stromzähler hinzufügen
Look around before moving on.|Sehen Sie sich um, bevor Sie weitergehen.
Add every electricity meter you find here. A room without a marker is not automatically checked.|Erfassen Sie alle Stromzähler in diesem Raum. Ein Raum ohne Markierung gilt weiterhin als ungeprüft.
Select a meter to capture its evidence, or add one at its location.|Wählen Sie einen Zähler für die Fotodokumentation oder fügen Sie ihn an seiner Position hinzu.
✓ Position confirmed|✓ Position bestätigt
Choose its location, then confirm it.|Wählen und bestätigen Sie die Position.
Tap the position below|Position unten antippen
Move pin|Markierung verschieben
Set meter position in this room|Zählerposition im Raum festlegen
Confirm this position|Position bestätigen
02 / Meter close-up|02 / Zähler-Nahaufnahme
01 / Cabinet overview|01 / Schrankübersicht
Saved|Gespeichert
Needed|Erforderlich
1.8.0 + serial|1.8.0 + Zählernummer
Whole cabinet|Gesamter Zählerschrank
Show the complete serial, 1.8.0 register and reading in the same frame.|Zeigen Sie die vollständige Zählernummer, das Register 1.8.0 und den Zählerstand in einem Bild.
Show the whole cabinet, its installed meters and visible breaker layout. Leave sealed covers in place.|Zeigen Sie den gesamten Schrank mit den eingebauten Zählern und sichtbaren Sicherungen. Lassen Sie plombierte Abdeckungen geschlossen.
Replace photo|Foto ersetzen
Use existing overview|Vorhandene Übersicht verwenden
Photos are saved quietly. Start Departure check when you are ready to review them.|Fotos werden im Hintergrund gespeichert. Öffnen Sie die Abschlussprüfung, um sie zu prüfen.
Room and meter evidence ready|Raum- und Zählerdokumentation abgeschlossen
Review your site survey|Vor-Ort-Aufnahme prüfen
Room and meter evidence was checked online and confirmed by a person. Review the full conversation checklist and open planning questions in Handover.|Die Raum- und Zählerbelege wurden online geprüft und persönlich bestätigt. Die vollständige Checkliste und offene Planungsfragen finden Sie in der Übergabe.
Check the photos and confirm the values before completing this visit.|Prüfen Sie die Fotos und bestätigen Sie die Werte, bevor Sie den Termin abschließen.
Checking photos…|Fotos werden geprüft …
Check for new photos|Neue Fotos prüfen
Offline capture is available. Reconnect to analyse photos and complete this visit.|Sie können offline weiter erfassen. Stellen Sie eine Verbindung her, um Fotos zu prüfen und den Termin abzuschließen.
AI photo checks need a server vision key. Saved photos stay pending; they are not marked successful in demo mode.|Die KI-Fotoprüfung benötigt einen API-Schlüssel auf dem Server. Gespeicherte Fotos bleiben im Demo-Modus ungeprüft.
Checking each photo in two passes. You will confirm the result yourself.|Jedes Foto wird zweimal geprüft. Anschließend bestätigen Sie das Ergebnis.
Confirm room and position →|Raum und Position bestätigen →
No meters located. Return to Spaces and mark the equipment you find.|Noch keine Zähler erfasst. Markieren Sie die Zähler unter „Räume“.
Required checks|Erforderliche Prüfungen
All checks resolved|Alle Prüfungen abgeschlossen
Visit completed ✓|Termin abgeschlossen ✓
Complete visit|Termin abschließen
Completion needs a confirmed layout, every room walked, online photo checks and your approval of each photo and reading.|Bestätigen Sie den Grundriss, begehen Sie alle Räume, führen Sie die Online-Fotoprüfung durch und bestätigen Sie jedes Foto und jeden abgelesenen Wert.
Meter close-up|Zähler-Nahaufnahme
Cabinet overview|Schrankübersicht
Saved. Waiting for an online check.|Gespeichert. Online-Prüfung ausstehend.
No photo captured yet.|Noch kein Foto aufgenommen.
Literal serial number|Zählernummer exakt wie auf dem Foto
1.8.0 reading · kWh|Zählerstand 1.8.0 · kWh
Check every character against the image. Use a decimal dot and no thousands separators.|Vergleichen Sie jedes Zeichen mit dem Foto. Verwenden Sie einen Dezimalpunkt und keine Tausendertrennzeichen.
I checked this photo and both values.|Ich habe das Foto und beide Werte geprüft.
I checked this photo and its required details.|Ich habe das Foto und die erforderlichen Details geprüft.
Confirm values & photo|Werte und Foto bestätigen
Confirm photo|Foto bestätigen
✓ Confirmed|✓ Bestätigt
Correct confirmation|Bestätigung korrigieren
Retry AI check|KI-Prüfung wiederholen
The two checks could not agree on every serial or 1.8.0 digit. Take a sharper close-up with both visible.|Die beiden Prüfungen stimmen bei der Zählernummer oder dem Stand 1.8.0 nicht vollständig überein. Nehmen Sie beide Werte in einem schärferen Nahfoto auf.
Not captured|Nicht aufgenommen
Awaiting AI check|KI-Prüfung ausstehend
Retake needed|Neue Aufnahme erforderlich
Your review needed|Ihre Prüfung erforderlich
Required details are visible. Review the photo and confirm it yourself.|Die erforderlichen Details sind sichtbar. Prüfen und bestätigen Sie das Foto.
Name|Name
Visit name|Terminname
Add floor|Etage hinzufügen
Floor name|Etagenname
Room name|Raumname
Add room|Raum hinzufügen
Create visit|Termin erstellen
Import visit|Termin importieren
Export visit|Termin exportieren
Share link|Link teilen
Saved visits|Gespeicherte Termine
This visit|Dieser Termin
Save changes|Änderungen speichern
`.trim().split('\n').map(row => row.split('|')))

const patterns = [
  [/^(\d+) fields?$/, (_, count) => `${count} ${count === '1' ? 'Feld' : 'Felder'}`],
  [/^(\d+) photos?$/, (_, count) => `${count} ${count === '1' ? 'Foto' : 'Fotos'}`],
  [/^Checking (\d+) photos…$/, (_, count) => `${count} ${count === '1' ? 'Foto wird' : 'Fotos werden'} geprüft …`],
  [/^(\d+) photos sorted\. (?:All attached to their slots\.|(\d+) need a retake or confirmation\.)$/, (_, total, open) => `${total} ${total === '1' ? 'Foto einsortiert' : 'Fotos einsortiert'}. ${open ? `${open} ${open === '1' ? 'Foto erfordert' : 'Fotos erfordern'} eine neue Aufnahme oder Bestätigung.` : 'Alle Fotos wurden zugeordnet.'}`],
  [/^(\d+) of (\d+) filled$/, (_, count, total) => `${count} von ${total} ausgefüllt`],
  [/^(\d+) open$/, (_, count) => `${count} offen`],
  [/^(\d+) planning follow-ups?$/, (_, count) => `${count} Rückfragen für die Planung`],
  [/^Confidence: (\d+%)$/, (_, score) => `Konfidenz: ${score}`],
  [/^(.+ €|€[\d.,]+) quoted$/, (_, amount) => `${amount} im Gespräch`],
  [/^(\d+) transcript entries$/, (_, count) => `${count} Transkripteinträge`],
  [/^Open (.+)$/, (_, title) => `Öffnen: ${translated(title)}`],
  [/^Example (.+) photo$/, (_, title) => `Beispielfoto: ${translated(title)}`],
  [/^Site survey \/ (Completed|In progress)$/, (_, status) => `Vor-Ort-Aufnahme / ${status === 'Completed' ? 'Abgeschlossen' : 'In Bearbeitung'}`],
  [/^Synced · version (\d+)$/, (_, version) => `Synchronisiert · Version ${version}`],
  [/^Check (\d+) new photos?$/, (_, count) => `${count} ${count === '1' ? 'neues Foto' : 'neue Fotos'} prüfen`],
  [/^(\d+) things? to resolve$/, (_, count) => `${count} ${count === '1' ? 'offener Punkt' : 'offene Punkte'}`],
  [/^(\d+) of 2 photos saved · (position confirmed|position to confirm)$/, (_, count, status) => `${count} von 2 Fotos gespeichert · ${status === 'position confirmed' ? 'Position bestätigt' : 'Position bestätigen'}`],
  [/^(Walked|Skipped · return later|Not walked) · (\d+) meters$/, (_, status, count) => `${({ Walked: 'Begangen', 'Skipped · return later': 'Übersprungen · später zurückkehren', 'Not walked': 'Nicht begangen' })[status]} · ${count} Zähler`],
  [/^Suggested: (.+?)( · uncertain, check carefully)?$/, (_, value, uncertain) => `Vorschlag: ${translated(value)}${uncertain ? ' · unsicher, bitte genau prüfen' : ''}`],
  [/^Example checklist · every answer shows its evidence\. Correct a field or add a photo and the checklist updates\.$/, () => 'Beispielcheckliste · Jede Antwort zeigt ihre Belege. Korrigierte Felder und neue Fotos aktualisieren die Checkliste.'],
]

let chosenLanguage
try { chosenLanguage = localStorage.getItem(preference) || undefined } catch {}
let language = chosenLanguage === 'de' ? 'de' : 'en'

export const uiLanguage = (fallback = 'en') => chosenLanguage === 'de' || chosenLanguage === 'en' ? chosenLanguage : fallback

function translated(source) {
  const key = source.trim()
  if (language !== 'de' || !key) return source
  let value = translations.get(key)
  if (value === undefined) {
    for (const [pattern, format] of patterns) {
      const match = key.match(pattern)
      if (match) { value = format(...match); break }
    }
  }
  if (value === undefined && key.includes(' · ')) value = key.split(' · ').map(translated).join(' · ')
  return value === undefined ? source : source.replace(key, () => value)
}

export function languageButton() {
  return '<button type="button" class="ui-language" data-ui-language aria-label="Switch language to German"><span data-language="de">DE</span><span aria-hidden="true">/</span><span data-language="en">EN</span></button>'
}

export function setupLanguage(onChange = () => {}) {
  const textSources = new WeakMap()
  const attributeSources = new WeakMap()
  const attributes = ['aria-label', 'title', 'placeholder']
  const original = '[data-original-text], [data-ui-language], script, style, textarea, pre, code, blockquote, [contenteditable]'

  function translateElement(element) {
    if (element.matches('[data-ui-language]')) {
      const label = language === 'de' ? 'Sprache auf Englisch umstellen' : 'Switch language to German'
      if (element.getAttribute('aria-label') !== label) element.setAttribute('aria-label', label)
      return
    }
    if (element.closest(original)) return
    for (const name of attributes) {
      const value = element.getAttribute(name)
      if (value === null) { attributeSources.get(element)?.delete(name); continue }
      const previous = attributeSources.get(element)?.get(name)
      const source = previous?.rendered === value ? previous.source : value
      const rendered = translated(source)
      if (rendered === value && !previous) continue
      const saved = attributeSources.get(element) || new Map()
      saved.set(name, { source, rendered })
      attributeSources.set(element, saved)
      if (value !== rendered) element.setAttribute(name, rendered)
    }
  }

  function translateText(node) {
    const parent = node.parentElement
    if (!parent || parent.closest(original)) return
    const previous = textSources.get(node)
    const source = previous?.rendered === node.data ? previous.source : node.data
    const rendered = language === 'de' && parent.hasAttribute('data-ui-de') ? parent.dataset.uiDe : translated(source)
    if (rendered === node.data && !previous) return
    // An option's visible label can be localized without altering its submitted value.
    if (parent instanceof HTMLOptionElement && !parent.hasAttribute('value')) parent.setAttribute('value', parent.value)
    textSources.set(node, { source, rendered })
    if (node.data !== rendered) node.data = rendered
  }

  function translateTree(node) {
    if (node.nodeType === Node.TEXT_NODE) { translateText(node); return }
    if (node.nodeType !== Node.ELEMENT_NODE) return
    translateElement(node)
    if (node.closest(original)) return
    for (const child of node.childNodes) translateTree(child)
  }

  function update(next) {
    const changed = next !== language
    language = next
    document.documentElement.lang = language
    if (changed) onChange(language)
    translateTree(document.body)
    const title = document.querySelector('title')?.firstChild
    if (title) translateText(title)
  }

  const observer = new MutationObserver(records => {
    for (const record of records) {
      if (record.type === 'attributes') translateElement(record.target)
      if (record.type === 'characterData') translateText(record.target)
      for (const node of record.addedNodes) translateTree(node)
    }
  })
  update(language)
  observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: attributes })

  function setLanguage(next) {
    chosenLanguage = next
    try { localStorage.setItem(preference, next) } catch {}
    update(next)
  }
  document.addEventListener('click', event => {
    if (event.target.closest('[data-ui-language]')) setLanguage(language === 'de' ? 'en' : 'de')
  })
  window.addEventListener('storage', event => {
    if (event.key === preference) {
      chosenLanguage = event.newValue
      update(uiLanguage())
    }
  })
}
