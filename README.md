# LCMC · Mes heures

Application Android et projet iOS de suivi des heures pour **Le Coup de Main du Coin – Erdre et Loire**.

## Version iPhone et iPad

Le projet natif iOS conserve l’interface et les données de l’application. Le service PDF utilise PDFKit, le partage Apple et AirPrint. Les PDF et sauvegardes se retrouvent dans **Fichiers → Sur mon iPhone / iPad → LCMC Mes heures → LCMC**. Le widget reste une fonction Android.

Voir [la préparation et le partage sur iPhone](IOS.md). La compilation de vérification ne produit pas un fichier installable sur un iPhone personnel : la signature Apple et la distribution restent à configurer avec le titulaire du compte. Aucun compte Apple, certificat ni abonnement n’est créé par les scripts.

## Fonctions

- saisie séparée des horaires du matin et de l’après-midi ;
- reprise le soir d’une journée commencée le matin ;
- suivi mensuel des heures, du chiffre d’affaires et des jours travaillés ;
- gestion des exploitations clientes ;
- calendrier, export CSV et sauvegarde JSON ;
- données conservées localement sur l’appareil ;
- fonctionnement hors connexion.

## Télécharger l’APK

Ouvrir l’onglet **Actions**, sélectionner le dernier lancement réussi, puis télécharger l’archive **LCMC-Mes-Heures-APK** dans la rubrique *Artifacts*. Décompresser l’archive et installer `app-debug.apk` sur Android.

> Cette première version est signée automatiquement pour les essais personnels. Une clé privée dédiée sera nécessaire avant une diffusion sur le Play Store.
