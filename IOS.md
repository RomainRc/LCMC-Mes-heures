# Mes Heures sur iPhone et iPad

Le projet réutilise le code existant dans une application native Capacitor, avec des services Swift pour l’aperçu des PDF, leur partage et l’impression AirPrint. Les calculs, les clients, les relevés et la synchronisation Firebase existante restent partagés. Aucune reprise automatique de données Android n’est faite à la première installation : il faut se connecter au même compte de synchronisation, ou restaurer une sauvegarde JSON.

## Construire le projet

Sur un Mac avec Node.js 22, CocoaPods et Xcode 26 ou plus récent :

```sh
npm ci
npm run ios:sync
npm run ios:open
```

Le projet `ios/` est déjà présent : ne pas relancer `cap add ios`. Ouvrir `ios/App/App.xcworkspace` après la synchronisation. Les dépendances JavaScript sont verrouillées dans `package-lock.json`. Le workflow GitHub **Vérifier l’application iOS** compile l’application sur Mac pour le simulateur, sans certificat Apple.

L’application cible iOS 14 et plus. Le SDK utilisé pour une soumission Apple doit respecter les exigences courantes d’Apple (Xcode 26 et SDK iOS 26 ou plus depuis le 28 avril 2026). Un ancien iPhone compatible peut utiliser l’app même si le SDK de compilation est plus récent.

## Installer sur un véritable iPhone

L’archive de simulateur fournie par le workflow sert aux vérifications techniques sur Mac. **Elle ne s’installe pas sur un iPhone.** Un fichier `.ipa` doit être signé et correspondre à un mode de distribution Apple valide ; l’envoyer simplement par message ne permet pas de l’installer.

Pour un essai sur son propre iPhone avec un Mac, Xcode permet une signature avec un compte Apple personnel, sous les limites de l’équipe personnelle (profils de développement limités à sept jours). Pour le partage auprès d’autres personnes, le parcours prévu est TestFlight avec un abonnement Apple Developer. Romain peut envoyer lui-même les invitations ou un lien de test. Chaque build TestFlight expire après 90 jours et les tests externes peuvent demander une validation Apple. Le prix annoncé est de 99 USD par an, avec tarif local à l’inscription. Aucun paiement ni déploiement TestFlight n’est automatisé dans ce dépôt.

Une fois le compte et l’équipe disponibles, sélectionner l’équipe dans **Signing & Capabilities** de la cible App, vérifier l’identifiant `fr.lcmc.mesheures`, créer l’application correspondante dans App Store Connect, puis archiver avec Xcode et envoyer vers TestFlight. Ne pas placer de mot de passe, certificat, profil privé ou clé Apple dans le dépôt ou le chat.

## À vérifier avant de partager un build

Les tests automatisés couvrent la sauvegarde et la relecture des fichiers, le refus de permission Android, les PDF et les ressources du projet. Une compilation ne valide pas toute l’expérience sur appareil réel. Sur iPhone et iPad, vérifier la saisie et sa conservation après fermeture, la connexion Firebase, un échange avec Android, les PDF sur plusieurs pages, l’enregistrement dans Fichiers, le partage, l’impression et l’import JSON. Aucun nouvel accès au projet Firebase n’a été configuré par cette adaptation ; vérifier les éventuelles restrictions des clés et du service lors du test réel.

Pour une publication App Store, préparer aussi les informations de confidentialité et le parcours de suppression du compte existant. Cette étape de distribution n’est pas incluse dans la compilation de vérification.

## Références officielles

- [Capacitor 7 : iOS](https://capacitorjs.com/docs/v7/ios)
- [Apple : compte développeur et équipe personnelle](https://developer.apple.com/help/account/basics/about-your-developer-account)
- [Apple : abonnement et tarifs](https://developer.apple.com/help/account/membership/program-enrollment/)
- [Apple : TestFlight](https://developer.apple.com/testflight/)
- [Apple : SDK minimum](https://developer.apple.com/support/upcoming-requirements/requirement-20260428a)
