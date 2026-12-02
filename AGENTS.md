# Consignes de travail pour Chromatique

## Lire les sources

- Lis le [README du projet](./README.md) et les fichiers concernés avant de modifier le jeu.
- Pour une règle de jeu, consulte l’annexe `code-couleurs-1.0` de l’énoncé cité dans le README. Si le code ou un test la contredit, indique les deux passages. Si l’énoncé laisse plusieurs interprétations possibles, pose la question à la personne responsable du projet avant de choisir.

## Limiter le changement

- Modifie uniquement les fichiers nécessaires à la demande. Garde le jeu utilisable sur GitHub Pages.
- Si la correction révèle un autre problème, décris-le séparément.

## Vérifier le comportement

- Si possible, reproduis le problème avant de le corriger. Rejoue le même scénario après la correction et compare le résultat à celui attendu.
- Si tu modifies la validation, reprends le cas « Proposition absente, tableau creux, longueur ou couleur invalide » dans les [vérifications du README](./README.md#vérifications-et-correction). Vérifie que le premier refus respecte l’ordre du contrat et qu’aucun essai n’est consommé.
- Si le scénario couvre uniquement le défaut, vérifie aussi un cas ordinaire que la modification pourrait affecter.
- Si le résultat diffère de l’attendu, relève l’écart et relis la règle de l’énoncé avant de modifier le code ou le test.

## Rendre compte

- Indique les fichiers modifiés. Pour chaque essai effectué, donne la version essayée, l’action, le résultat attendu et ce que tu as observé.
- Si un contrôle reste à faire, nomme-le et explique ce qui a empêché son exécution. Mets à jour le README quand une règle documentée, un choix, une vérification ou une limite change.
