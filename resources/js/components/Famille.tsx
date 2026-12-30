import clsx from 'clsx';
import { BookOpen, Plus, UserPlus } from 'lucide-react';
import { type ReactNode, useLayoutEffect, useRef } from 'react';
import { annees, nomComplet } from '@/lib/arbre';
import { majuscule } from '@/lib/parente';
import { type Genre, useSite } from '@/lib/site';
import type { Personne } from '@/lib/types';
import { Portrait } from './Portrait';
import { Bouton, Ligne, Volet } from './ui';

/** Le trait qui descend de deux parents vers leur enfant. */
function Crochet({ seul, doute }: { seul?: 'gauche' | 'droite'; doute?: boolean }) {
    const d = seul ? 'M50 0 V20' : 'M25 0 V10 H75 V0 M50 10 V20';
    return (
        <svg viewBox="0 0 100 20" preserveAspectRatio="none" className="block h-5 w-full" aria-hidden>
            <path
                d={d}
                fill="none"
                stroke="var(--trait)"
                strokeWidth={1.5}
                strokeDasharray={doute ? '4 4' : undefined}
                vectorEffect="non-scaling-stroke"
            />
        </svg>
    );
}

function Carte({ p, petite, lien = true }: { p: Personne; petite?: boolean; lien?: boolean }) {
    const { arbre, partirDe, dire, garde } = useSite();
    const dates = annees(p);
    return (
        <button
            type="button"
            data-id={p.id}
            onClick={() => partirDe(p.id)}
            className={clsx(
                'relative flex min-w-0 flex-col overflow-hidden rounded-[10px] border border-bord bg-fond text-left active:bg-survol',
                petite ? 'px-2 pt-2.5 pb-2' : 'px-3 pt-3 pb-2.5',
                garde && !garde.has(p.id) && 'opacity-30',
            )}
        >
            <span className="absolute inset-x-0 top-0 h-[3px]" style={{ background: arbre.couleur(p.branche) }} />
            <span
                className={clsx(
                    'truncate font-semibold',
                    petite ? 'text-[13px] leading-[17px]' : 'text-[15px] leading-5',
                )}
            >
                {p.usuel}
            </span>
            {p.nom && (
                <span className={clsx('truncate', petite ? 'text-[12px] leading-4' : 'text-[15px] leading-5')}>
                    {p.nom}
                </span>
            )}
            {!petite && lien && dire(p.id) && (
                <span className="mt-0.5 line-clamp-2 text-[13px] leading-[17px] text-doux">{dire(p.id)}</span>
            )}
            {dates && (
                <span
                    className={clsx(
                        'text-doux tabular-nums',
                        petite ? 'text-[11px] leading-4' : 'text-[13px] leading-[18px]',
                    )}
                >
                    {petite
                        ? dates
                              .replace(/ – /, '–')
                              .replace(/^née? en /, 'n. ')
                              .replace(/^morte? en /, 'm. ')
                        : dates}
                </span>
            )}
        </button>
    );
}

function Manque({
    pour,
    genre,
    children,
    petite,
}: {
    pour: number;
    genre: Genre;
    children: ReactNode;
    petite?: boolean;
}) {
    const { editer } = useSite();
    return (
        <button
            type="button"
            onClick={() => editer({ quoi: 'ajout', genre, pres: pour })}
            className={clsx(
                'flex min-w-0 items-center justify-center gap-1.5 rounded-[10px] border border-dashed border-trait px-2 py-3 text-center text-doux active:bg-survol',
                petite ? 'text-[12px] leading-4' : 'text-sm',
            )}
        >
            <Plus size={14} className="shrink-0" /> {children}
        </button>
    );
}

function Groupe({
    titre,
    genre,
    ajout,
    pour,
    gens,
}: {
    titre: string;
    genre: Genre;
    ajout: string;
    pour: number;
    gens: number[];
}) {
    const { arbre, editer } = useSite();
    return (
        <section className="mt-6">
            <div className="flex items-center justify-between">
                <h2 className="text-[15px] font-semibold">
                    {titre}
                    {gens.length > 1 && (
                        <span className="ml-1.5 font-normal text-doux tabular-nums">{gens.length}</span>
                    )}
                </h2>
                <Bouton
                    allure="nu"
                    petit
                    onClick={() => editer({ quoi: 'ajout', genre, pres: pour })}
                    aria-label={ajout}
                >
                    <Plus size={18} />
                </Bouton>
            </div>
            <div className="mt-1 grid grid-cols-2 gap-2">
                {gens.map((x) => (
                    <Carte key={x} p={arbre.p(x)} />
                ))}
            </div>
        </section>
    );
}

/**
 * L'arbre pour un téléphone : une personne au milieu, sa famille autour, et on se déplace en touchant quelqu'un.
 * Tout tient dans la largeur, on fait juste défiler.
 */
export function Famille() {
    const { arbre, centre, dire, ouvrir, editer, liens } = useSite();
    const p = arbre.p(centre);
    const cadre = useRef<HTMLDivElement>(null);
    useLayoutEffect(() => {
        cadre.current?.scrollTo({ top: 0 });
    }, [centre]);

    const parents = arbre.parents(centre);
    const conjoints = arbre.conjoints(centre);
    const enfants = arbre.enfants(centre);
    const freres = arbre.fratrie(centre);
    const doute = (enfant: number, parent: number) =>
        arbre.liensParents(enfant).some((f) => f.parent === parent && f.doute);
    const lien = dire(centre);
    const lieu = p.naissance?.lieu?.replace(/\(.*?\)/g, '').trim();

    return (
        <div ref={cadre} className="size-full overflow-y-auto overscroll-contain bg-toile">
            <div key={centre} className="mx-auto max-w-md animate-[apparaitre_.25s] px-3 pt-3 pb-8">
                <div className={clsx('grid gap-x-2', parents.length === 1 ? 'grid-cols-1' : 'grid-cols-2')}>
                    {parents.map((x) => {
                        const gp = arbre.parents(x);
                        return (
                            <div key={x} className="flex min-w-0 flex-col justify-end">
                                {gp.length ? (
                                    <>
                                        <div
                                            className={clsx(
                                                'grid gap-1.5',
                                                gp.length === 1 ? 'grid-cols-1' : 'grid-cols-2',
                                            )}
                                        >
                                            {gp.map((g) => (
                                                <Carte key={g} p={arbre.p(g)} petite />
                                            ))}
                                        </div>
                                        <Crochet
                                            seul={gp.length === 1 ? 'gauche' : undefined}
                                            doute={gp.every((g) => doute(x, g))}
                                        />
                                    </>
                                ) : (
                                    <>
                                        <Manque pour={x} genre="parent" petite>
                                            Parents de {arbre.p(x).usuel}
                                        </Manque>
                                        <Crochet seul="gauche" doute />
                                    </>
                                )}
                                <Carte p={arbre.p(x)} />
                            </div>
                        );
                    })}
                    {!parents.length && (
                        <div className="col-span-2">
                            <Manque pour={centre} genre="parent">
                                Ajouter ses parents
                            </Manque>
                        </div>
                    )}
                </div>
                <Crochet
                    seul={parents.length < 2 ? 'gauche' : undefined}
                    doute={!parents.length || parents.every((x) => doute(centre, x))}
                />

                <article className="rounded-[12px] border border-encre bg-encre-pale p-4">
                    <button
                        type="button"
                        className="flex w-full items-center gap-3 text-left"
                        onClick={() => ouvrir(centre)}
                    >
                        <Portrait p={p} taille={52} />
                        <span className="min-w-0 flex-1">
                            <span className="block text-lg leading-6 font-semibold text-balance">{nomComplet(p)}</span>
                            {lien && (
                                <span className="block text-sm text-doux">
                                    {majuscule(lien)}
                                    {liens.get(centre)?.doute && ' (à confirmer)'}
                                </span>
                            )}
                            {(annees(p) || lieu) && (
                                <span className="block truncate text-sm text-doux tabular-nums">
                                    {[annees(p), lieu].filter(Boolean).join(', ')}
                                </span>
                            )}
                            {p.metier && <span className="block truncate text-sm text-doux">{p.metier}</span>}
                        </span>
                    </button>
                    <div className="mt-3.5 grid grid-cols-2 gap-2">
                        <Bouton allure="plein" className="max-md:!px-2" onClick={() => ouvrir(centre)}>
                            <BookOpen size={17} /> {lien === 'toi' ? 'Ta fiche' : 'Sa fiche'}
                        </Bouton>
                        <Volet
                            titre={`Ajouter un proche de ${p.usuel}`}
                            bouton={({ basculer }) => (
                                <Bouton onClick={basculer} className="w-full max-md:!px-2">
                                    <UserPlus size={17} /> Ajouter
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
                                            editer({ quoi: 'ajout', genre: g, pres: centre });
                                        }}
                                    >
                                        {nom}
                                    </Ligne>
                                ))
                            }
                        </Volet>
                    </div>
                </article>

                {conjoints.length > 0 && (
                    <Groupe
                        titre={conjoints.length > 1 ? 'Conjoints' : 'En couple avec'}
                        genre="conjoint"
                        ajout="Ajouter un conjoint"
                        pour={centre}
                        gens={conjoints}
                    />
                )}
                {enfants.length > 0 && (
                    <Groupe titre="Enfants" genre="enfant" ajout="Ajouter un enfant" pour={centre} gens={enfants} />
                )}
                {freres.length > 0 && (
                    <Groupe
                        titre="Frères et sœurs"
                        genre="fratrie"
                        ajout="Ajouter un frère ou une sœur"
                        pour={centre}
                        gens={freres}
                    />
                )}
                <p className="mt-6 text-center text-[13px] text-doux">Touche quelqu’un pour voir sa famille.</p>
            </div>
        </div>
    );
}
