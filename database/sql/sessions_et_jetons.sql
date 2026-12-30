-- Les jetons des IA. On ne garde que leur empreinte : un jeton perdu ne se retrouve pas, il se remplace.
CREATE TABLE jetons (
    id bigserial PRIMARY KEY,
    nom text NOT NULL,
    empreinte text NOT NULL UNIQUE,
    debut text NOT NULL,
    ecrire boolean NOT NULL DEFAULT true,
    cree_le timestamptz NOT NULL DEFAULT now(),
    expire_le timestamptz,
    utilise_le timestamptz,
    revoque_le timestamptz
);

-- Quelle opération en a annulé une autre : annuler l'annulation la remet en vigueur.
ALTER TABLE operations ADD COLUMN annulee_dans bigint REFERENCES operations (id);
UPDATE operations o SET annulee_dans = a.id FROM operations a WHERE a.annule_id = o.id AND o.annulee_le IS NOT NULL;
CREATE INDEX operations_visiteur ON operations (visiteur, id);
CREATE INDEX operations_annulee_dans ON operations (annulee_dans) WHERE annulee_dans IS NOT NULL;

-- Défait une opération ligne par ligne, à l'envers. Échoue si quelqu'un a retouché la même chose depuis.
CREATE FUNCTION defaire(p_op bigint, p_par text, p_dans bigint) RETURNS void LANGUAGE plpgsql AS $$
DECLARE j journal; actuel jsonb; colonnes text;
BEGIN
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
    -- Si c'était une annulation, ce qu'elle avait annulé est de nouveau en vigueur.
    UPDATE operations SET annulee_le = NULL, annulee_par = NULL, annulee_dans = NULL WHERE annulee_dans = p_op;
    UPDATE operations SET annulee_le = now(), annulee_par = p_par, annulee_dans = p_dans WHERE id = p_op;
END $$;

CREATE OR REPLACE FUNCTION annuler_operation(p_op bigint, p_auteur text, p_visiteur text, p_admin boolean) RETURNS text LANGUAGE plpgsql AS $$
DECLARE o operations; nouvelle bigint;
BEGIN
    SELECT * INTO o FROM operations WHERE id = p_op FOR UPDATE;
    IF NOT FOUND OR o.annulee_le IS NOT NULL THEN RETURN 'deja'; END IF;
    IF NOT EXISTS (SELECT 1 FROM journal WHERE operation_id = p_op) THEN RETURN 'vide'; END IF;
    BEGIN
        nouvelle := ouvrir_operation(p_auteur, p_visiteur, p_admin, 'annulation', 'a annulé : ' || o.resume, o.personne_id, o.document_id);
        UPDATE operations SET annule_id = p_op WHERE id = nouvelle;
        PERFORM defaire(p_op, p_auteur, nouvelle);
    EXCEPTION
        WHEN SQLSTATE 'P0A01' OR foreign_key_violation OR unique_violation THEN RETURN 'retouche';
    END;
    RETURN 'ok';
END $$;

-- Défait plusieurs opérations d'un coup, de la plus récente à la plus ancienne, sous une seule ligne d'historique.
-- `p_vise` : seulement celles de cette visite. Vide : celles de tout le monde.
CREATE FUNCTION annuler_plusieurs(p_premier bigint, p_dernier bigint, p_vise text, p_auteur text, p_visiteur text, p_admin boolean, p_resume text) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE o operations; nouvelle bigint; curseur bigint; faits int := 0; restes jsonb := '[]';
BEGIN
    -- Personne n'écrit pendant ce temps : le résultat est exactement celui qu'on a demandé.
    LOCK TABLE operations IN SHARE ROW EXCLUSIVE MODE;
    SELECT coalesce(p_dernier, max(id)) + 1 INTO curseur FROM operations;
    nouvelle := ouvrir_operation(p_auteur, p_visiteur, p_admin, 'annulation', p_resume, NULL, NULL);
    LOOP
        SELECT * INTO o FROM operations q
        WHERE q.id < curseur AND q.id >= p_premier AND q.id <> nouvelle AND q.annulee_le IS NULL AND (p_vise IS NULL OR q.visiteur = p_vise)
          AND EXISTS (SELECT 1 FROM journal WHERE operation_id = q.id)
        ORDER BY q.id DESC LIMIT 1;
        EXIT WHEN NOT FOUND;
        curseur := o.id;
        BEGIN
            PERFORM defaire(o.id, p_auteur, nouvelle);
            faits := faits + 1;
        EXCEPTION
            WHEN SQLSTATE 'P0A01' OR foreign_key_violation OR unique_violation THEN restes := restes || jsonb_build_array(o.auteur || ' ' || o.resume);
        END;
    END LOOP;
    IF faits = 0 THEN DELETE FROM operations WHERE id = nouvelle; END IF;
    RETURN jsonb_build_object('faits', faits, 'restes', restes);
END $$;
