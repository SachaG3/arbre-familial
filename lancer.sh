#!/usr/bin/env bash
# Lance tout le site d'un coup : secrets, base, stockage, site, sauvegardes, puis le lien HTTPS Tailscale.
#
#   bash lancer.sh            lance ou met à jour le site
#   bash lancer.sh --suivre   pareil, puis se remet à jour à chaque nouvelle version du dossier
set -euo pipefail

# Tout est dans une fonction : le script est lu en entier avant de commencer, donc on peut le mettre à jour pendant qu'il tourne.
principal() {
cd "$(dirname "$0")"
export PATH="$HOME/.orbstack/bin:/usr/local/bin:/opt/homebrew/bin:$PATH"

dire() { printf '\n\033[1m%s\033[0m\n' "$1"; }
lire() { sed -n "s/^$1=//p" .env | tail -n 1; }
ecrire() {
    grep -v "^$1=" .env > .env.nouveau || true
    printf '%s=%s\n' "$1" "$2" >> .env.nouveau
    mv .env.nouveau .env
}

# --- Docker ---
if ! command -v docker >/dev/null; then
    echo "Docker n'est pas là. Installe OrbStack (https://orbstack.dev), ouvre-le une fois, puis relance ce script."
    exit 1
fi
if ! docker info >/dev/null 2>&1; then
    dire "J'ouvre OrbStack…"
    open -a OrbStack 2>/dev/null || open -a Docker 2>/dev/null || true
    for _ in $(seq 60); do docker info >/dev/null 2>&1 && break; sleep 2; done
    docker info >/dev/null 2>&1 || { echo "Docker ne répond pas. Ouvre OrbStack, puis relance ce script."; exit 1; }
fi

# --- Les secrets, créés une seule fois et gardés sur cet ordinateur ---
umask 077
touch .env
hasard() { openssl rand -hex "$1"; }
[ -n "$(lire APP_KEY)" ] || ecrire APP_KEY "base64:$(openssl rand -base64 32)"
[ -n "$(lire POSTGRES_PASSWORD)" ] || ecrire POSTGRES_PASSWORD "$(hasard 24)"
[ -n "$(lire S3_CLE)" ] || ecrire S3_CLE "GK$(hasard 16)"
[ -n "$(lire S3_SECRET)" ] || ecrire S3_SECRET "$(hasard 32)"
[ -n "$(lire GARAGE_RPC_SECRET)" ] || ecrire GARAGE_RPC_SECRET "$(hasard 32)"
[ -n "$(lire GARAGE_ADMIN_TOKEN)" ] || ecrire GARAGE_ADMIN_TOKEN "$(hasard 32)"
if [ -z "$(lire PORT)" ]; then
    for p in 8080 8787 8099 18080; do
        if ! (exec 3<>"/dev/tcp/127.0.0.1/$p") 2>/dev/null; then ecrire PORT "$p"; break; fi
    done
fi
PORT=$(lire PORT)
mkdir -p sauvegardes import
# Sur Linux, le site écrit ses sauvegardes sous un autre utilisateur. Sur Mac, Docker s'en occupe.
if [ "$(uname)" = Linux ]; then chown 10001 sauvegardes 2>/dev/null || chmod 777 sauvegardes; chmod -R go+rX import; fi

# --- L'adresse HTTPS : Tailscale si possible ---
TS=""
for t in tailscale /Applications/Tailscale.app/Contents/MacOS/Tailscale; do
    if command -v "$t" >/dev/null 2>&1; then TS="$t"; break; fi
done
TSPORT=""
if [ -z "$(lire DOMAINE)" ] && [ -n "$TS" ] && NOM=$("$TS" status --json 2>/dev/null | sed -n 's/.*"DNSName": *"\([^"]*\)\.".*/\1/p' | head -n 1) && [ -n "$NOM" ]; then
    SERVI=$("$TS" serve status --json 2>/dev/null || echo '{}')
    # Le port 443 s'il est libre ou déjà à nous ; sinon un autre, pour ne rien casser de ce que Tailscale sert déjà.
    for p in 443 8443 10443 9443; do
        if ! printf '%s' "$SERVI" | grep -q ":$p\"\|\"$p\"" || printf '%s' "$SERVI" | tr -d ' \n' | grep -q ":$p\":{\"Handlers\":{\"/\":{\"Proxy\":\"http://127.0.0.1:$PORT\"}}}"; then TSPORT=$p; break; fi
    done
    if [ "$TSPORT" = 443 ]; then ecrire APP_URL "https://$NOM"; else ecrire APP_URL "https://$NOM:$TSPORT"; fi
elif [ -n "$(lire DOMAINE)" ]; then
    ecrire APP_URL "https://$(lire DOMAINE)"
else
    ecrire APP_URL "http://localhost:$PORT"
fi
URL=$(lire APP_URL)

monter() {
    dire "Je construis et je lance le site. La première fois, compte quelques minutes…"
    local profil=()
    [ -z "$(lire DOMAINE)" ] || profil=(--profile domaine)
    # Le journal aide à comprendre une panne. Il ne contient aucun mot de passe.
    if docker compose ${profil[@]+"${profil[@]}"} up -d --build --wait --remove-orphans 2>&1 | tee journal-lancement.txt; then return 0; fi
    docker compose logs --no-color --tail 120 site stockage base > journal-panne.txt 2>&1 || true
    echo "Le lancement a échoué. Les détails sont dans journal-lancement.txt et journal-panne.txt."
    return 1
}

partager() {
    [ -n "$TSPORT" ] || return 0
    dire "J'ouvre le lien HTTPS avec Tailscale…"
    # Si Tailscale demande d'activer HTTPS, il affiche une adresse à ouvrir, puis continue tout seul.
    "$TS" serve --bg --https="$TSPORT" "http://127.0.0.1:$PORT" || echo "Tailscale n'a pas pu ouvrir le lien. Le site marche quand même ici : http://localhost:$PORT"
}

version() { cat VERSION 2>/dev/null || echo 0; }

VUE=$(version)
monter
partager
MOTS=$(docker compose exec -T site arbre acces:initialiser)
dire "Le site est prêt : $URL"
if [ -n "$MOTS" ]; then
    echo
    echo "Les mots de passe, affichés une seule fois. Note-les maintenant :"
    echo
    echo "$MOTS"
    echo
    echo "Celui de la famille se partage. Celui de l'administrateur est pour toi :"
    echo "la première fois, tu écris aussi ton adresse e-mail, et elle devient celle du compte."
    echo "Perdu ? docker compose exec site arbre acces:changer famille   (ou admin)"
fi
command -v open >/dev/null && open "$URL" || true

if [ "${1:-}" = "--suivre" ]; then
    dire "Laisse cette fenêtre ouverte : le site se met à jour tout seul à chaque nouvelle version. Ctrl+C pour arrêter."
    while sleep 5; do
        N=$(version)
        if [ "$N" != "$VUE" ]; then
            VUE=$N
            dire "Nouvelle version $N"
            if monter; then dire "À jour : $URL"; else echo "Cette version ne se lance pas, l'ancienne continue. J'attends la suivante."; fi
        fi
    done
fi
}

principal "$@"
exit
