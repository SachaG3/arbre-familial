import { router, usePage } from '@inertiajs/react';
import clsx from 'clsx';
import {
    ArrowUpRight,
    Camera,
    EyeOff,
    FileText,
    Heart,
    History,
    Link2,
    Locate,
    Merge,
    MoreHorizontal,
    Pencil,
    Plus,
    Trash2,
    UserPlus,
    X,
} from 'lucide-react';
import { type ReactNode, useCallback, useEffect, useMemo, useState } from 'react';
import { annees, nomComplet } from '@/lib/arbre';
import { chemin, majuscule } from '@/lib/parente';
import { type Genre, type Partage, useSite } from '@/lib/site';
import { ilYA } from '@/lib/temps';
import type { Fiche as TFiche, Personne } from '@/lib/types';
import { Portrait } from './Portrait';
import { Bouton, Ligne, Volet } from './ui';
import { Visionneuse, VignetteDocument } from './Visionneuse';

const memoire = new Map<string, TFiche>();

function useFiche(id: number) {
    const { version } = usePage<Partage>().props;
    const { admin } = useSite();
    const cle = `${id}:${version}:${admin}`;
    const [fiche, setFiche] = useState<TFiche | null>(memoire.get(cle) ?? null);
    useEffect(() => {
        const connue = memoire.get(cle);
        if (connue) {
            setFiche(connue);
            return;
        }
        let vivant = true;
        setFiche((f) => (f?.id === id ? f : null));
        fetch(`/personnes/${id}/fiche`, { headers: { accept: 'application/json' } })
            .then((r) => (r.ok ? (r.json() as Promise<TFiche>) : null))
            .then((f) => {
                if (!f || !vivant) return;
                memoire.set(cle, f);
                setFiche(f);
            })
            .catch(() => undefined);
        return () => {
            vivant = false;
        };
    }, [cle, id]);
    return fiche;
}

function Info({ nom, children }: { nom: string; children: ReactNode }) {
    return (
        <div className="grid grid-cols-[104px_1fr] gap-3 py-1 text-sm">
            <dt className="text-doux">{nom}</dt>
            <dd className="min-w-0">{children}</dd>
        </div>
    );
}

function Section({ titre, action, children }: { titre: string; action?: ReactNode; children: ReactNode }) {
    return (
        <section className="border-t border-bord px-5 py-4">
            <div className="mb-2 flex min-h-7 items-center justify-between">
                <h3 className="text-sm font-semibold">{titre}</h3>
                {action}
            </div>
            {children}
        </section>
    );
}

function Proche({ p, detail, doute }: { p: Personne; detail?: ReactNode; doute?: boolean }) {
    const { ouvrir } = useSite();
    return (
        <button
            type="button"
            onClick={() => ouvrir(p.id)}
            className="-mx-2 flex w-[calc(100%+16px)] items-center gap-2.5 rounded-[8px] px-2 py-1.5 text-left hover:bg-survol max-md:py-2.5"
        >
            <Portrait p={p} taille={28} />
            <span className="min-w-0 flex-1">
                <span className="block truncate text-sm">
                    {nomComplet(p)}
                    {doute && (
                        <span className="ml-1.5 rounded-full border border-dashed border-doux/60 px-1.5 text-[11px] text-doux">
                            à confirmer
                        </span>
                    )}
                </span>
                <span className="block truncate text-[12.5px] text-doux tabular-nums">{detail ?? annees(p)}</span>
            </span>
        </button>
    );
}

function Groupe({
    titre,
    genre,
    id,
    children,
    vide,
}: {
    titre: string;
    genre: Genre;
    id: number;
    children?: ReactNode;
    vide: string;
}) {
    const { editer } = useSite();
    return (
        <div className="group/g mb-2 last:mb-0">
            <div className="flex items-center justify-between">
                <h4 className="text-[13px] text-doux">{titre}</h4>
                <button
                    type="button"
                    onClick={() => editer({ quoi: 'ajout', genre, pres: id })}
                    aria-label={vide}
                    title={vide}
                    className="grid size-6 place-items-center rounded-[6px] text-doux hover:bg-survol hover:text-texte max-md:size-10"
                >
                    <Plus size={14} />
                </button>
            </div>
            {children ?? (
                <button
                    type="button"
                    onClick={() => editer({ quoi: 'ajout', genre, pres: id })}
                    className="text-sm text-doux hover:text-encre"
                >
                    {vide}
                </button>
            )}
        </div>
    );
}

const DEMI = { M: 'demi-frère', F: 'demi-sœur', '?': 'demi-frère ou demi-sœur' };

export function Fiche({ id }: { id: number }) {
    const { arbre, centre, dire, ouvrir, partirDe, editer, admin, liens } = useSite();
    const p = arbre.p(id);
    const fiche = useFiche(id);
    const branche = p.branche ? arbre.branches.get(p.branche) : undefined;
    const [vue, setVue] = useState<{ doc: number; image: number } | null>(null);
    const [copie, setCopie] = useState(false);
    const [route, setRoute] = useState(false);
    const [souvenir, setSouvenir] = useState<string | null>(null);
    const [historique, setHistorique] = useState(false);
    useEffect(() => {
        setRoute(false);
        setSouvenir(null);
        setHistorique(false);
        setVue(null);
    }, [id]);

    const parents = arbre.parents(id);
    const conjoints = arbre.conjoints(id);
    const enfants = arbre.enfants(id);
    const freres = arbre.fratrie(id);
    const lien = dire(id);
    const trajet = useMemo(() => (route ? chemin(arbre, centre, id) : []), [route, arbre, centre, id]);
    const documents = fiche?.documents ?? [];
    const images = documents.flatMap((d) =>
        d.fichiers.filter((f) => f.mime.startsWith('image/')).map((f) => ({ f, d })),
    );

    const copier = () => {
        void navigator.clipboard?.writeText(`${window.location.origin}/p/${id}`).then(() => {
            setCopie(true);
            setTimeout(() => setCopie(false), 1800);
        });
    };
    const supprimer = (fermer: () => void) => {
        fermer();
        const faire = () => {
            if (window.confirm(`Supprimer ${nomComplet(p)} de l’arbre ? Tu pourras l’annuler dans l’historique.`))
                router.delete(`/personnes/${id}`);
        };
        if (admin) faire();
        else editer({ quoi: 'admin', suite: faire });
    };
    const fermerVue = useCallback(() => setVue(null), []);

    const evenement = (q?: Personne['naissance']) => (q ? [q.texte, q.lieu].filter(Boolean).join(', ') : '');
    const doutes = arbre.liensParents(id).filter((f) => f.doute);
    const ajouter = (
        <Volet
            titre={`Ajouter un proche de ${p.usuel}`}
            droite
            bouton={({ basculer }) => (
                <Bouton onClick={basculer}>
                    <UserPlus size={15} /> Ajouter un proche
                </Bouton>
            )}
        >
            {(fermer) =>
                (
                    [
                        ['parent', 'Un parent'],
                        ['conjoint', 'Un conjoint'],
                        ['enfant', 'Un enfant'],
                        ['fratrie', 'Un frère ou une sœur'],
                    ] as const
                ).map(([g, nom]) => (
                    <Ligne
                        key={g}
                        onClick={() => {
                            fermer();
                            editer({ quoi: 'ajout', genre: g, pres: id });
                        }}
                    >
                        {nom}
                    </Ligne>
                ))
            }
        </Volet>
    );

    return (
        <article className="flex h-full flex-col" aria-label={nomComplet(p)}>
            <header className="flex items-center justify-between gap-2 py-2 pr-2 pl-5 max-md:py-0">
                <span className="flex min-w-0 items-center gap-2 text-[13px] text-doux">
                    {branche && (
                        <>
                            <span
                                className="size-2 shrink-0 rounded-full"
                                style={{ background: arbre.couleur(p.branche) }}
                            />
                            <span className="truncate">{branche.nom}</span>
                        </>
                    )}
                </span>
                <span className="flex">
                    <Bouton allure="nu" petit onClick={copier} title="Copier le lien de cette fiche">
                        {copie ? 'Lien copié' : <Link2 size={16} aria-label="Copier le lien" />}
                    </Bouton>
                    <Volet
                        titre={nomComplet(p)}
                        droite
                        bouton={({ basculer }) => (
                            <Bouton allure="nu" petit onClick={basculer} aria-label="Autres actions">
                                <MoreHorizontal size={16} />
                            </Bouton>
                        )}
                    >
                        {(fermer) => (
                            <>
                                <Ligne
                                    icone={<Pencil size={15} />}
                                    onClick={() => (fermer(), editer({ quoi: 'personne', id }))}
                                >
                                    Modifier la fiche
                                </Ligne>
                                <Ligne
                                    icone={<FileText size={15} />}
                                    onClick={() => (fermer(), editer({ quoi: 'document', personnes: [id] }))}
                                >
                                    Ajouter un document
                                </Ligne>
                                {images.length > 0 && (
                                    <Ligne
                                        icone={<Camera size={15} />}
                                        onClick={() => {
                                            fermer();
                                            router.put(
                                                `/personnes/${id}/portrait`,
                                                { fichier: p.photo ? null : images[0].f.id },
                                                { preserveScroll: true },
                                            );
                                        }}
                                    >
                                        {p.photo ? 'Retirer la photo' : 'Prendre une image en photo'}
                                    </Ligne>
                                )}
                                <Ligne icone={<History size={15} />} onClick={() => (fermer(), setHistorique(true))}>
                                    Voir les changements
                                </Ligne>
                                <Ligne
                                    icone={<Merge size={15} />}
                                    onClick={() => {
                                        fermer();
                                        const suite = () => editer({ quoi: 'fusion', id });
                                        if (admin) suite();
                                        else editer({ quoi: 'admin', suite });
                                    }}
                                >
                                    Réunir avec un doublon
                                </Ligne>
                                <Ligne icone={<Trash2 size={15} />} alerte onClick={() => supprimer(fermer)}>
                                    Supprimer
                                </Ligne>
                            </>
                        )}
                    </Volet>
                    <Bouton allure="nu" petit onClick={() => ouvrir(null)} aria-label="Fermer la fiche">
                        <X size={17} />
                    </Bouton>
                </span>
            </header>

            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
                <div className="px-5 pt-1 pb-4">
                    <div className="flex items-start gap-3.5">
                        <Portrait p={p} taille={56} />
                        <div className="min-w-0 pt-0.5">
                            <h2 className="text-[22px] leading-7 font-semibold tracking-[-0.01em] text-balance">
                                {nomComplet(p)}
                            </h2>
                            {annees(p) && <p className="mt-0.5 text-sm text-doux tabular-nums">{annees(p)}</p>}
                        </div>
                    </div>
                    {lien && id !== centre && (
                        <p className="mt-3 text-sm">
                            {majuscule(lien)}
                            {liens.get(id)?.doute && <span className="text-doux"> (à confirmer)</span>}{' '}
                            <button
                                type="button"
                                onClick={() => setRoute(!route)}
                                className="text-doux underline decoration-bord underline-offset-3 hover:text-texte"
                                aria-expanded={route}
                            >
                                {route ? 'cacher le chemin' : 'voir le chemin'}
                            </button>
                        </p>
                    )}
                    {route && (
                        <ol className="mt-2 border-l border-bord pl-3">
                            {trajet.map((x) => (
                                <li key={x}>
                                    <button
                                        type="button"
                                        onClick={() => ouvrir(x)}
                                        className={clsx(
                                            'py-0.5 text-left text-sm hover:text-encre',
                                            x === id && 'font-medium',
                                        )}
                                    >
                                        {nomComplet(arbre.p(x))}
                                    </button>
                                </li>
                            ))}
                        </ol>
                    )}
                    <div className="mt-4 flex flex-wrap gap-2">
                        {id !== centre && (
                            <Bouton onClick={() => partirDe(id, id)}>
                                <Locate size={15} /> Partir d’ici
                            </Bouton>
                        )}
                        {ajouter}
                    </div>
                </div>

                <section className="border-t border-bord px-5 py-3">
                    <dl>
                        {(p.prenoms !== p.usuel || p.autreNom) && (
                            <Info nom="Prénoms">{[p.prenoms, p.autreNom].filter(Boolean).join(', ')}</Info>
                        )}
                        {p.nomUsage && <Info nom="Nom d’usage">{p.nomUsage}</Info>}
                        {p.masque ? (
                            <p className="flex items-center gap-2 py-1 text-sm text-doux">
                                <EyeOff size={15} className="shrink-0" /> En vie : on montre seulement son nom et ses
                                liens.
                            </p>
                        ) : (
                            <>
                                <Info nom="Naissance">{evenement(p.naissance) || <Inconnu id={id} />}</Info>
                                {p.vie !== 'vivant' && (
                                    <Info nom="Mort">
                                        {p.mort?.precision === 'apres'
                                            ? `Encore en vie ${p.mort.texte?.replace(/^après /, 'après ')}, suite inconnue`
                                            : evenement(p.mort) || <Inconnu id={id} />}
                                    </Info>
                                )}
                                {(p.metier || p.vie !== 'vivant') && (
                                    <Info nom="Métier">{p.metier || <Inconnu id={id} />}</Info>
                                )}
                            </>
                        )}
                    </dl>
                    {fiche?.notes && <p className="mt-2 text-sm leading-[22px] whitespace-pre-line">{fiche.notes}</p>}
                </section>

                <Section titre="Famille">
                    <Groupe titre="Parents" genre="parent" id={id} vide="Ajouter un parent">
                        {parents.length > 0 &&
                            parents.map((x) => (
                                <Proche
                                    key={x}
                                    p={arbre.p(x)}
                                    doute={arbre.liensParents(id).some((f) => f.parent === x && f.doute)}
                                />
                            ))}
                    </Groupe>
                    {doutes.map((f) => (
                        <p key={f.id} className="mb-2 rounded-[8px] bg-cote px-3 py-2 text-[13px] text-doux">
                            {f.note ?? `Le lien avec ${nomComplet(arbre.p(f.parent))} n’est pas encore prouvé.`}{' '}
                            <button
                                type="button"
                                className="text-encre hover:underline"
                                onClick={() =>
                                    router.put(`/liens/filiation/${f.id}`, { doute: false }, { preserveScroll: true })
                                }
                            >
                                C’est sûr
                            </button>
                        </p>
                    ))}
                    <Groupe
                        titre={conjoints.length > 1 ? 'Conjoints' : 'Conjoint'}
                        genre="conjoint"
                        id={id}
                        vide="Ajouter un conjoint"
                    >
                        {conjoints.length > 0 &&
                            conjoints.map((x) => {
                                const u = arbre.union(id, x);
                                const quand =
                                    u?.type === 'mariage'
                                        ? [
                                              'Mariage',
                                              u.texte &&
                                                  (/^\d{4}$/.test(u.texte) || /^[a-zéû]+ \d{4}$/.test(u.texte)
                                                      ? `en ${u.texte}`
                                                      : /^\d/.test(u.texte)
                                                        ? `le ${u.texte}`
                                                        : u.texte),
                                              u.lieu && `à ${u.lieu}`,
                                          ]
                                              .filter(Boolean)
                                              .join(' ')
                                        : u
                                          ? 'En couple'
                                          : 'Un enfant ensemble';
                                const fin = u?.fin
                                    ? `${u.finType === 'divorce' ? 'divorce' : 'séparation'} : ${u.fin}`
                                    : '';
                                return (
                                    <div key={x} className="flex items-center">
                                        <div className="min-w-0 flex-1">
                                            <Proche p={arbre.p(x)} detail={[quand, fin].filter(Boolean).join(', ')} />
                                        </div>
                                        {u && (
                                            <button
                                                type="button"
                                                onClick={() => editer({ quoi: 'union', id: u.id })}
                                                aria-label="Modifier ce couple"
                                                title="Modifier ce couple"
                                                className="ml-2 grid size-6 shrink-0 max-md:size-10 place-items-center rounded-[6px] text-doux hover:bg-survol hover:text-texte"
                                            >
                                                <Heart size={13} />
                                            </button>
                                        )}
                                    </div>
                                );
                            })}
                    </Groupe>
                    <Groupe
                        titre={enfants.length > 1 ? `Enfants (${enfants.length})` : 'Enfants'}
                        genre="enfant"
                        id={id}
                        vide="Ajouter un enfant"
                    >
                        {enfants.length > 0 &&
                            enfants.map((x) => (
                                <Proche
                                    key={x}
                                    p={arbre.p(x)}
                                    doute={arbre.liensEnfants(id).some((f) => f.enfant === x && f.doute)}
                                />
                            ))}
                    </Groupe>
                    <Groupe
                        titre={freres.length > 1 ? `Frères et sœurs (${freres.length})` : 'Frères et sœurs'}
                        genre="fratrie"
                        id={id}
                        vide="Ajouter un frère ou une sœur"
                    >
                        {freres.length > 0 &&
                            freres.map((x) => (
                                <Proche
                                    key={x}
                                    p={arbre.p(x)}
                                    detail={
                                        arbre.demi(id, x)
                                            ? [DEMI[arbre.p(x).sexe ?? '?'], annees(arbre.p(x))]
                                                  .filter(Boolean)
                                                  .join(', ')
                                            : undefined
                                    }
                                />
                            ))}
                    </Groupe>
                </Section>

                <Section
                    titre={documents.length ? `Documents (${documents.length})` : 'Documents'}
                    action={
                        <Bouton allure="nu" petit onClick={() => editer({ quoi: 'document', personnes: [id] })}>
                            <Plus size={14} /> Ajouter
                        </Bouton>
                    }
                >
                    {!fiche ? (
                        <div className="grid grid-cols-2 gap-2">
                            {p.docs
                                ? Array.from({ length: Math.min(4, p.docs) }, (_, i) => (
                                      <div key={i} className="h-28 animate-pulse rounded-[8px] bg-survol" />
                                  ))
                                : null}
                        </div>
                    ) : documents.length ? (
                        <ul className="grid grid-cols-2 gap-2">
                            {documents.map((d, i) => (
                                <li key={d.id}>
                                    <VignetteDocument d={d} onClick={() => setVue({ doc: i, image: 0 })} />
                                </li>
                            ))}
                        </ul>
                    ) : (
                        <p className="text-sm text-doux">Une photo, un acte, une lettre : tout peut aller ici.</p>
                    )}
                </Section>

                <Section
                    titre="Souvenirs"
                    action={
                        souvenir === null && (
                            <Bouton allure="nu" petit onClick={() => setSouvenir('')}>
                                <Plus size={14} /> Écrire
                            </Bouton>
                        )
                    }
                >
                    {souvenir !== null && (
                        <form
                            className="mb-3"
                            onSubmit={(e) => {
                                e.preventDefault();
                                if (souvenir.trim())
                                    router.post(
                                        `/personnes/${id}/souvenirs`,
                                        { texte: souvenir },
                                        { preserveScroll: true, onSuccess: () => setSouvenir(null) },
                                    );
                            }}
                        >
                            <textarea
                                autoFocus
                                className="champ min-h-24 resize-y"
                                value={souvenir}
                                onChange={(e) => setSouvenir(e.target.value)}
                                maxLength={4000}
                                placeholder={`Ce que tu sais de ${p.usuel}, ou ce qu’on t’a raconté`}
                                aria-label="Souvenir"
                            />
                            <div className="mt-2 flex justify-end gap-2">
                                <Bouton petit allure="nu" onClick={() => setSouvenir(null)}>
                                    Annuler
                                </Bouton>
                                <Bouton petit allure="plein" type="submit" disabled={!souvenir.trim()}>
                                    Garder
                                </Bouton>
                            </div>
                        </form>
                    )}
                    {fiche?.souvenirs.map((s) => (
                        <div key={s.id} className="mb-3 last:mb-0">
                            <p className="text-sm leading-[22px] whitespace-pre-line">{s.texte}</p>
                            <p className="mt-0.5 text-[13px] text-doux">
                                {s.auteur}, {ilYA(s.creeLe)}
                                {(s.aMoi || admin) && (
                                    <button
                                        type="button"
                                        className="ml-2 underline decoration-bord underline-offset-3 hover:text-alerte"
                                        onClick={() => router.delete(`/souvenirs/${s.id}`, { preserveScroll: true })}
                                    >
                                        retirer
                                    </button>
                                )}
                            </p>
                        </div>
                    ))}
                    {fiche && !fiche.souvenirs.length && souvenir === null && (
                        <p className="text-sm text-doux">Personne n’a encore rien raconté.</p>
                    )}
                </Section>

                {(historique || fiche?.ajoutePar) && (
                    <Section titre="Changements">
                        <ul className="space-y-1.5 text-[13px] text-doux">
                            {fiche?.operations.map((o) => (
                                <li key={o.id} className={clsx(o.annulee && 'line-through')}>
                                    <span className="text-texte">{o.auteur}</span> {o.resume}, {ilYA(o.creeLe)}
                                </li>
                            ))}
                            {fiche && !fiche.operations.length && <li>Rien n’a changé depuis l’import.</li>}
                        </ul>
                    </Section>
                )}
                <div className="h-6" />
            </div>
            {vue && <Visionneuse documents={documents} depart={vue.doc} onClose={fermerVue} />}
        </article>
    );
}

function Inconnu({ id }: { id: number }) {
    const { editer } = useSite();
    return (
        <button
            type="button"
            onClick={() => editer({ quoi: 'personne', id })}
            className="inline-flex items-center gap-1 text-doux hover:text-encre"
        >
            Pas trouvé, compléter <ArrowUpRight size={13} />
        </button>
    );
}
