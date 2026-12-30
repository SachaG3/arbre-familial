import { router, useForm, usePage } from '@inertiajs/react';
import { ImagePlus, X } from 'lucide-react';
import { type FormEvent, type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { annees, nomComplet, sansAccents } from '@/lib/arbre';
import { type Formulaire, type Genre, type Partage, useSite } from '@/lib/site';
import { poids } from '@/lib/temps';
import type { Document, Fiche, Personne } from '@/lib/types';
import { ChampsCompte } from './Compte';
import { ChoisirPersonne } from './Recherche';
import { Bouton, Champ, Coche, Fenetre, Segments } from './ui';
import { TYPES } from './Visionneuse';

const vide = (t?: string | null) => (t?.trim() ? t.trim() : null);

/** Dit comment une date écrite librement est comprise. */
function comprendre(t: string): string {
    const s = t.trim();
    if (!s) return 'Exemples : 12 mars 1950, vers 1920, avant 1900';
    if (!/\d{4}/.test(s)) return 'Il faut au moins une année.';
    const m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
    if (m) {
        const d = new Date(Date.UTC(+m[3], +m[2] - 1, +m[1]));
        return d.getUTCDate() === +m[1]
            ? `Le ${d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })}`
            : 'Cette date n’existe pas.';
    }
    return '';
}

const TITRES: Record<Genre, (n: string) => string> = {
    parent: (n) => `Ajouter un parent de ${n}`,
    enfant: (n) => `Ajouter un enfant de ${n}`,
    conjoint: (n) => `Ajouter le conjoint de ${n}`,
    fratrie: (n) => `Ajouter un frère ou une sœur de ${n}`,
};

function FormulairePersonne({
    f,
    onClose,
}: {
    f: Extract<Formulaire, { quoi: 'ajout' | 'personne' }>;
    onClose: () => void;
}) {
    const { arbre, partirDe, ouvrir } = useSite();
    const modifie = f.quoi === 'personne' ? arbre.p(f.id) : null;
    const ajout = f.quoi === 'ajout' ? f : null;
    const [pres, setPres] = useState<Personne | null>(ajout?.pres ? arbre.p(ajout.pres) : null);
    const [genre, setGenre] = useState<Genre>(ajout?.genre ?? 'enfant');
    const [existante, setExistante] = useState(false);
    const [plus, setPlus] = useState(!!modifie);
    const conjoints = pres ? arbre.conjoints(pres.id) : [];
    const nomPropose = () => {
        if (!pres || !ajout) return '';
        if (genre === 'fratrie') return pres.nom ?? '';
        if (genre === 'enfant')
            return pres.sexe === 'F' && conjoints[0] ? (arbre.p(conjoints[0]).nom ?? '') : (pres.nom ?? '');
        // Le premier parent ajouté a souvent le même nom ; pour le second, on laisse vide.
        if (genre === 'parent' && !arbre.parents(pres.id).length) return pres.nom ?? '';
        return '';
    };
    const {
        data,
        setData: poserData,
        post,
        put,
        processing,
        errors,
        transform,
        clearErrors,
    } = useForm({
        prenoms: modifie?.prenoms ?? '',
        usuel: modifie && modifie.usuel !== modifie.prenoms.split(' ')[0] ? modifie.usuel : '',
        nom: modifie?.nom ?? nomPropose(),
        nom_usage: modifie?.nomUsage ?? '',
        autre_nom: modifie?.autreNom ?? '',
        distinction: modifie?.distinction ?? '',
        sexe: (modifie?.sexe ?? '') as string,
        branche: (modifie?.branche ?? pres?.branche ?? null) as number | null,
        vie: (modifie?.vie ??
            (ajout
                ? genre === 'enfant' && (pres?.naissance?.annee ?? 2000) > 1940
                    ? 'vivant'
                    : 'inconnu'
                : 'inconnu')) as string,
        naissance: modifie?.naissance?.texte ?? '',
        naissance_lieu: modifie?.naissance?.lieu ?? '',
        mort: modifie?.mort?.texte ?? '',
        mort_lieu: modifie?.mort?.lieu ?? '',
        metier: modifie?.metier ?? '',
        notes: '',
        details_visibles: false,
        autre_parent: (ajout?.autreParent ?? conjoints[0] ?? null) as number | null,
        doute: false,
        adoption: false,
        marie: false,
    });
    const err = errors as Record<string, string | undefined>;
    /** Corriger un champ efface son message d'erreur. */
    const setData = ((cle: never, valeur: never) => {
        if (typeof cle === 'string') clearErrors(cle);
        poserData(cle, valeur);
    }) as typeof poserData;

    // Le texte de la fiche n'est pas dans l'arbre léger : on le charge avant de modifier.
    const [pret, setPret] = useState(!modifie);
    useEffect(() => {
        if (!modifie) return;
        fetch(`/personnes/${modifie.id}/fiche`, { headers: { accept: 'application/json' } })
            .then((r) => r.json() as Promise<Fiche>)
            .then((x) => {
                setData((d) => ({ ...d, notes: x.notes, details_visibles: x.detailsVisibles }));
                setPret(true);
            })
            .catch(() => undefined);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const ressemblantes = useMemo(() => {
        if (modifie || data.prenoms.trim().length < 2) return [];
        const pr = sansAccents(data.prenoms).split(/\s+/)[0];
        const nom = sansAccents(data.nom);
        const an = Number(data.naissance.match(/\d{4}/)?.[0]);
        return arbre.liste
            .filter((p) => {
                if (nom && sansAccents(p.nom ?? '') !== nom) return false;
                if (!sansAccents(p.prenoms).split(/\s+/).includes(pr) && sansAccents(p.usuel) !== pr) return false;
                return !an || !p.naissance?.annee || Math.abs(p.naissance.annee - an) < 6;
            })
            .slice(0, 3);
    }, [arbre, data.prenoms, data.nom, data.naissance, modifie]);

    const envoyer = (e: FormEvent) => {
        e.preventDefault();
        transform((d) => ({
            prenoms: d.prenoms,
            usuel: vide(d.usuel),
            nom: vide(d.nom),
            nom_usage: vide(d.nom_usage),
            autre_nom: vide(d.autre_nom),
            distinction: vide(d.distinction),
            sexe: vide(d.sexe),
            branche: d.branche,
            vie: d.vie,
            naissance: vide(d.naissance),
            naissance_lieu: vide(d.naissance_lieu),
            mort: d.vie === 'vivant' ? null : vide(d.mort),
            mort_lieu: d.vie === 'vivant' ? null : vide(d.mort_lieu),
            metier: vide(d.metier),
            notes: vide(d.notes),
            details_visibles: d.details_visibles,
            ...(pres && !modifie
                ? {
                      lien: {
                          genre,
                          personne: pres.id,
                          autre_parent: genre === 'enfant' ? d.autre_parent : null,
                          doute: d.doute,
                          adoption: d.adoption,
                          marie: d.marie,
                      },
                  }
                : {}),
        }));
        const suite = {
            preserveScroll: true,
            preserveState: true,
            onSuccess: (page: { flash?: Record<string, unknown> }) => {
                onClose();
                const id = page.flash?.ajoutee;
                if (typeof id === 'number') setTimeout(() => (pres ? ouvrir(id) : partirDe(id, id)), 350);
            },
        };
        if (modifie) put(`/personnes/${modifie.id}`, suite);
        else post('/personnes', suite);
    };
    const relier = (p: Personne) => {
        if (!pres) return;
        router.post(
            '/liens',
            {
                genre,
                personne: pres.id,
                avec: p.id,
                autre_parent: genre === 'enfant' ? data.autre_parent : null,
                doute: data.doute,
                adoption: data.adoption,
                marie: data.marie,
            },
            {
                preserveScroll: true,
                preserveState: true,
                onSuccess: onClose,
                onError: (e) => setLien(Object.values(e)[0]),
            },
        );
    };
    const [lien, setLien] = useState<string | undefined>();
    const titre = modifie
        ? `Modifier la fiche de ${modifie.usuel}`
        : pres
          ? TITRES[genre](pres.usuel)
          : 'Ajouter une personne';

    const reglagesLien = pres && !modifie && (
        <div className="space-y-2.5">
            {genre === 'enfant' && conjoints.length > 0 && (
                <Champ nom="Avec">
                    {(id) => (
                        <select
                            id={id}
                            className="champ"
                            value={data.autre_parent ?? ''}
                            onChange={(e) => setData('autre_parent', e.target.value ? Number(e.target.value) : null)}
                        >
                            {conjoints.map((c) => (
                                <option key={c} value={c}>
                                    {nomComplet(arbre.p(c))}
                                </option>
                            ))}
                            <option value="">Autre parent pas encore connu</option>
                        </select>
                    )}
                </Champ>
            )}
            {genre === 'conjoint' && (
                <Coche oui={data.marie} onChange={(v) => setData('marie', v)}>
                    Ils sont ou étaient mariés
                </Coche>
            )}
            {genre !== 'conjoint' && (
                <>
                    <Coche oui={data.doute} onChange={(v) => setData('doute', v)}>
                        Ce lien est à confirmer
                    </Coche>
                    {genre !== 'fratrie' && (
                        <Coche oui={data.adoption} onChange={(v) => setData('adoption', v)}>
                            C’est une adoption
                        </Coche>
                    )}
                </>
            )}
        </div>
    );

    if (!modifie && !pres && ajout && arbre.liste.length) {
        return (
            <Fenetre titre="Ajouter une personne" onClose={onClose}>
                <p className="px-5 pt-4 pb-2 text-sm text-doux">
                    Choisis d’abord quelqu’un de sa famille qui est déjà dans l’arbre.
                </p>
                <ChoisirPersonne premier onChoix={(p) => setPres(p)} />
            </Fenetre>
        );
    }
    const choixGenre = ajout && !ajout.genre && pres && (
        <Champ nom={`Pour ${nomComplet(pres)}, cette personne est`}>
            {() => (
                <Segments<Genre>
                    nom="Lien"
                    valeur={genre}
                    onChange={setGenre}
                    choix={[
                        { v: 'parent', nom: 'Parent' },
                        { v: 'conjoint', nom: 'Conjoint' },
                        { v: 'enfant', nom: 'Enfant' },
                        { v: 'fratrie', nom: 'Frère, sœur' },
                    ]}
                />
            )}
        </Champ>
    );

    if (existante && pres) {
        return (
            <Fenetre titre={titre} onClose={onClose}>
                <div className="space-y-3 px-5 pt-4 pb-3">
                    {choixGenre}
                    {reglagesLien}
                    {lien && <p className="text-[13px] text-alerte">{lien}</p>}
                </div>
                <div className="border-t border-bord">
                    <ChoisirPersonne
                        premier
                        placeholder="Chercher la personne déjà dans l’arbre"
                        sauf={(p) => p.id === pres.id}
                        onChoix={relier}
                    />
                </div>
                <div className="border-t border-bord px-5 py-3 text-sm">
                    <button type="button" className="text-encre hover:underline" onClick={() => setExistante(false)}>
                        Elle n’est pas dans l’arbre, la créer
                    </button>
                </div>
            </Fenetre>
        );
    }

    return (
        <Fenetre titre={titre} onClose={onClose}>
            <form onSubmit={envoyer}>
                <div className="space-y-4 px-5 py-4">
                    {choixGenre}
                    <div className="grid grid-cols-2 gap-3">
                        <Champ nom="Prénoms" erreur={err.prenoms}>
                            {(id) => (
                                <input
                                    id={id}
                                    data-premier
                                    className="champ"
                                    value={data.prenoms}
                                    onChange={(e) => setData('prenoms', e.target.value)}
                                    autoComplete="off"
                                />
                            )}
                        </Champ>
                        <Champ nom="Nom de naissance" erreur={err.nom}>
                            {(id) => (
                                <input
                                    id={id}
                                    className="champ"
                                    value={data.nom}
                                    onChange={(e) => setData('nom', e.target.value)}
                                    autoComplete="off"
                                />
                            )}
                        </Champ>
                    </div>
                    {ressemblantes.length > 0 && (
                        <div className="rounded-[8px] bg-cote px-3 py-2.5 text-sm">
                            <p>Déjà dans l’arbre ?</p>
                            <ul className="mt-1">
                                {ressemblantes.map((p) => (
                                    <li key={p.id}>
                                        <button
                                            type="button"
                                            className="text-encre hover:underline"
                                            onClick={() => (pres ? relier(p) : (onClose(), partirDe(p.id, p.id)))}
                                        >
                                            {nomComplet(p)} {annees(p)}
                                        </button>
                                        <span className="text-doux">{pres ? ' : relier cette personne' : ''}</span>
                                    </li>
                                ))}
                            </ul>
                        </div>
                    )}
                    <div className="flex flex-wrap gap-x-6 gap-y-3">
                        <div>
                            <p className="mb-1 text-[13px] font-medium">Sexe</p>
                            <Segments
                                nom="Sexe"
                                valeur={data.sexe}
                                onChange={(v) => setData('sexe', v)}
                                choix={[
                                    { v: 'F', nom: 'Femme' },
                                    { v: 'M', nom: 'Homme' },
                                    { v: '', nom: '?' },
                                ]}
                            />
                        </div>
                        <div>
                            <p className="mb-1 text-[13px] font-medium">Aujourd’hui</p>
                            <Segments
                                nom="Aujourd’hui"
                                valeur={data.vie}
                                onChange={(v) => setData('vie', v)}
                                choix={[
                                    { v: 'vivant', nom: 'En vie' },
                                    { v: 'mort', nom: 'Mort' },
                                    { v: 'inconnu', nom: '?' },
                                ]}
                            />
                        </div>
                    </div>
                    {reglagesLien}
                    {err.lien && <p className="text-[13px] text-alerte">{err.lien}</p>}
                    <div className="grid grid-cols-2 gap-3">
                        <Champ nom="Naissance" erreur={err.naissance} aide={comprendre(data.naissance)}>
                            {(id) => (
                                <input
                                    id={id}
                                    className="champ"
                                    value={data.naissance}
                                    onChange={(e) => setData('naissance', e.target.value)}
                                    placeholder="12 mars 1950"
                                    autoComplete="off"
                                />
                            )}
                        </Champ>
                        <Champ nom="À" erreur={err.naissance_lieu}>
                            {(id) => (
                                <input
                                    id={id}
                                    className="champ"
                                    value={data.naissance_lieu}
                                    onChange={(e) => setData('naissance_lieu', e.target.value)}
                                    placeholder="Saint-Junien"
                                    autoComplete="off"
                                />
                            )}
                        </Champ>
                        {data.vie !== 'vivant' && (
                            <>
                                <Champ
                                    nom="Mort"
                                    erreur={err.mort}
                                    aide={data.mort ? comprendre(data.mort) : undefined}
                                >
                                    {(id) => (
                                        <input
                                            id={id}
                                            className="champ"
                                            value={data.mort}
                                            onChange={(e) => setData('mort', e.target.value)}
                                            autoComplete="off"
                                        />
                                    )}
                                </Champ>
                                <Champ nom="À" erreur={err.mort_lieu}>
                                    {(id) => (
                                        <input
                                            id={id}
                                            className="champ"
                                            value={data.mort_lieu}
                                            onChange={(e) => setData('mort_lieu', e.target.value)}
                                            autoComplete="off"
                                        />
                                    )}
                                </Champ>
                            </>
                        )}
                    </div>
                    {data.vie === 'vivant' && (
                        <Coche oui={data.details_visibles} onChange={(v) => setData('details_visibles', v)}>
                            Montrer ses dates et ses détails à la famille
                            <span className="block text-[13px] text-doux">
                                Sinon, tout le monde voit seulement son nom et ses liens.
                            </span>
                        </Coche>
                    )}
                    {!plus ? (
                        <button
                            type="button"
                            className="text-sm text-encre hover:underline"
                            onClick={() => setPlus(true)}
                        >
                            Ajouter le métier, une histoire, un autre nom…
                        </button>
                    ) : (
                        <>
                            <Champ nom="Métier" erreur={err.metier}>
                                {(id) => (
                                    <input
                                        id={id}
                                        className="champ"
                                        value={data.metier}
                                        onChange={(e) => setData('metier', e.target.value)}
                                        autoComplete="off"
                                    />
                                )}
                            </Champ>
                            <Champ nom="À savoir" erreur={err.notes}>
                                {(id) => (
                                    <textarea
                                        id={id}
                                        className="champ min-h-24 resize-y"
                                        disabled={!pret}
                                        value={data.notes}
                                        onChange={(e) => setData('notes', e.target.value)}
                                    />
                                )}
                            </Champ>
                            <div className="grid grid-cols-2 gap-3">
                                <Champ nom="On l’appelle" erreur={err.usuel}>
                                    {(id) => (
                                        <input
                                            id={id}
                                            className="champ"
                                            value={data.usuel}
                                            onChange={(e) => setData('usuel', e.target.value)}
                                            placeholder={data.prenoms.split(' ')[0]}
                                            autoComplete="off"
                                        />
                                    )}
                                </Champ>
                                <Champ nom="Nom d’usage" erreur={err.nom_usage}>
                                    {(id) => (
                                        <input
                                            id={id}
                                            className="champ"
                                            value={data.nom_usage}
                                            onChange={(e) => setData('nom_usage', e.target.value)}
                                            placeholder="Nom de mariage"
                                            autoComplete="off"
                                        />
                                    )}
                                </Champ>
                                <Champ nom="Branche">
                                    {(id) => (
                                        <select
                                            id={id}
                                            className="champ"
                                            value={data.branche ?? ''}
                                            onChange={(e) =>
                                                setData('branche', e.target.value ? Number(e.target.value) : null)
                                            }
                                        >
                                            <option value="">Aucune</option>
                                            {arbre.listeBranches.map((b) => (
                                                <option key={b.id} value={b.id}>
                                                    {b.nom}
                                                </option>
                                            ))}
                                        </select>
                                    )}
                                </Champ>
                                <Champ nom="Pour ne pas confondre" erreur={err.distinction}>
                                    {(id) => (
                                        <input
                                            id={id}
                                            className="champ"
                                            value={data.distinction}
                                            onChange={(e) => setData('distinction', e.target.value)}
                                            placeholder="le père, 1862…"
                                            autoComplete="off"
                                        />
                                    )}
                                </Champ>
                            </div>
                        </>
                    )}
                </div>
                <footer className="sticky bottom-0 flex items-center justify-between gap-3 border-t border-bord bg-fond px-5 py-3 pb-[max(12px,env(safe-area-inset-bottom))]">
                    {pres && !modifie ? (
                        <button
                            type="button"
                            className="text-left text-[13px] text-doux hover:text-encre"
                            onClick={() => setExistante(true)}
                        >
                            Déjà dans l’arbre ?
                        </button>
                    ) : (
                        <span />
                    )}
                    <span className="flex gap-2">
                        <Bouton allure="nu" onClick={onClose}>
                            Annuler
                        </Bouton>
                        <Bouton allure="plein" type="submit" disabled={processing || !pret || !data.prenoms.trim()}>
                            {modifie ? 'Enregistrer' : 'Ajouter'}
                        </Bouton>
                    </span>
                </footer>
            </form>
        </Fenetre>
    );
}

function FormulaireDocument({
    personnes,
    document: d,
    onClose,
}: {
    personnes: number[];
    document?: Document;
    onClose: () => void;
}) {
    const { arbre, admin } = useSite();
    const { data, setData, post, processing, progress, errors } = useForm({
        titre: d?.titre ?? '',
        sous_titre: d?.sousTitre ?? '',
        type: d?.type ?? 'photo',
        description: d?.description ?? '',
        source: d?.source ?? '',
        url: d?.url ?? '',
        prive: d?.prive ?? false,
        personnes: personnes.filter((p) => arbre.personnes.has(p)),
        fichiers: [] as File[],
    });
    const err = errors as Record<string, string | undefined>;
    const [cherche, setCherche] = useState(false);
    const [plus, setPlus] = useState(!!d);
    const [survol, setSurvol] = useState(false);
    const entree = useRef<HTMLInputElement>(null);
    const prendre = (liste: FileList | null) => {
        const f = [...(liste ?? [])];
        if (!f.length) return;
        setData((x) => ({
            ...x,
            fichiers: [...x.fichiers, ...f].slice(0, 12),
            titre: x.titre || f[0].name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' '),
        }));
    };
    const erreurFichiers = err.fichiers ?? Object.entries(err).find(([k]) => k.startsWith('fichiers.'))?.[1];
    return (
        <Fenetre titre={d ? 'Modifier le document' : 'Ajouter un document'} onClose={onClose}>
            <form
                onSubmit={(e) => {
                    e.preventDefault();
                    post(d ? `/documents/${d.id}` : '/documents', {
                        forceFormData: true,
                        preserveScroll: true,
                        preserveState: true,
                        onSuccess: onClose,
                    });
                }}
            >
                <div className="space-y-4 px-5 py-4">
                    <div>
                        <button
                            type="button"
                            data-premier
                            onClick={() => entree.current?.click()}
                            onDragOver={(e) => (e.preventDefault(), setSurvol(true))}
                            onDragLeave={() => setSurvol(false)}
                            onDrop={(e) => (e.preventDefault(), setSurvol(false), prendre(e.dataTransfer.files))}
                            className={`flex w-full flex-col items-center gap-1.5 rounded-[9px] border border-dashed px-4 py-6 text-sm ${survol ? 'border-encre bg-encre-pale' : 'border-doux/50 hover:bg-cote'}`}
                        >
                            <ImagePlus size={20} strokeWidth={1.6} className="text-doux" />
                            {d ? 'Ajouter d’autres images' : 'Choisir des photos ou des PDF'}
                            <span className="text-[13px] text-doux">JPG, PNG, WebP ou PDF, 25 Mo chacun</span>
                        </button>
                        <input
                            ref={entree}
                            type="file"
                            multiple
                            hidden
                            accept="image/jpeg,image/png,image/webp,image/gif,application/pdf"
                            onChange={(e) => (prendre(e.target.files), (e.target.value = ''))}
                        />
                        {data.fichiers.length > 0 && (
                            <ul className="mt-2 space-y-1">
                                {data.fichiers.map((f, i) => (
                                    <li key={`${f.name}${i}`} className="flex items-center gap-2 text-sm">
                                        <span className="min-w-0 flex-1 truncate">{f.name}</span>
                                        <span className="text-[13px] text-doux tabular-nums">{poids(f.size)}</span>
                                        <button
                                            type="button"
                                            aria-label={`Retirer ${f.name}`}
                                            onClick={() =>
                                                setData(
                                                    'fichiers',
                                                    data.fichiers.filter((_, k) => k !== i),
                                                )
                                            }
                                            className="grid size-6 place-items-center rounded-[6px] text-doux hover:bg-survol max-md:size-10"
                                        >
                                            <X size={14} />
                                        </button>
                                    </li>
                                ))}
                            </ul>
                        )}
                        {erreurFichiers && <p className="mt-1 text-[13px] text-alerte">{erreurFichiers}</p>}
                    </div>
                    <Champ nom="Titre" erreur={err.titre}>
                        {(id) => (
                            <input
                                id={id}
                                className="champ"
                                value={data.titre}
                                onChange={(e) => setData('titre', e.target.value)}
                                placeholder="Mariage de Claude et Nicole"
                                autoComplete="off"
                            />
                        )}
                    </Champ>
                    <div className="grid grid-cols-2 gap-3">
                        <Champ nom="Type">
                            {(id) => (
                                <select
                                    id={id}
                                    className="champ"
                                    value={data.type}
                                    onChange={(e) => setData('type', e.target.value)}
                                >
                                    {Object.entries(TYPES).map(([v, n]) => (
                                        <option key={v} value={v}>
                                            {n}
                                        </option>
                                    ))}
                                </select>
                            )}
                        </Champ>
                        <Champ nom="Date et lieu" erreur={err.sous_titre}>
                            {(id) => (
                                <input
                                    id={id}
                                    className="champ"
                                    value={data.sous_titre}
                                    onChange={(e) => setData('sous_titre', e.target.value)}
                                    placeholder="Été 1962, Saint-Junien"
                                    autoComplete="off"
                                />
                            )}
                        </Champ>
                    </div>
                    <div>
                        <p className="mb-1 text-[13px] font-medium">Qui est dessus ?</p>
                        <div className="flex flex-wrap gap-1.5">
                            {data.personnes.map((p) => (
                                <span
                                    key={p}
                                    className="inline-flex items-center gap-1 rounded-full border border-bord py-0.5 pr-1 pl-2.5 text-[13px]"
                                >
                                    {nomComplet(arbre.p(p))}
                                    <button
                                        type="button"
                                        aria-label={`Retirer ${nomComplet(arbre.p(p))}`}
                                        onClick={() =>
                                            setData(
                                                'personnes',
                                                data.personnes.filter((x) => x !== p),
                                            )
                                        }
                                        className="grid size-5 place-items-center rounded-full text-doux hover:bg-survol max-md:size-8"
                                    >
                                        <X size={12} />
                                    </button>
                                </span>
                            ))}
                            <Bouton petit onClick={() => setCherche(!cherche)}>
                                {cherche ? 'Fermer' : 'Ajouter quelqu’un'}
                            </Bouton>
                        </div>
                        {cherche && (
                            <div className="mt-2 overflow-hidden rounded-[9px] border border-bord">
                                <ChoisirPersonne
                                    sauf={(p) => data.personnes.includes(p.id)}
                                    onChoix={(p) => setData('personnes', [...data.personnes, p.id])}
                                />
                            </div>
                        )}
                    </div>
                    {!plus ? (
                        <button
                            type="button"
                            className="text-sm text-encre hover:underline"
                            onClick={() => setPlus(true)}
                        >
                            Ajouter un texte, une source ou un lien…
                        </button>
                    ) : (
                        <>
                            <Champ nom="Ce qu’on y voit" erreur={err.description}>
                                {(id) => (
                                    <textarea
                                        id={id}
                                        className="champ min-h-20 resize-y"
                                        value={data.description}
                                        onChange={(e) => setData('description', e.target.value)}
                                    />
                                )}
                            </Champ>
                            <Champ nom="Source" erreur={err.source}>
                                {(id) => (
                                    <input
                                        id={id}
                                        className="champ"
                                        value={data.source}
                                        onChange={(e) => setData('source', e.target.value)}
                                        placeholder="Album de mamie, archives de Paris…"
                                        autoComplete="off"
                                    />
                                )}
                            </Champ>
                            <Champ nom="Lien" erreur={err.url}>
                                {(id) => (
                                    <input
                                        id={id}
                                        className="champ"
                                        value={data.url}
                                        onChange={(e) => setData('url', e.target.value)}
                                        placeholder="https://"
                                        autoComplete="off"
                                    />
                                )}
                            </Champ>
                        </>
                    )}
                    {admin && (
                        <Coche oui={data.prive} onChange={(v) => setData('prive', v)}>
                            Visible seulement par l’administrateur
                        </Coche>
                    )}
                </div>
                <footer className="sticky bottom-0 flex items-center justify-between gap-2 border-t border-bord bg-fond px-5 py-3 pb-[max(12px,env(safe-area-inset-bottom))]">
                    {d ? (
                        <SupprimerDocument d={d} onClose={onClose} />
                    ) : (
                        <span className="text-[13px] text-doux tabular-nums">
                            {progress?.percentage ? `Envoi : ${Math.round(progress.percentage)} %` : ''}
                        </span>
                    )}
                    <span className="flex gap-2">
                        <Bouton allure="nu" onClick={onClose}>
                            Annuler
                        </Bouton>
                        <Bouton allure="plein" type="submit" disabled={processing || !data.titre.trim()}>
                            {d ? 'Enregistrer' : 'Ajouter'}
                        </Bouton>
                    </span>
                </footer>
            </form>
        </Fenetre>
    );
}

function SupprimerDocument({ d, onClose }: { d: Document; onClose: () => void }) {
    const { admin, editer } = useSite();
    const faire = () => {
        if (window.confirm(`Supprimer « ${d.titre} » ? Tu pourras l’annuler dans l’historique.`))
            router.delete(`/documents/${d.id}`, { preserveScroll: true, onSuccess: onClose });
    };
    return (
        <button
            type="button"
            className="text-[13px] text-alerte hover:underline"
            onClick={() => (admin ? faire() : editer({ quoi: 'admin', suite: faire }))}
        >
            Supprimer
        </button>
    );
}

function FormulaireUnion({ id, onClose }: { id: number; onClose: () => void }) {
    const { arbre, admin, editer } = useSite();
    const u = arbre.donnees.unions.find((x) => x.id === id);
    const { data, setData, put, processing, errors } = useForm({
        type: (u?.type ?? 'couple') as string,
        date: u?.texte ?? '',
        lieu: u?.lieu ?? '',
        fin: u?.fin ?? '',
        fin_type: (u?.finType ?? 'divorce') as string,
    });
    if (!u) return null;
    const noms = `${nomComplet(arbre.p(u.a))} et ${nomComplet(arbre.p(u.b))}`;
    const retirer = () => {
        if (window.confirm(`Retirer le couple ${noms} ? Les deux personnes restent dans l’arbre.`))
            router.delete(`/liens/union/${id}`, { preserveScroll: true, onSuccess: onClose });
    };
    return (
        <Fenetre titre={noms} onClose={onClose}>
            <form
                onSubmit={(e) => {
                    e.preventDefault();
                    put(`/liens/union/${id}`, { preserveScroll: true, preserveState: true, onSuccess: onClose });
                }}
            >
                <div className="space-y-4 px-5 py-4">
                    <Segments
                        nom="Type"
                        valeur={data.type}
                        onChange={(v) => setData('type', v)}
                        choix={[
                            { v: 'mariage', nom: 'Mariés' },
                            { v: 'couple', nom: 'En couple' },
                        ]}
                    />
                    <div className="grid grid-cols-2 gap-3">
                        <Champ
                            nom={data.type === 'mariage' ? 'Mariage' : 'Depuis'}
                            erreur={errors.date}
                            aide={comprendre(data.date)}
                        >
                            {(i) => (
                                <input
                                    id={i}
                                    data-premier
                                    className="champ"
                                    value={data.date}
                                    onChange={(e) => setData('date', e.target.value)}
                                    autoComplete="off"
                                />
                            )}
                        </Champ>
                        <Champ nom="À" erreur={errors.lieu}>
                            {(i) => (
                                <input
                                    id={i}
                                    className="champ"
                                    value={data.lieu}
                                    onChange={(e) => setData('lieu', e.target.value)}
                                    autoComplete="off"
                                />
                            )}
                        </Champ>
                        <Champ nom="Fin, s’il y en a une" erreur={errors.fin}>
                            {(i) => (
                                <input
                                    id={i}
                                    className="champ"
                                    value={data.fin}
                                    onChange={(e) => setData('fin', e.target.value)}
                                    placeholder="1926"
                                    autoComplete="off"
                                />
                            )}
                        </Champ>
                        {data.fin.trim() && (
                            <Champ nom="Comment">
                                {(i) => (
                                    <select
                                        id={i}
                                        className="champ"
                                        value={data.fin_type}
                                        onChange={(e) => setData('fin_type', e.target.value)}
                                    >
                                        <option value="divorce">Divorce</option>
                                        <option value="separation">Séparation</option>
                                    </select>
                                )}
                            </Champ>
                        )}
                    </div>
                </div>
                <footer className="flex items-center justify-between gap-2 border-t border-bord px-5 py-3">
                    <button
                        type="button"
                        className="text-[13px] text-alerte hover:underline"
                        onClick={() => (admin ? retirer() : editer({ quoi: 'admin', suite: retirer }))}
                    >
                        Retirer ce couple
                    </button>
                    <Bouton allure="plein" type="submit" disabled={processing}>
                        Enregistrer
                    </Bouton>
                </footer>
            </form>
        </Fenetre>
    );
}

function FormulaireAdmin({ suite, onClose }: { suite?: () => void; onClose: () => void }) {
    const premiere = usePage<Partage>().props.premiere;
    const { data, setData, post, processing, errors, reset } = useForm({ mail: '', mot_de_passe: '' });
    return (
        <Fenetre titre="Mode administrateur" onClose={onClose}>
            <form
                className="space-y-4 px-5 py-4"
                onSubmit={(e) => {
                    e.preventDefault();
                    post('/admin', {
                        preserveScroll: true,
                        preserveState: true,
                        onError: () => reset('mot_de_passe'),
                        onSuccess: () => {
                            onClose();
                            if (suite) setTimeout(suite, 50);
                        },
                    });
                }}
            >
                <p className="text-sm text-doux">
                    Supprimer et régler le site demandent le compte administrateur. Il reste ouvert 2 heures.
                </p>
                <ChampsCompte
                    mail={data.mail}
                    motDePasse={data.mot_de_passe}
                    erreurs={errors}
                    premiere={premiere}
                    onChange={setData}
                />
                <div className="flex justify-end">
                    <Bouton allure="plein" type="submit" disabled={processing || !data.mail || !data.mot_de_passe}>
                        Ouvrir
                    </Bouton>
                </div>
            </form>
        </Fenetre>
    );
}

/** La même personne a deux fiches : on choisit le doublon, on compare, on réunit. */
function FormulaireFusion({ id, onClose }: { id: number; onClose: () => void }) {
    const { arbre } = useSite();
    const [autre, setAutre] = useState<Personne | null>(null);
    const [erreur, setErreur] = useState<string>();
    const p = arbre.p(id);
    const colonne = (x: Personne, titre: string) => (
        <div className="min-w-0 flex-1 rounded-[9px] border border-bord p-3 text-sm">
            <p className="text-[13px] text-doux">{titre}</p>
            <p className="mt-1 font-medium">{nomComplet(x)}</p>
            <p className="text-doux">{annees(x)}</p>
            <p className="mt-1.5 text-[13px] text-doux">
                {[
                    [arbre.parents(x.id).length, 'parent'],
                    [arbre.enfants(x.id).length, 'enfant'],
                    [x.docs ?? 0, 'document'],
                ]
                    .map(([n, mot]) => `${n} ${mot}${Number(n) > 1 ? 's' : ''}`)
                    .join(', ')}
            </p>
        </div>
    );
    return (
        <Fenetre titre={`Réunir avec ${nomComplet(p)}`} onClose={onClose}>
            {autre ? (
                <div className="px-5 py-4">
                    <div className="flex gap-3">
                        {colonne(p, 'On garde')}
                        {colonne(autre, 'Le doublon')}
                    </div>
                    <p className="mt-3 text-sm text-doux">
                        La fiche gardée récupère les liens, les documents, les souvenirs et ce qui lui manque. Tu
                        pourras annuler dans l’historique.
                    </p>
                    {erreur && <p className="mt-2 text-[13px] text-alerte">{erreur}</p>}
                    <div className="mt-4 flex justify-end gap-2">
                        <Bouton allure="nu" onClick={() => setAutre(null)}>
                            Choisir quelqu’un d’autre
                        </Bouton>
                        <Bouton
                            allure="plein"
                            onClick={() =>
                                router.post(
                                    `/personnes/${id}/fusionner`,
                                    { double: autre.id },
                                    { onSuccess: onClose, onError: (e) => setErreur(Object.values(e)[0]) },
                                )
                            }
                        >
                            Réunir
                        </Bouton>
                    </div>
                </div>
            ) : (
                <ChoisirPersonne
                    premier
                    placeholder="Chercher la fiche en double"
                    sauf={(x) => x.id === id}
                    proposees={arbre.liste.filter((x) => x.id !== id && x.usuel === p.usuel && x.nom === p.nom)}
                    titreProposees="Même nom"
                    onChoix={setAutre}
                />
            )}
        </Fenetre>
    );
}

/** La fenêtre ouverte en ce moment, s'il y en a une. */
export function Formulaires({ recentes }: { recentes: Personne[] }): ReactNode {
    const { formulaire: f, editer, partirDe, ouvrir } = useSite();
    if (!f) return null;
    const fermer = () => editer(null);
    if (f.quoi === 'ajout' || f.quoi === 'personne')
        return <FormulairePersonne key={JSON.stringify(f)} f={f} onClose={fermer} />;
    if (f.quoi === 'document')
        return <FormulaireDocument personnes={f.personnes} document={f.document} onClose={fermer} />;
    if (f.quoi === 'union') return <FormulaireUnion id={f.id} onClose={fermer} />;
    if (f.quoi === 'fusion') return <FormulaireFusion id={f.id} onClose={fermer} />;
    if (f.quoi === 'admin') return <FormulaireAdmin suite={f.suite} onClose={fermer} />;
    return (
        <Fenetre titre="Chercher" onClose={fermer}>
            <ChoisirPersonne
                premier
                proposees={recentes}
                onChoix={(p) => {
                    fermer();
                    if (window.location.pathname === '/') partirDe(p.id, p.id);
                    else ouvrir(p.id);
                }}
                pied={(t) =>
                    t ? (
                        <div className="border-t border-bord px-4 py-2.5 text-sm">
                            <button
                                type="button"
                                className="text-encre hover:underline"
                                onClick={() => editer({ quoi: 'ajout' })}
                            >
                                Ajouter quelqu’un qui manque
                            </button>
                        </div>
                    ) : null
                }
            />
        </Fenetre>
    );
}
