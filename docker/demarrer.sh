#!/bin/sh
# Prépare la base, importe l'arbre la première fois, puis lance le site.
set -eu
arbre migrate --force
if [ -f /import/arbre.json ]; then
    for _ in $(seq 60); do curl -s -o /dev/null "$AWS_ENDPOINT" && break; sleep 1; done
    # Se relance sans doublons : les corrections de la famille sont gardées.
    for essai in 1 2 3 4 5; do
        arbre arbre:importer /import && break
        echo "L'import n'a pas abouti (essai $essai). Je recommence."
        sleep 3
    done
fi
exec arbre serve --host 0.0.0.0 --port 8000
