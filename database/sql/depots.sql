-- Un lien qui sert une fois, pour qu'une IA envoie les images d'un document. On ne garde que son empreinte.
CREATE TABLE depots (
    id bigserial PRIMARY KEY,
    empreinte text NOT NULL UNIQUE,
    document_id bigint NOT NULL REFERENCES documents (id) ON DELETE CASCADE,
    jeton_id bigint NOT NULL REFERENCES jetons (id) ON DELETE CASCADE,
    expire_le timestamptz NOT NULL DEFAULT now() + interval '15 minutes',
    utilise_le timestamptz
);
CREATE INDEX depots_document ON depots (document_id);
CREATE INDEX depots_jeton ON depots (jeton_id);
