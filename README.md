# L'arbre de la famille

Un site privé pour voir, compléter et partager l'arbre. Fait avec Laravel Rust, React et Inertia, Postgres, et un stockage S3 (Garage).

## Lancer

Il faut [OrbStack](https://orbstack.dev) (ou Docker), et Tailscale pour le lien HTTPS.

```bash
bash lancer.sh
```

Le script crée les secrets, construit le site, importe l'arbre, ouvre le lien HTTPS et affiche les deux mots de passe **une seule fois**.

- `bash lancer.sh --suivre` : pareil, puis le site se met à jour à chaque nouvelle version du dossier.
- `docker compose down` : tout arrêter. Les données restent.
- `docker compose logs -f site` : voir ce qui se passe.

## Les mots de passe

- **Famille** : cinq mots au hasard, à partager. Les majuscules, les accents et les tirets ne comptent pas.
- **Administrateur** : une adresse e-mail et un mot de passe, pour supprimer, annuler ce que les autres ont fait et régler le site. La première fois, l'adresse écrite avec le bon mot de passe devient celle du compte. Le site n'envoie pas d'e-mail.

Perdu ? `docker compose exec site arbre acces:changer famille` (ou `admin`), et `docker compose exec site arbre acces:mail adresse@exemple.fr`. On peut aussi les changer dans Réglages.

## Revenir en arrière

L'historique est rangé par session : tout ce que quelqu'un a fait depuis le même appareil sans s'arrêter plus de deux heures. L'administrateur peut annuler un changement, toute une session, ou remettre l'arbre comme il était juste avant un changement. Une annulation s'annule aussi.

## Les IA (MCP)

L'administrateur crée un jeton dans Réglages, « Accès pour les IA ». L'IA se branche sur `/mcp` avec l'en-tête `Authorization: Bearer <jeton>`. Pour Claude Code :

    claude mcp add --transport http arbre https://<le site>/mcp --header "Authorization: Bearer <jeton>"

C'est un serveur en « code mode », comme celui de Cloudflare : deux outils, `search` (lire la description de l'API) et `execute` (lancer du JavaScript contre elle). Le code tourne dans un bac à sable sans réseau ni fichiers, 20 secondes au plus. Un appel est gardé en entier ou pas du tout, et `essai: true` vérifie sans rien garder. Une IA ne peut rien supprimer et ne voit que le nom des personnes en vie. Elle doit pouvoir joindre le site : si le lien est réservé à Tailscale, elle doit tourner sur un appareil du même réseau.

Pour les vraies images, l'IA demande un lien d'envoi avec `POST /sources/{id}/images` : il sert une seule fois, pendant quinze minutes, pour un seul document (12 images de 25 Mo au plus). Elle envoie ensuite les fichiers avec `curl` sur `/depot/<clé>`. L'envoi apparaît dans l'historique et l'administrateur peut l'annuler. Un jeton coupé ou en lecture seule ferme aussi ses liens.

## L'import

Le dossier `import/` n'est pas dans ce dépôt : il contient les données de la famille. Sans lui, l'arbre démarre vide et on ajoute la première personne sur le site.

`import/arbre.json` contient les personnes, les liens et les documents ; `import/documents/` contient les images. L'import se relance à chaque démarrage sans créer de doublons, et ce que la famille a corrigé sur le site est gardé.

## Les sauvegardes

Toutes les nuits dans `sauvegardes/` : la base (14 jours gardés) et une copie des documents. Pour remettre une base :

```bash
docker compose stop site
docker compose exec -T base pg_restore -U arbre -d arbre --clean --if-exists --no-owner < sauvegardes/base-AAAA-MM-JJ.dump
docker compose start site
```

## Sur un serveur, avec un nom de domaine

Ajoute `DOMAINE=arbre.exemple.fr` dans `.env`, puis `bash lancer.sh`. Caddy obtient le certificat HTTPS tout seul.

## Les images d'archives

Elles servent à la famille, derrière le mot de passe. Les images de l'Essonne sont réservées à un usage privé : elles ne sont pas sur le site. Celles du Rhône et de Lyon ne sont que des liens. Ne rends pas ce site public.
