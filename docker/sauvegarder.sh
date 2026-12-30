#!/bin/sh
# Une copie de la base et des documents toutes les nuits. Les 14 dernières bases sont gardées.
set -eu
while :; do
    jour=$(date +%Y-%m-%d)
    if pg_dump --format=custom --no-owner "$DATABASE_URL" > "/sauvegardes/.en-cours" && mv /sauvegardes/.en-cours "/sauvegardes/base-$jour.dump"; then
        arbre arbre:sauvegarder /sauvegardes/documents || echo "Copie des documents incomplète, nouvel essai demain."
        ls -1t /sauvegardes/base-*.dump | tail -n +15 | while read -r vieux; do rm -f "$vieux"; done
        echo "Sauvegarde du $jour faite."
    else
        echo "La sauvegarde a échoué, nouvel essai dans une heure."
        sleep 3600
        continue
    fi
    sleep 86400
done
