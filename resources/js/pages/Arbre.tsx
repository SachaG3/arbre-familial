import { usePage } from '@inertiajs/react';
import { ChevronDown, Download, Settings2, UserRound } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { Cadre } from '@/components/Cadre';
import { BoutonFiltres, Puces } from '@/components/Filtrer';
import { Portrait } from '@/components/Portrait';
import { ChoisirPersonne } from '@/components/Recherche';
import { Eventail } from '@/components/Eventail';
import { Famille } from '@/components/Famille';
import { Toile } from '@/components/Toile';
import { Tout } from '@/components/Tout';
import { Bouton, Coche, Fenetre, Segments, Vide, Volet } from '@/components/ui';
import { nomComplet } from '@/lib/arbre';
import type { Mode } from '@/lib/disposition';
import { type Partage, useSite } from '@/lib/site';
import { useTelephone } from '@/lib/telephone';

type Vue = Mode | 'eventail' | 'famille' | 'tout';

function garde<T>(cle: string, defaut: T): T {
    try {
        return (JSON.parse(localStorage.getItem(cle) ?? 'null') as T) ?? defaut;
    } catch {
        return defaut;
    }
}

export default function PageArbre() {
    const { arbre, editer } = useSite();
    // Un arbre tout neuf : il n'y a encore personne au centre.
    if (!arbre.liste.length)
        return (
            <div className="grid h-full place-items-center">
                <Vide titre="L’arbre est vide">
                    <p>Commence par toi, ou par la personne que tu connais le mieux. Les autres viendront autour.</p>
                    <Bouton allure="plein" className="mt-4" onClick={() => editer({ quoi: 'ajout' })}>
                        Ajouter la première personne
                    </Bouton>
                </Vide>
            </div>
        );
    return <VueArbre />;
}

function VueArbre() {
    const { arbre, centre, partirDe } = useSite();
    const telephone = useTelephone();
    const [choisi, setChoisi] = useState<Vue | null>(() => garde<Vue | null>('vue', null));
    const setMode = (v: Vue) => {
        setChoisi(v);
        try {
            localStorage.setItem('vue', JSON.stringify(v));
        } catch {
            /* navigation privée */
        }
    };
    const { visiteur } = usePage<Partage>().props;
    // Sur téléphone, on commence par la vue « Famille », qui se lit sans zoomer.
    const mode: Vue = choisi ?? (telephone ? 'famille' : 'proches');
    const vue: Vue = !telephone && mode === 'famille' ? 'proches' : mode;
    const [profondeur, setProfondeur] = useState(4);
    const [liens, setLiens] = useState(() => garde('liens', true));
    const [change, setChange] = useState(false);
    const p = arbre.p(centre);
    const personne = (
        <button
            type="button"
            onClick={() => setChange(true)}
            className="flex h-9 items-center gap-2 rounded-[8px] border border-bord bg-fond pr-2 pl-1.5 text-sm hover:bg-survol max-md:h-11 max-md:min-w-0 max-md:flex-1 max-md:pl-2 max-md:text-[15px] md:max-w-72"
            aria-label={`L’arbre part de ${nomComplet(p)}. Changer de personne`}
        >
            <Portrait p={p} taille={telephone ? 28 : 24} />
            <span className="min-w-0 flex-1 truncate text-left font-medium">{nomComplet(p)}</span>
            <ChevronDown size={15} className="shrink-0 text-doux" />
        </button>
    );
    const vues = (
        <Segments<Vue>
            nom="Vue"
            valeur={vue}
            onChange={setMode}
            choix={[
                ...(telephone ? [{ v: 'famille' as const, nom: 'Famille' }] : []),
                { v: 'proches', nom: telephone ? 'Arbre' : 'Proches' },
                { v: 'tout', nom: 'Tout' },
                { v: 'ancetres', nom: 'Ancêtres' },
                { v: 'descendants', nom: 'Descendants' },
                { v: 'eventail', nom: 'Éventail' },
            ]}
        />
    );
    const affichage = (
        <Volet
            titre="Affichage"
            droite
            bouton={({ basculer }) => (
                <Bouton onClick={basculer} aria-label="Affichage" title="Affichage" className="w-9 !px-0 max-md:!w-11">
                    <Settings2 size={telephone ? 18 : 16} />
                </Bouton>
            )}
        >
            {() => (
                <div className="space-y-3 p-3 md:w-60">
                    {vue !== 'eventail' && (
                        <Coche
                            oui={liens}
                            onChange={(v) => {
                                setLiens(v);
                                try {
                                    localStorage.setItem('liens', JSON.stringify(v));
                                } catch {
                                    /* rien */
                                }
                            }}
                        >
                            Écrire le lien de parenté
                        </Coche>
                    )}
                    {(vue === 'ancetres' || vue === 'descendants') && (
                        <div>
                            <p className="mb-1.5 text-sm">Générations ouvertes</p>
                            <Segments
                                nom="Générations"
                                valeur={String(profondeur)}
                                onChange={(v) => setProfondeur(Number(v))}
                                choix={['2', '3', '4', '6', '12'].map((v) => ({
                                    v,
                                    nom: v === '12' ? 'Toutes' : v,
                                }))}
                            />
                        </div>
                    )}
                    {vue !== 'eventail' && (
                        <Bouton petit onClick={() => window.dispatchEvent(new Event('arbre:image'))}>
                            <Download size={14} /> Enregistrer cette vue (SVG)
                        </Bouton>
                    )}
                </div>
            )}
        </Volet>
    );
    const moi = visiteur?.moi;
    const dessin =
        vue === 'famille' ? (
            <Famille />
        ) : vue === 'tout' ? (
            <Tout liensVisibles={liens} />
        ) : vue === 'eventail' ? (
            <Eventail />
        ) : (
            <Toile mode={vue} liensVisibles={liens} profondeur={profondeur} />
        );
    return (
        <div className="absolute inset-0 flex flex-col">
            {telephone ? (
                <>
                    <div className="pas-imprime shrink-0 space-y-2 border-b border-bord px-3 py-2">
                        <div className="flex gap-2">
                            {personne}
                            {moi && moi !== centre && arbre.personnes.has(moi) && (
                                <Bouton
                                    onClick={() => partirDe(moi)}
                                    aria-label="Revenir à moi"
                                    className="!w-11 !px-0"
                                >
                                    <UserRound size={18} />
                                </Bouton>
                            )}
                            <BoutonFiltres />
                            {vue !== 'famille' && affichage}
                        </div>
                        {vues}
                        <Puces />
                    </div>
                    <div className="relative min-h-0 flex-1">{dessin}</div>
                </>
            ) : (
                <>
                    {dessin}
                    <div className="pas-imprime pointer-events-none absolute inset-x-3 top-3 flex flex-wrap items-start gap-2 pl-(--retrait) *:pointer-events-auto">
                        {personne}
                        <div className="rounded-[9px] border border-bord bg-fond [&>div]:bg-transparent">{vues}</div>
                        <span className="flex-1" />
                        {affichage}
                        <BoutonFiltres />
                        <div className="basis-full">
                            <Puces />
                        </div>
                    </div>
                </>
            )}
            {change && (
                <Fenetre titre="Partir d’une autre personne" onClose={() => setChange(false)}>
                    <ChoisirPersonne
                        premier
                        onChoix={(x) => {
                            setChange(false);
                            partirDe(x.id);
                        }}
                    />
                </Fenetre>
            )}
        </div>
    );
}

PageArbre.layout = (page: ReactNode) => <Cadre>{page}</Cadre>;
