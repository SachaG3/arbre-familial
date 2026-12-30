import { Link, router } from '@inertiajs/react';
import clsx from 'clsx';
import { Bot, History, Undo2 } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { Cadre } from '@/components/Cadre';
import { Bouton, Fenetre, Vide } from '@/components/ui';
import { majuscule } from '@/lib/parente';
import { useSite } from '@/lib/site';
import { ilYA, periode } from '@/lib/temps';

interface Operation {
    id: number;
    genre: string;
    resume: string;
    personne: number | null;
    document: number | null;
    creeLe: string;
    annuleeLe: string | null;
    annuleePar: string | null;
    annulable: boolean;
    /** Encore en vigueur, et annulable par quelqu'un. */
    vif: boolean;
}

/** Tout ce que quelqu'un a fait depuis le même appareil, sans s'arrêter plus de deux heures. */
interface Seance {
    premier: number;
    dernier: number;
    debut: string;
    fin: string;
    auteur: string;
    total: number;
    vifs: number;
    ia: boolean;
    aMoi: boolean;
    operations: Operation[];
}

const changements = (n: number) => `${n} changement${n > 1 ? 's' : ''}`;
/** « a ajouté Jeanne » devient « Ajouté Jeanne » : le nom est déjà au-dessus. */
const sansNom = (resume: string) => majuscule(resume.replace(/^(a|est) /, ''));

type Demande = { quoi: 'session'; s: Seance } | { quoi: 'retour'; o: Operation; s: Seance };

export default function Historique({ seances, avant }: { seances: Seance[]; avant: number | null }) {
    const { admin, editer } = useSite();
    const [demande, setDemande] = useState<Demande | null>(null);
    return (
        <div className="h-full overflow-y-auto">
            <div className="mx-auto max-w-2xl px-4 py-4 md:px-6 md:py-8">
                <h1 className="pl-(--retrait) text-xl font-semibold">Historique</h1>
                <p className="mt-1 max-w-prose text-sm text-doux">
                    Tout ce qui change est noté ici, session par session, et rien n’est perdu.{' '}
                    {admin ? (
                        'Tu peux annuler un changement, toute une session, ou remettre l’arbre comme il était avant.'
                    ) : (
                        <>
                            Tu peux annuler ce que tu as fait.{' '}
                            <button
                                type="button"
                                className="text-encre hover:underline"
                                onClick={() => editer({ quoi: 'admin' })}
                            >
                                Annuler ce que les autres ont fait
                            </button>
                        </>
                    )}
                </p>
                {!seances.length && (
                    <Vide titre="Rien n’a encore changé">
                        Ajoute quelqu’un ou complète une fiche : ça s’écrira ici.
                    </Vide>
                )}
                {seances.map((s) => (
                    <Bloc key={`${s.premier}-${s.dernier}`} s={s} demander={setDemande} />
                ))}
                <div className="mt-6 flex justify-between text-sm">
                    {avant ? (
                        <Link href="/historique" className="text-encre hover:underline">
                            Le plus récent
                        </Link>
                    ) : (
                        <span />
                    )}
                    {seances.length === 15 && (
                        <Link href={`/historique?avant=${seances[14].dernier}`} className="text-encre hover:underline">
                            Plus ancien
                        </Link>
                    )}
                </div>
            </div>
            {demande && (
                <Confirmer demande={demande} seances={avant ? null : seances} onClose={() => setDemande(null)} />
            )}
        </div>
    );
}

function Bloc({ s, demander }: { s: Seance; demander: (d: Demande) => void }) {
    const { admin, arbre, ouvrir } = useSite();
    const [tout, setTout] = useState(false);
    const visibles = tout || s.operations.length <= 6 ? s.operations : s.operations.slice(0, 5);
    const caches = s.operations.length - visibles.length;
    return (
        <section className="mt-7">
            <header className="flex items-end gap-3 border-b border-bord pb-2">
                <div className="min-w-0 flex-1">
                    <h2 className="flex items-center gap-1.5 text-[15px] font-semibold">
                        {s.ia && <Bot size={16} className="shrink-0 text-encre" aria-label="Une IA" />}
                        <span className="truncate">{s.auteur}</span>
                        {s.aMoi && <span className="font-normal text-doux">(toi)</span>}
                    </h2>
                    <p className="text-[13px] text-doux">
                        {majuscule(periode(s.debut, s.fin))}, {changements(s.total)}
                    </p>
                </div>
                {admin && s.vifs > 1 && (
                    <Bouton petit onClick={() => demander({ quoi: 'session', s })}>
                        <Undo2 size={14} /> Tout annuler
                    </Bouton>
                )}
            </header>
            <ul>
                {visibles.map((o) => (
                    <li key={o.id} className="flex items-center gap-2 border-b border-bord/60 py-2.5 text-sm">
                        <div className={clsx('min-w-0 flex-1', o.annuleeLe && 'text-doux')}>
                            <p className={clsx('break-words', o.annuleeLe && 'line-through')}>{sansNom(o.resume)}</p>
                            <p className="text-[13px] text-doux">
                                {ilYA(o.creeLe)}
                                {o.annuleeLe && `, annulé par ${o.annuleePar}`}
                                {o.personne && arbre.personnes.has(o.personne) && (
                                    <button
                                        type="button"
                                        className="ml-2 underline decoration-bord underline-offset-3 hover:text-texte"
                                        onClick={() => ouvrir(o.personne)}
                                    >
                                        voir la fiche
                                    </button>
                                )}
                            </p>
                        </div>
                        {admin && o.vif && (
                            <Bouton
                                petit
                                allure="nu"
                                title="Remettre l’arbre comme avant ce changement"
                                aria-label="Remettre l’arbre comme avant ce changement"
                                onClick={() => demander({ quoi: 'retour', o, s })}
                            >
                                <History size={15} />
                            </Bouton>
                        )}
                        {o.annulable && (
                            <Bouton
                                petit
                                onClick={() => router.post(`/operations/${o.id}/annuler`, {}, { preserveScroll: true })}
                            >
                                <Undo2 size={14} /> Annuler
                            </Bouton>
                        )}
                    </li>
                ))}
            </ul>
            {caches > 0 && (
                <button
                    type="button"
                    className="mt-2 text-sm text-encre hover:underline max-md:py-2"
                    onClick={() => setTout(true)}
                >
                    Voir les {caches} autres
                </button>
            )}
        </section>
    );
}

function Confirmer({
    demande,
    seances,
    onClose,
}: {
    demande: Demande;
    /** Les sessions affichées, si on est sur la première page : elles disent combien de changements partiront. */
    seances: Seance[] | null;
    onClose: () => void;
}) {
    const [attente, setAttente] = useState(false);
    const envoyer = (url: string, corps: Record<string, number>) => {
        setAttente(true);
        router.post(url, corps, { onFinish: () => (setAttente(false), onClose()) });
    };
    const { s } = demande;
    if (demande.quoi === 'session')
        return (
            <Fenetre titre="Annuler toute la session" onClose={onClose}>
                <div className="space-y-4 px-5 py-4 text-sm">
                    <p>
                        <span className="font-medium">{s.auteur}</span>, {periode(s.debut, s.fin)} :{' '}
                        {changements(s.vifs)} à défaire.
                    </p>
                    <p className="text-doux">
                        Si quelqu’un d’autre a continué sur une de ces fiches, elle reste comme elle est. Tu pourras
                        revenir sur cette annulation dans l’historique.
                    </p>
                    <div className="flex justify-end gap-2">
                        <Bouton allure="nu" onClick={onClose}>
                            Garder
                        </Bouton>
                        <Bouton
                            allure="plein"
                            disabled={attente}
                            onClick={() => envoyer(`/seances/${s.premier}/annuler`, { dernier: s.dernier })}
                        >
                            Tout annuler
                        </Bouton>
                    </div>
                </div>
            </Fenetre>
        );
    const { o } = demande;
    const depuis = seances?.flatMap((x) => x.operations.filter((y) => y.vif && y.id >= o.id).map(() => x.auteur)) ?? [];
    const auteurs = [...new Set(depuis)];
    return (
        <Fenetre titre="Revenir en arrière" onClose={onClose}>
            <div className="space-y-4 px-5 py-4 text-sm">
                <p>
                    L’arbre redevient comme il était juste avant ce changement :{' '}
                    <span className="font-medium">{sansNom(o.resume)}</span>.
                </p>
                <p className="text-doux">
                    {depuis.length > 0
                        ? `${majuscule(changements(depuis.length))} de ${auteurs.join(', ')} ${depuis.length > 1 ? 'seront défaits' : 'sera défait'}.`
                        : 'Tout ce qui a été fait depuis, par tout le monde, sera défait.'}{' '}
                    Tu pourras revenir sur ce retour dans l’historique.
                </p>
                <div className="flex justify-end gap-2">
                    <Bouton allure="nu" onClick={onClose}>
                        Laisser comme ça
                    </Bouton>
                    <Bouton
                        allure="plein"
                        disabled={attente}
                        onClick={() => envoyer(`/operations/${o.id}/revenir`, {})}
                    >
                        Revenir en arrière
                    </Bouton>
                </div>
            </div>
        </Fenetre>
    );
}

Historique.layout = (page: ReactNode) => <Cadre>{page}</Cadre>;
