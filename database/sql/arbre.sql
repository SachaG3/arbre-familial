CREATE TABLE reglages (cle text PRIMARY KEY, valeur text NOT NULL);

CREATE TABLE branches (
    id bigserial PRIMARY KEY,
    cle text UNIQUE,
    nom text NOT NULL,
    description text NOT NULL DEFAULT '',
    position int NOT NULL DEFAULT 0
);

CREATE TABLE personnes (
    id bigserial PRIMARY KEY,
    cle text UNIQUE,
    prenoms text NOT NULL,
    usuel text NOT NULL,
    nom text,
    nom_usage text,
    autre_nom text,
    distinction text,
    sexe text CHECK (sexe IN ('M', 'F')),
    branche_id bigint REFERENCES branches (id) ON DELETE SET NULL,
    vie text NOT NULL DEFAULT 'inconnu' CHECK (vie IN ('vivant', 'mort', 'inconnu')),
    naissance_texte text,
    naissance_date date,
    naissance_annee int,
    naissance_precision text,
    naissance_lieu text,
    mort_texte text,
    mort_date date,
    mort_annee int,
    mort_precision text,
    mort_lieu text,
    metier text,
    notes text NOT NULL DEFAULT '',
    details_visibles boolean NOT NULL DEFAULT false,
    photo_id bigint,
    empreinte text,
    ajoute_par text NOT NULL DEFAULT '',
    cree_le timestamptz NOT NULL DEFAULT now(),
    modifie_le timestamptz NOT NULL DEFAULT now(),
    supprimee_le timestamptz
);

-- Un couple : mariage ou non.
CREATE TABLE unions (
    id bigserial PRIMARY KEY,
    a_id bigint NOT NULL REFERENCES personnes (id),
    b_id bigint NOT NULL REFERENCES personnes (id),
    type text NOT NULL DEFAULT 'couple' CHECK (type IN ('mariage', 'couple')),
    date_texte text,
    date_date date,
    date_annee int,
    date_precision text,
    lieu text,
    fin_texte text,
    fin_type text,
    empreinte text,
    supprimee_le timestamptz,
    CHECK (a_id <> b_id)
);
CREATE UNIQUE INDEX unions_couple ON unions (least(a_id, b_id), greatest(a_id, b_id)) WHERE supprimee_le IS NULL;

CREATE TABLE filiations (
    id bigserial PRIMARY KEY,
    parent_id bigint NOT NULL REFERENCES personnes (id),
    enfant_id bigint NOT NULL REFERENCES personnes (id),
    certitude text NOT NULL DEFAULT 'sure' CHECK (certitude IN ('sure', 'a_confirmer')),
    genre text NOT NULL DEFAULT 'naissance' CHECK (genre IN ('naissance', 'adoption')),
    note text,
    empreinte text,
    supprimee_le timestamptz,
    CHECK (parent_id <> enfant_id)
);
CREATE UNIQUE INDEX filiations_lien ON filiations (parent_id, enfant_id) WHERE supprimee_le IS NULL;
CREATE INDEX filiations_enfant ON filiations (enfant_id);

-- Des frères et sœurs dont on ne connaît pas les parents.
CREATE TABLE fratries (
    id bigserial PRIMARY KEY,
    a_id bigint NOT NULL REFERENCES personnes (id),
    b_id bigint NOT NULL REFERENCES personnes (id),
    certitude text NOT NULL DEFAULT 'sure' CHECK (certitude IN ('sure', 'a_confirmer')),
    empreinte text,
    supprimee_le timestamptz,
    CHECK (a_id <> b_id)
);
CREATE UNIQUE INDEX fratries_lien ON fratries (least(a_id, b_id), greatest(a_id, b_id)) WHERE supprimee_le IS NULL;

CREATE TABLE documents (
    id bigserial PRIMARY KEY,
    cle text UNIQUE,
    numero int,
    titre text NOT NULL,
    sous_titre text,
    type text NOT NULL DEFAULT 'autre',
    description text NOT NULL DEFAULT '',
    source text,
    url text,
    note_image text,
    branche_id bigint REFERENCES branches (id) ON DELETE SET NULL,
    prive boolean NOT NULL DEFAULT false,
    empreinte text,
    ajoute_par text NOT NULL DEFAULT '',
    cree_le timestamptz NOT NULL DEFAULT now(),
    modifie_le timestamptz NOT NULL DEFAULT now(),
    supprimee_le timestamptz
);

CREATE TABLE fichiers (
    id bigserial PRIMARY KEY,
    document_id bigint REFERENCES documents (id),
    chemin text NOT NULL UNIQUE,
    vignette text,
    nom text NOT NULL,
    mime text NOT NULL,
    taille bigint NOT NULL,
    largeur int,
    hauteur int,
    legende text,
    position int NOT NULL DEFAULT 0,
    cree_le timestamptz NOT NULL DEFAULT now(),
    supprimee_le timestamptz
);
CREATE INDEX fichiers_document ON fichiers (document_id);
ALTER TABLE personnes ADD FOREIGN KEY (photo_id) REFERENCES fichiers (id) ON DELETE SET NULL;

CREATE TABLE document_personne (
    id bigserial PRIMARY KEY,
    document_id bigint NOT NULL REFERENCES documents (id),
    personne_id bigint NOT NULL REFERENCES personnes (id),
    UNIQUE (document_id, personne_id)
);
CREATE INDEX document_personne_personne ON document_personne (personne_id);

CREATE TABLE souvenirs (
    id bigserial PRIMARY KEY,
    personne_id bigint NOT NULL REFERENCES personnes (id),
    texte text NOT NULL,
    auteur text NOT NULL,
    cree_le timestamptz NOT NULL DEFAULT now(),
    supprimee_le timestamptz
);
CREATE INDEX souvenirs_personne ON souvenirs (personne_id);

-- L'historique : une opération par geste, et le détail ligne par ligne dans le journal.
CREATE TABLE operations (
    id bigserial PRIMARY KEY,
    auteur text NOT NULL,
    visiteur text,
    admin boolean NOT NULL DEFAULT false,
    genre text NOT NULL,
    resume text NOT NULL,
    personne_id bigint REFERENCES personnes (id) ON DELETE SET NULL,
    document_id bigint REFERENCES documents (id) ON DELETE SET NULL,
    cree_le timestamptz NOT NULL DEFAULT now(),
    annulee_le timestamptz,
    annulee_par text,
    annule_id bigint REFERENCES operations (id)
);
CREATE INDEX operations_personne ON operations (personne_id, id DESC);

CREATE TABLE journal (
    id bigserial PRIMARY KEY,
    operation_id bigint NOT NULL REFERENCES operations (id) ON DELETE CASCADE,
    relation text NOT NULL,
    ligne bigint NOT NULL,
    genre text NOT NULL,
    avant jsonb,
    apres jsonb
);
CREATE INDEX journal_operation ON journal (operation_id, id);

CREATE FUNCTION suivre() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE op bigint := nullif(current_setting('arbre.operation', true), '')::bigint;
BEGIN
    IF op IS NOT NULL THEN
        IF TG_OP = 'INSERT' THEN
            INSERT INTO journal (operation_id, relation, ligne, genre, apres) VALUES (op, TG_TABLE_NAME, NEW.id, 'I', to_jsonb(NEW));
        ELSIF TG_OP = 'UPDATE' THEN
            IF to_jsonb(NEW) <> to_jsonb(OLD) THEN
                INSERT INTO journal (operation_id, relation, ligne, genre, avant, apres) VALUES (op, TG_TABLE_NAME, NEW.id, 'U', to_jsonb(OLD), to_jsonb(NEW));
            END IF;
        ELSE
            INSERT INTO journal (operation_id, relation, ligne, genre, avant) VALUES (op, TG_TABLE_NAME, OLD.id, 'D', to_jsonb(OLD));
        END IF;
    END IF;
    RETURN NULL;
END $$;

DO $$
DECLARE t text;
BEGIN
    FOREACH t IN ARRAY ARRAY['branches', 'personnes', 'unions', 'filiations', 'fratries', 'documents', 'fichiers', 'document_personne', 'souvenirs'] LOOP
        EXECUTE format('CREATE TRIGGER %I AFTER INSERT OR UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION suivre()', t || '_suivi', t);
    END LOOP;
END $$;

-- Ouvre une opération : tout ce qui suit dans la même transaction est noté dessous.
CREATE FUNCTION ouvrir_operation(p_auteur text, p_visiteur text, p_admin boolean, p_genre text, p_resume text, p_personne bigint, p_document bigint) RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE op bigint;
BEGIN
    INSERT INTO operations (auteur, visiteur, admin, genre, resume, personne_id, document_id)
    VALUES (p_auteur, p_visiteur, p_admin, p_genre, p_resume, p_personne, p_document) RETURNING id INTO op;
    PERFORM set_config('arbre.operation', op::text, true);
    RETURN op;
END $$;

-- Défait une opération ligne par ligne, à l'envers. Refuse si quelqu'un a retouché la même chose depuis.
CREATE FUNCTION annuler_operation(p_op bigint, p_auteur text, p_visiteur text, p_admin boolean) RETURNS text LANGUAGE plpgsql AS $$
DECLARE o operations; j journal; actuel jsonb; colonnes text; nouvelle bigint;
BEGIN
    SELECT * INTO o FROM operations WHERE id = p_op FOR UPDATE;
    IF NOT FOUND OR o.annulee_le IS NOT NULL THEN RETURN 'deja'; END IF;
    IF NOT EXISTS (SELECT 1 FROM journal WHERE operation_id = p_op) THEN RETURN 'vide'; END IF;
    BEGIN
        nouvelle := ouvrir_operation(p_auteur, p_visiteur, p_admin, 'annulation', 'a annulé : ' || o.resume, o.personne_id, o.document_id);
        UPDATE operations SET annule_id = p_op WHERE id = nouvelle;
        FOR j IN SELECT * FROM journal WHERE operation_id = p_op ORDER BY id DESC LOOP
            EXECUTE format('SELECT to_jsonb(t) FROM %I t WHERE id = $1', j.relation) INTO actuel USING j.ligne;
            IF j.genre = 'D' THEN
                IF actuel IS NOT NULL THEN RAISE EXCEPTION 'retouche' USING ERRCODE = 'P0A01'; END IF;
                EXECUTE format('INSERT INTO %I SELECT * FROM jsonb_populate_record(NULL::%I, $1)', j.relation, j.relation) USING j.avant;
            ELSE
                IF actuel IS NULL OR (actuel - 'modifie_le' - 'empreinte') <> (j.apres - 'modifie_le' - 'empreinte') THEN
                    RAISE EXCEPTION 'retouche' USING ERRCODE = 'P0A01';
                END IF;
                IF j.genre = 'I' THEN
                    EXECUTE format('DELETE FROM %I WHERE id = $1', j.relation) USING j.ligne;
                ELSE
                    SELECT string_agg(quote_ident(column_name), ', ' ORDER BY ordinal_position) INTO colonnes
                    FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = j.relation;
                    EXECUTE format('UPDATE %I SET (%s) = (SELECT %s FROM jsonb_populate_record(NULL::%I, $1)) WHERE id = $2', j.relation, colonnes, colonnes, j.relation) USING j.avant, j.ligne;
                END IF;
            END IF;
        END LOOP;
        UPDATE operations SET annulee_le = now(), annulee_par = p_auteur WHERE id = p_op;
    EXCEPTION
        WHEN SQLSTATE 'P0A01' OR foreign_key_violation OR unique_violation THEN RETURN 'retouche';
    END;
    RETURN 'ok';
END $$;
