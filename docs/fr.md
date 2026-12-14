# Verizon Fios Quantum Gateway

Suivez votre box **Verizon Fios** dans Gladys Assistant : qui est à la maison et combien d'appareils
sont connectés. Tout reste sur votre réseau local : l'intégration lit l'interface web de la box,
comme le fait votre navigateur, et n'y modifie jamais rien. Elle parle à la box comme l'intégration
Home Assistant `quantum_gateway`.

Développée sans le matériel : vos retours sont bienvenus, dans
[les issues du projet](https://github.com/guim31/gladys-quantum-gateway/issues). Cette intégration
n'est pas affiliée à Verizon.

## Vue d'ensemble

- **Présence** : chaque appareil que vous choisissez (un téléphone, un portable, une console en
  câble) devient un capteur de présence, présent tant que la box le voit connecté, en Wi-Fi ou en
  câble.
- **Box** : le nombre d'appareils connectés.
- **Scènes** : un appareil suivi est arrivé ou parti, un nouvel appareil sur le réseau ; une action
  qui lit la box et donne ses valeurs aux étapes suivantes.
- **Widgets** : la box Fios, et les appareils présents.
- **Lecture seule** : aucune commande, rien n'est jamais écrit sur la box.

## Prérequis

- Une box Verizon Fios **Quantum Gateway G1100** ou **Fios Router G3100**, les deux interfaces web
  que connaît l'intégration Home Assistant. L'intégration trouve celle qui répond. D'autres modèles
  Fios avec la même interface web que l'une d'elles peuvent aussi fonctionner.
- Le **mot de passe admin** de l'interface web (imprimé sur l'étiquette de la box si vous ne l'avez
  pas changé).
- Gladys Assistant **5.1.0** ou plus récent.

## Configuration

- **Adresse de la box** : l'adresse IP de l'interface web, `192.168.1.1` sauf si vous l'avez
  changée. Ajoutez `:port` au besoin. Vous pouvez aussi coller l'adresse de votre navigateur
  (`https://…`) : son protocole l'emporte alors sur le réglage HTTPS.
- **Mot de passe admin** : le mot de passe de l'interface web.
- **Utiliser HTTPS** : activé par défaut. À désactiver pour une G1100 dont l'interface web ne
  répond qu'en HTTP. La G3100 utilise toujours HTTPS. Le certificat auto-signé de la box est
  accepté.
- **Intervalle de rafraîchissement** : de 30 secondes à 5 minutes (1 minute par défaut).
- **Délai de départ (minutes)** : un appareil qui n'est plus vu ne compte comme absent qu'après ce
  délai (5 minutes par défaut) : un téléphone en veille quitte le Wi-Fi quelques minutes sans
  quitter la maison.
- **Appareils à suivre (facultatif)** : adresses MAC séparées par des virgules. Si renseigné, seuls
  ces appareils sont proposés dans l'onglet Découverte ; vide, tous ceux que la box connaît le sont.
- **Langue des noms** : langue des noms d'appareils et de fonctionnalités, fixés quand un appareil
  est ajouté (français par défaut).

Cliquez sur **Tester la connexion** après avoir enregistré : le compte rendu donne le modèle trouvé
(G1100 ou G3100), HTTP ou HTTPS, les appareils connectés et connus, et combien des appareils à
suivre la box connaît.

## Appareils

Ouvrez l'onglet **Découverte** de l'intégration, puis ajoutez la box et les appareils à suivre.

### La box

| Fonctionnalité      | Valeur                                        |
| ------------------- | --------------------------------------------- |
| Appareils connectés | appareils que la box dit connectés maintenant |

### Appareils du réseau (présence)

Les appareils que la box connaît sont proposés dans l'onglet Découverte, avec leur nom dans la box
(les connectés d'abord, 250 au plus), ou seulement les **Appareils à suivre** si vous les avez
renseignés. Chacun que vous ajoutez devient un appareil avec une fonctionnalité, **Présence** : 1
tant que la box le voit connecté, 0 une fois qu'il n'a pas été vu pendant le délai de départ. Une
coupure de la box ne marque jamais personne absent : le délai repart quand la box répond de nouveau.

## Widgets

- **Box Fios** : les appareils connectés, les appareils que la box connaît, et l'état de la box
  (avec le nom que vous lui avez donné dans Gladys). Réglage : _Afficher les appareils connus_.
- **Appareils présents** : les appareils suivis, présents d'abord, avec les noms que vous leur avez
  donnés dans Gladys et depuis combien de temps ils sont absents. Réglage : _Afficher_ tous ou
  seulement les présents.

## Déclencheurs de scène

- **Un appareil suivi est arrivé** et **Un appareil suivi est parti** : les variables sont
  l'appareil, son nom, son adresse MAC et son adresse IP.
- **Nouvel appareil sur le réseau** : la box liste un appareil qu'elle ne listait pas depuis le
  démarrage de l'intégration (jamais à la première lecture), avec son nom, son adresse MAC et son
  adresse IP : pour être prévenu quand quelqu'un rejoint votre Wi-Fi.

## Actions de scène

- **Lire la box Fios** : lit la box tout de suite et donne aux étapes suivantes le nombre
  d'appareils connectés et le nombre d'appareils connus. Une box illisible arrête la scène avec une
  erreur, au lieu de transmettre de vieilles valeurs.

## Actions de configuration

- **Tester la connexion** : se connecte, lit la box et montre ce qu'elle a trouvé, ou pourquoi ça a
  échoué.

## Exemples de scènes

- Quand _Un appareil suivi est parti_ et que c'était le dernier téléphone du foyer, éteindre les
  lumières.
- Quand _Nouvel appareil sur le réseau_, vous envoyer son nom et son adresse MAC.
- Chaque soir, _Lire la box Fios_ et vous envoyer le nombre d'appareils connectés.

## Utilisation du réseau

Chaque lecture charge une page de l'interface web, la liste des appareils, dans une session gardée
d'une lecture à l'autre. Le mot de passe n'est jamais envoyé tel quel : la G1100 le reçoit haché
avec un sel (SHA-512), la G3100 haché en MD5 et SHA-512, salé d'un jeton à usage unique sur son
firmware récent. La G3100 limite les sessions ouvertes : l'intégration en garde une, et la ferme à
son arrêt. Un mot de passe refusé n'est réessayé que 30 minutes plus tard, pour que la box ne
bloque pas sa connexion ; enregistrer la configuration ou **Tester la connexion** réessaie tout de
suite. Rien ne part sur Internet.

## Dépannage

- _La box ne répond pas à cette adresse_ : vérifiez l'adresse dans un navigateur, depuis le réseau
  de Gladys, et le réglage **Utiliser HTTPS** (une G1100 peut ne répondre qu'en HTTP).
- _Pas d'interface web de box Fios à cette adresse_ : l'adresse répond, mais ni comme une G1100 ni
  comme une G3100.
- _Mot de passe refusé par la box_ : vérifiez-le dans l'interface web. L'intégration attend 30
  minutes avant de réessayer, sauf si vous enregistrez la configuration.
- _Trop de sessions ouvertes sur la box_ : une G3100 n'accepte que quelques sessions ;
  déconnectez-vous de son interface web dans votre navigateur, ou attendez qu'elles expirent.

## Limites

- Développée sans le matériel, d'après les formats que lit et teste la bibliothèque Python
  `quantum-gateway` (utilisée par Home Assistant) : un firmware qui a changé ses pages peut ne pas
  être lu. Ouvrez une issue avec le modèle et la version du firmware.
- La liste de la G1100 dit connecté ou non ; celle de la G3100 dit « activity ». Aucune ne donne la
  bande Wi-Fi ni les débits.
- Une box par intégration. Les répéteurs sont vus à travers la box.
- Les réglages Wi-Fi, le contrôle parental et le redémarrage ne sont pas couverts : l'intégration
  est en lecture seule, volontairement.
