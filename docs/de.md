# Verizon Fios Quantum Gateway

Verfolge dein **Verizon-Fios**-Gateway in Gladys Assistant: wer zu Hause ist und wie viele Geräte
verbunden sind. Alles bleibt in deinem lokalen Netz: Die Integration liest die Weboberfläche des
Gateways, wie dein Browser es tut, und ändert dort nie etwas. Dabei spricht sie mit dem Gateway wie die
Home-Assistant-Integration `quantum_gateway`.

Ohne die Hardware entwickelt: Rückmeldungen willkommen, in
[den Issues des Projekts](https://github.com/guim31/gladys-quantum-gateway/issues). Diese
Integration ist nicht mit Verizon verbunden.

## Überblick

- **Anwesenheit**: Jedes Gerät, das du wählst (ein Handy, ein Laptop, eine Konsole am Kabel), wird
  ein Anwesenheitssensor, anwesend, solange das Gateway es als verbunden zeigt, im WLAN oder am
  Kabel.
- **Gateway**: die Anzahl der jetzt verbundenen Geräte.
- **Szenen**: Ein verfolgtes Gerät ist angekommen oder gegangen, ein neues Gerät im Netzwerk; eine
  Aktion, die das Gateway abfragt und seine Werte an die nächsten Schritte weitergibt.
- **Widgets**: das Fios-Gateway und die Geräte zu Hause.
- **Nur lesend**: kein Befehl, am Gateway wird nie etwas geschrieben.

## Voraussetzungen

- Ein Verizon Fios **Quantum Gateway G1100** oder **Fios Router G3100**, die beiden Weboberflächen,
  die die Home-Assistant-Integration kennt. Die Integration findet heraus, welche antwortet. Andere
  Fios-Modelle mit derselben Weboberfläche wie eines davon können auch funktionieren.
- Das **Admin-Passwort** der Weboberfläche (auf dem Etikett des Gateways, wenn du es nicht geändert
  hast).
- Gladys Assistant **5.1.0** oder neuer.

## Konfiguration

- **Adresse des Gateways**: die IP-Adresse der Weboberfläche, `192.168.1.1`, wenn du sie nicht
  geändert hast. Bei Bedarf mit `:Port`. Du kannst auch die Adresse aus deinem Browser einfügen
  (`https://…`): Dann hat ihr Protokoll Vorrang vor der HTTPS-Einstellung.
- **Admin-Passwort**: das Passwort der Weboberfläche.
- **HTTPS verwenden**: standardmäßig an. Schalte es für ein G1100 aus, dessen Weboberfläche nur über
  HTTP antwortet. Das G3100 nutzt immer HTTPS. Das selbstsignierte Zertifikat des Gateways wird
  akzeptiert.
- **Aktualisierungsintervall**: 30 Sekunden bis 5 Minuten (standardmäßig 1 Minute).
- **Abwesenheitsverzögerung (Minuten)**: Ein nicht mehr gesehenes Gerät gilt erst nach dieser
  Verzögerung als abwesend (standardmäßig 5 Minuten): Ein schlafendes Handy verlässt das WLAN für
  ein paar Minuten, ohne das Haus zu verlassen.
- **Zu verfolgende Geräte (optional)**: MAC-Adressen, durch Kommas getrennt. Wenn gesetzt, werden
  nur diese Geräte im Tab „Entdecken“ angeboten; leer werden alle angeboten, die das Gateway kennt.
- **Sprache der Namen**: Sprache der Geräte- und Funktionsnamen, festgelegt, wenn ein Gerät
  hinzugefügt wird (standardmäßig Französisch).

Klicke nach dem Speichern auf **Verbindung testen**: Der Bericht nennt das gefundene Modell (G1100
oder G3100), HTTP oder HTTPS, die verbundenen und bekannten Geräte und wie viele der zu verfolgenden
Geräte das Gateway kennt.

## Geräte

Öffne den Tab **Entdecken** der Integration und füge das Gateway und die zu verfolgenden Geräte
hinzu.

### Das Gateway

| Funktion          | Wert                                           |
| ----------------- | ---------------------------------------------- |
| Verbundene Geräte | Geräte, die laut Gateway gerade verbunden sind |

### Netzwerkgeräte (Anwesenheit)

Die Geräte, die das Gateway kennt, werden im Tab „Entdecken“ angeboten, mit ihrem Namen im Gateway
(die verbundenen zuerst, höchstens 250), oder nur die **Zu verfolgenden Geräte**, wenn du sie
gesetzt hast. Jedes, das du hinzufügst, wird ein Gerät mit einer Funktion, **Anwesenheit**: 1,
solange das Gateway es als verbunden zeigt, 0, sobald es während der Abwesenheitsverzögerung nicht
gesehen wurde. Ein Ausfall des Gateways markiert nie jemanden als abwesend: Die Verzögerung beginnt
neu, sobald das Gateway wieder antwortet.

## Widgets

- **Fios-Gateway**: die jetzt verbundenen Geräte, die Geräte, die das Gateway kennt, und der Zustand
  des Gateways (mit dem Namen, den du ihm in Gladys gegeben hast). Einstellung: _Bekannte Geräte
  anzeigen_.
- **Geräte zu Hause**: die verfolgten Geräte, anwesende zuerst, mit den Namen, die du ihnen in
  Gladys gegeben hast, und seit wann sie abwesend sind. Einstellung: _Anzeigen_ alle oder nur die
  anwesenden.

## Szenen-Auslöser

- **Ein verfolgtes Gerät ist angekommen** und **Ein verfolgtes Gerät ist gegangen**: Die Variablen
  sind das Gerät, sein Name, seine MAC-Adresse und seine IP-Adresse.
- **Neues Gerät im Netzwerk**: Das Gateway listet ein Gerät, das es seit dem Start der Integration
  nicht gelistet hat (nie bei der ersten Abfrage), mit Name, MAC-Adresse und IP-Adresse: um zu
  erfahren, wenn jemand deinem WLAN beitritt.

## Szenen-Aktionen

- **Fios-Gateway abfragen**: fragt das Gateway sofort ab und gibt den nächsten Schritten die Anzahl
  der verbundenen und der bekannten Geräte. Ein Gateway, das nicht gelesen werden kann, stoppt die
  Szene mit einem Fehler, statt alte Werte weiterzugeben.

## Konfigurationsaktionen

- **Verbindung testen**: meldet sich an, fragt das Gateway ab und zeigt, was es gefunden hat, oder
  warum es fehlgeschlagen ist.

## Szenenbeispiele

- Wenn _Ein verfolgtes Gerät ist gegangen_ und es das letzte Handy des Haushalts war, schalte die
  Lichter aus.
- Wenn _Neues Gerät im Netzwerk_, schick dir seinen Namen und seine MAC-Adresse.
- Jeden Abend _Fios-Gateway abfragen_ und dir die Anzahl der verbundenen Geräte schicken.

## Netzwerknutzung

Jede Abfrage lädt eine Seite der Weboberfläche, die Geräteliste, in einer Sitzung, die von Abfrage
zu Abfrage erhalten bleibt. Das Passwort wird nie im Klartext gesendet: Das G1100 erhält es mit
einem Salt gehasht (SHA-512), das G3100 mit MD5 und SHA-512 gehasht, auf neuerer Firmware mit einem
Einmal-Token gesalzen. Das G3100 begrenzt die offenen Sitzungen: Die Integration hält eine und
schließt sie beim Beenden. Ein abgelehntes Passwort wird erst 30 Minuten später erneut versucht,
damit das Gateway seine Anmeldung nicht sperrt; das Speichern der Konfiguration oder **Verbindung
testen** versucht es sofort. Nichts geht ins Internet.

## Fehlerbehebung

- _Das Gateway antwortet unter dieser Adresse nicht_: Prüfe die Adresse in einem Browser, aus dem
  Netz von Gladys, und die Einstellung **HTTPS verwenden** (ein G1100 antwortet eventuell nur über
  HTTP).
- _Keine Weboberfläche eines Fios-Gateways unter dieser Adresse_: Die Adresse antwortet, aber weder
  als G1100 noch als G3100.
- _Passwort vom Gateway abgelehnt_: Prüfe es in der Weboberfläche. Die Integration wartet 30 Minuten,
  bevor sie es erneut versucht, außer du speicherst die Konfiguration.
- _Zu viele offene Sitzungen am Gateway_: Ein G3100 akzeptiert nur wenige Sitzungen; melde dich in
  deinem Browser von seiner Weboberfläche ab oder warte, bis sie ablaufen.

## Grenzen

- Ohne die Hardware entwickelt, nach den Formaten, die die Python-Bibliothek `quantum-gateway` (von
  Home Assistant genutzt) liest und testet: Eine Firmware mit geänderten Seiten wird eventuell nicht
  gelesen. Öffne ein Issue mit Modell und Firmware-Version.
- Die Liste des G1100 sagt verbunden oder nicht; die des G3100 sagt „activity“. Keine nennt das
  WLAN-Band oder die Raten.
- Ein Gateway pro Integration. Repeater werden über das Gateway gesehen.
- WLAN-Einstellungen, Kindersicherung und Neustart sind nicht abgedeckt: Die Integration ist mit
  Absicht nur lesend.
