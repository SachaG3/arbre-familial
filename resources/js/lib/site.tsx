import { router, usePage } from '@inertiajs/react';
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Arbre } from './arbre';
import { AUCUN, type Filtres, passe } from './filtres';
import { direParente, type Parente, parentes } from './parente';
import type { Donnees } from './types';

export interface Partage {
    titre: string;
    version: number;
    depart: number | null;
    /** L'administrateur n'a pas encore choisi son adresse e-mail. */
    premiere?: boolean;
    visiteur?: { nom: string | null; moi: number | null; admin: boolean };
    [cle: string]: unknown;
}

interface Site {
    arbre: Arbre;
    /** La personne d'où l'arbre part. */
    centre: number;
    /** La personne à qui on dit « ton grand-père » : le visiteur s'il est dans l'arbre et au centre. */
    liens: Map<number, Parente>;
    dire: (id: number) => string;
    fiche: number | null;
    ouvrir: (id: number | null) => void;
    partirDe: (id: number, fiche?: number | null) => void;
    filtres: Filtres;
    filtrer: (f: Partial<Filtres> | null) => void;
    garde: Set<number> | null;
    formulaire: Formulaire | null;
    editer: (f: Formulaire | null) => void;
    admin: boolean;
}

export type Genre = 'parent' | 'enfant' | 'conjoint' | 'fratrie';

export type Formulaire =
    | { quoi: 'ajout'; genre?: Genre; pres?: number; autreParent?: number }
    | { quoi: 'personne'; id: number }
    | { quoi: 'document'; personnes: number[]; document?: import('./types').Document }
    | { quoi: 'union'; id: number }
    | { quoi: 'chercher' }
    | { quoi: 'fusion'; id: number }
    | { quoi: 'admin'; suite?: () => void };

const Contexte = createContext<Site | null>(null);

export function useSite(): Site {
    const s = useContext(Contexte);
    if (!s) throw new Error('useSite hors du cadre');
    return s;
}

let memoire: { cle: string; arbre: Arbre } | null = null;

export function FournirSite({ children, attente }: { children: ReactNode; attente: ReactNode }) {
    const page = usePage<Partage>();
    const { version, visiteur, depart } = page.props;
    const admin = visiteur?.admin ?? false;
    const cle = `${version}:${admin}`;
    const [arbre, setArbre] = useState<Arbre | null>(memoire?.arbre ?? null);
    const [panne, setPanne] = useState(false);
    const demande = useRef('');

    useEffect(() => {
        if (memoire?.cle === cle || demande.current === cle) return;
        demande.current = cle;
        fetch('/donnees', { headers: { accept: 'application/json' } })
            .then(async (r) => {
                if (r.status === 401) {
                    window.location.href = '/entree';
                    return;
                }
                if (!r.ok) throw new Error(String(r.status));
                const a = new Arbre((await r.json()) as Donnees);
                memoire = { cle, arbre: a };
                setPanne(false);
                setArbre(a);
            })
            .catch(() => {
                demande.current = '';
                setPanne(true);
            });
    }, [cle]);

    // En revenant sur l'onglet, on récupère ce que les autres ont ajouté entre-temps.
    useEffect(() => {
        let avant = Date.now();
        const retour = () => {
            if (document.visibilityState !== 'visible' || Date.now() - avant < 60_000) return;
            avant = Date.now();
            router.reload({ only: ['version'] });
        };
        document.addEventListener('visibilitychange', retour);
        return () => document.removeEventListener('visibilitychange', retour);
    }, []);

    const params = useMemo(() => new URLSearchParams(page.url.split('?')[1] ?? ''), [page.url]);
    const nombre = (c: string) => {
        const n = Number(params.get(c));
        return n && arbre?.personnes.has(n) ? n : null;
    };
    const chemin = page.url.split('?')[0];
    const surArbre = chemin === '/';
    const [dernierCentre, setDernierCentre] = useState<number | null>(null);
    const parDefaut =
        [dernierCentre, visiteur?.moi, depart].find((x) => x && arbre?.personnes.has(x)) ?? arbre?.liste[0]?.id ?? 0;
    const centre = (surArbre ? nombre('de') : null) ?? parDefaut;
    const fiche = nombre('fiche');
    useEffect(() => {
        if (surArbre && nombre('de')) setDernierCentre(nombre('de'));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [page.url, arbre]);

    const naviguer = useCallback(
        (changer: (p: URLSearchParams) => void, vers = chemin) => {
            const p = new URLSearchParams(vers === chemin ? params : undefined);
            changer(p);
            const q = p.toString();
            const url = q ? `${vers}?${q}` : vers;
            if (vers === chemin) router.push({ url, preserveScroll: true, preserveState: true });
            else router.visit(url);
        },
        [chemin, params],
    );

    const ouvrir = useCallback(
        (id: number | null) =>
            naviguer((p) => {
                if (id) p.set('fiche', String(id));
                else p.delete('fiche');
            }),
        [naviguer],
    );
    const partirDe = useCallback(
        (id: number, f: number | null = null) => {
            setDernierCentre(id);
            naviguer((p) => {
                p.set('de', String(id));
                if (f) p.set('fiche', String(f));
                else if (f === null && !surArbre) p.delete('fiche');
            }, '/');
        },
        [naviguer, surArbre],
    );

    const liens = useMemo(
        () => (arbre && centre ? parentes(arbre, centre) : new Map<number, Parente>()),
        [arbre, centre],
    );
    const moi = visiteur?.moi ?? null;
    const dire = useCallback(
        (id: number) => {
            if (!arbre) return '';
            return direParente(liens.get(id), {
                moi: moi === centre,
                prenom: arbre.personnes.get(centre)?.usuel ?? '',
            });
        },
        [arbre, liens, moi, centre],
    );

    const [filtres, setFiltres] = useState<Filtres>(AUCUN);
    const filtrer = useCallback(
        (f: Partial<Filtres> | null) => setFiltres((x) => (f === null ? AUCUN : { ...x, ...f })),
        [],
    );
    const garde = useMemo(() => {
        if (!arbre || JSON.stringify(filtres) === JSON.stringify(AUCUN)) return null;
        return new Set(arbre.liste.filter(passe(arbre, filtres, liens)).map((p) => p.id));
    }, [arbre, filtres, liens]);

    const [formulaire, editer] = useState<Formulaire | null>(null);

    if (!arbre) {
        return panne ? (
            <div className="grid h-dvh place-items-center p-6 text-center">
                <div>
                    <p className="font-medium">L’arbre ne se charge pas.</p>
                    <button className="mt-2 text-sm text-encre underline" onClick={() => window.location.reload()}>
                        Réessayer
                    </button>
                </div>
            </div>
        ) : (
            attente
        );
    }
    return (
        <Contexte.Provider
            value={{
                arbre,
                centre,
                liens,
                dire,
                fiche,
                ouvrir,
                partirDe,
                filtres,
                filtrer,
                garde,
                formulaire,
                editer,
                admin,
            }}
        >
            {children}
        </Contexte.Provider>
    );
}
