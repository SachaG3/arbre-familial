import { Link, router, usePage } from '@inertiajs/react';
import clsx from 'clsx';
import {
    Clock,
    FileText,
    LogOut,
    Moon,
    Network,
    PanelLeft,
    Plus,
    Search,
    Settings,
    ShieldCheck,
    Sun,
    Users,
} from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { nomComplet } from '@/lib/arbre';
import { FournirSite, type Partage, useSite } from '@/lib/site';
import { Fiche } from './Fiche';
import { Formulaires } from './Formulaires';
import { Ligne, Touche, Volet } from './ui';
import { useTelephone, useTirer } from '@/lib/telephone';

const MENU = [
    { href: '/', nom: 'Arbre', Icone: Network },
    { href: '/personnes', nom: 'Personnes', Icone: Users },
    { href: '/documents', nom: 'Documents', Icone: FileText },
    { href: '/historique', nom: 'Historique', Icone: Clock },
];

function Attente() {
    return (
        <div className="grid h-dvh place-items-center" role="status">
            <span className="text-sm text-doux">L’arbre arrive…</span>
        </div>
    );
}

export function Cadre({ children }: { children: ReactNode }) {
    return (
        <FournirSite attente={<Attente />}>
            <Interieur>{children}</Interieur>
        </FournirSite>
    );
}

function basculerTheme() {
    const sombre = document.documentElement.classList.toggle('sombre');
    try {
        localStorage.setItem('theme', sombre ? 'sombre' : 'clair');
    } catch {
        /* navigation privée : le choix ne sera pas gardé */
    }
}

function Interieur({ children }: { children: ReactNode }) {
    const page = usePage<Partage>();
    const { titre, visiteur } = page.props;
    const { arbre, fiche, ouvrir, editer, formulaire, filtres, filtrer, admin, partirDe, liens } = useSite();
    const chemin = page.url.split('?')[0];
    const [cote, setCote] = useState(true);
    const [recentes, setRecentes] = useState<number[]>([]);
    const [message, setMessage] = useState<string | null>(null);

    useEffect(() => {
        if (fiche) setRecentes((r) => [fiche, ...r.filter((x) => x !== fiche)].slice(0, 6));
    }, [fiche]);

    const flash = page.flash?.message;
    const erreurs = page.props.errors as Record<string, string> | undefined;
    const alerte = erreurs?.annuler ?? (formulaire ? undefined : erreurs?.lien);
    useEffect(() => {
        const t = typeof flash === 'string' ? flash : alerte;
        if (!t) return;
        setMessage(t);
        const m = setTimeout(() => setMessage(null), 4200);
        return () => clearTimeout(m);
    }, [flash, alerte, page]);

    useEffect(() => {
        const t = (e: KeyboardEvent) => {
            const champ = (e.target as HTMLElement).closest('input,textarea,select,[contenteditable]');
            if ((e.key === 'k' && (e.metaKey || e.ctrlKey)) || (e.key === '/' && !champ)) {
                e.preventDefault();
                editer({ quoi: 'chercher' });
            } else if (e.key === 'Escape' && fiche && !formulaire && !champ) ouvrir(null);
        };
        window.addEventListener('keydown', t);
        return () => window.removeEventListener('keydown', t);
    }, [editer, fiche, formulaire, ouvrir]);

    /** Choisir une branche : on la met en avant, et l'arbre part de la personne la plus proche de cette branche. */
    const choisirBranche = (id: number) => {
        if (filtres.branches.includes(id)) {
            filtrer({ branches: [] });
            return;
        }
        filtrer({ branches: [id] });
        if (chemin !== '/') return;
        const proche = arbre.liste
            .filter((p) => p.branche === id)
            .sort(
                (a, b) =>
                    (liens.get(a.id)?.degre ?? 99) - (liens.get(b.id)?.degre ?? 99) ||
                    (liens.get(b.id)?.sang ? 1 : 0) - (liens.get(a.id)?.sang ? 1 : 0),
            )[0];
        if (proche && (liens.get(proche.id)?.degre ?? 99) > 2) partirDe(proche.id);
    };

    return (
        <div className="flex h-dvh overflow-hidden">
            <nav
                aria-label="Menu"
                className={clsx(
                    'pas-imprime hidden w-60 shrink-0 flex-col border-r border-bord bg-cote md:flex',
                    !cote && 'md:hidden',
                )}
            >
                <div className="flex items-center justify-between py-3 pr-2 pl-4">
                    <Link href="/" className="truncate text-[15px] font-semibold">
                        {titre}
                    </Link>
                    <button
                        type="button"
                        onClick={() => setCote(false)}
                        aria-label="Replier le menu"
                        className="grid size-7 place-items-center rounded-[6px] text-doux hover:bg-survol"
                    >
                        <PanelLeft size={16} />
                    </button>
                </div>
                <div className="px-2">
                    <Ligne icone={<Search size={16} />} onClick={() => editer({ quoi: 'chercher' })}>
                        <span className="flex items-center justify-between">
                            Chercher <Touche>⌘K</Touche>
                        </span>
                    </Ligne>
                    <Ligne icone={<Plus size={16} />} onClick={() => editer({ quoi: 'ajout' })}>
                        Ajouter une personne
                    </Ligne>
                </div>
                <ul className="mt-4 px-2">
                    {MENU.map(({ href, nom, Icone }) => (
                        <li key={href}>
                            <Link
                                href={href}
                                aria-current={chemin === href ? 'page' : undefined}
                                className={clsx(
                                    'flex items-center gap-2.5 rounded-[6px] px-2 py-1.5 text-sm',
                                    chemin === href ? 'bg-survol font-medium' : 'hover:bg-survol',
                                )}
                            >
                                <Icone size={16} className="text-doux" /> {nom}
                            </Link>
                        </li>
                    ))}
                </ul>
                <div className="mt-5 min-h-0 flex-1 overflow-y-auto px-2">
                    <h2 className="px-2 pb-1 text-[13px] text-doux">Branches</h2>
                    <ul>
                        {arbre.listeBranches.map((b) => {
                            const n = arbre.liste.filter((p) => p.branche === b.id).length;
                            const oui = filtres.branches.includes(b.id);
                            return (
                                <li key={b.id}>
                                    <button
                                        type="button"
                                        aria-pressed={oui}
                                        title={b.description}
                                        onClick={() => choisirBranche(b.id)}
                                        className={clsx(
                                            'flex w-full items-center gap-2.5 rounded-[6px] px-2 py-1 text-left text-sm',
                                            oui ? 'bg-survol font-medium' : 'hover:bg-survol',
                                        )}
                                    >
                                        <span className="grid w-4 place-items-center">
                                            <span
                                                className="size-2 rounded-full"
                                                style={{ background: arbre.couleur(b.id) }}
                                            />
                                        </span>
                                        <span className="min-w-0 flex-1 truncate">{b.nom}</span>
                                        <span className="text-[12px] text-doux tabular-nums">{n}</span>
                                    </button>
                                </li>
                            );
                        })}
                    </ul>
                </div>
                <div className="border-t border-bord p-2">
                    <MenuCompte nom={visiteur?.nom ?? ''} admin={admin} haut />
                </div>
            </nav>

            <div className="flex min-w-0 flex-1 flex-col">
                <header className="pas-imprime flex items-center justify-between gap-2 border-b border-bord px-3 py-2 md:hidden">
                    <Link href="/" className="truncate pl-1 text-[15px] font-semibold">
                        {titre}
                    </Link>
                    <span className="flex">
                        <button
                            type="button"
                            onClick={() => editer({ quoi: 'chercher' })}
                            aria-label="Chercher"
                            className="grid size-10 place-items-center rounded-[8px] active:bg-survol"
                        >
                            <Search size={19} />
                        </button>
                        <button
                            type="button"
                            onClick={() => editer({ quoi: 'ajout' })}
                            aria-label="Ajouter une personne"
                            className="grid size-10 place-items-center rounded-[8px] active:bg-survol"
                        >
                            <Plus size={20} />
                        </button>
                    </span>
                </header>
                {!cote && (
                    <button
                        type="button"
                        onClick={() => setCote(true)}
                        aria-label="Ouvrir le menu"
                        className="absolute top-3 left-3 z-20 hidden size-9 place-items-center rounded-[8px] border border-bord bg-fond text-doux hover:text-texte md:grid"
                    >
                        <PanelLeft size={16} />
                    </button>
                )}
                <main className={clsx('relative min-h-0 flex-1', !cote && 'md:[--retrait:44px]')}>{children}</main>
                <nav
                    aria-label="Menu"
                    className="pas-imprime grid grid-cols-5 border-t border-bord bg-fond pb-[env(safe-area-inset-bottom)] md:hidden"
                >
                    {MENU.map(({ href, nom, Icone }) => (
                        <Link
                            key={href}
                            href={href}
                            aria-current={chemin === href ? 'page' : undefined}
                            className={clsx(
                                'flex flex-col items-center gap-0.5 py-1.5 text-[11px]',
                                chemin === href ? 'font-medium text-encre' : 'text-doux',
                            )}
                        >
                            <Icone size={19} strokeWidth={1.8} /> {nom}
                        </Link>
                    ))}
                    <Link
                        href="/reglages"
                        aria-current={chemin === '/reglages' ? 'page' : undefined}
                        className={clsx(
                            'flex flex-col items-center gap-0.5 py-1.5 text-[11px]',
                            chemin === '/reglages' ? 'font-medium text-encre' : 'text-doux',
                        )}
                    >
                        <Settings size={19} strokeWidth={1.8} /> Réglages
                    </Link>
                </nav>
            </div>

            {fiche && (
                <>
                    <div className="fixed inset-0 z-20 bg-black/25 md:hidden" onClick={() => ouvrir(null)} />
                    <PanneauFiche id={fiche} onClose={() => ouvrir(null)} />
                </>
            )}

            <Formulaires recentes={recentes.filter((x) => arbre.personnes.has(x)).map((x) => arbre.p(x))} />
            <div
                aria-live="polite"
                className="pointer-events-none fixed inset-x-0 bottom-20 z-[60] flex justify-center px-4 md:bottom-6"
            >
                {message && (
                    <p className="animate-[monter_.2s_ease-out] rounded-[9px] bg-texte px-4 py-2 text-sm text-fond">
                        {message}
                    </p>
                )}
            </div>
        </div>
    );
}

/** La fiche : à droite sur un ordinateur, en feuille qu'on tire vers le bas sur un téléphone. */
function PanneauFiche({ id, onClose }: { id: number; onClose: () => void }) {
    // Largeur réglable à la souris.
    const [largeur, setLargeur] = useState(404);
    const tire = useRef(false);
    const telephone = useTelephone();
    const panneau = useRef<HTMLElement>(null);
    const poignee = useRef<HTMLDivElement>(null);
    const fermer = useRef(onClose);
    fermer.current = onClose;
    const [clore] = useState(() => () => fermer.current());
    useTirer(panneau, poignee, clore);
    return (
        <aside
            ref={panneau}
            className="fixed inset-x-0 bottom-0 z-30 flex h-[92dvh] animate-[monter_.22s_ease-out] flex-col overflow-hidden rounded-t-2xl bg-fond md:relative md:inset-auto md:z-10 md:h-auto md:w-(--l) md:shrink-0 md:animate-[glisser_.2s_ease-out] md:rounded-none md:border-l md:border-bord"
            style={{ ['--l' as string]: `${largeur}px` }}
        >
            <div ref={poignee} className={telephone ? 'shrink-0 touch-none pt-2 pb-1.5' : 'hidden'}>
                <span className="mx-auto block h-1 w-9 rounded-full bg-trait" />
            </div>
            <div
                className="absolute inset-y-0 left-0 z-10 hidden w-1.5 cursor-col-resize md:block"
                onPointerDown={(e) => {
                    tire.current = true;
                    e.currentTarget.setPointerCapture(e.pointerId);
                }}
                onPointerMove={(e) =>
                    tire.current && setLargeur(Math.min(680, Math.max(340, window.innerWidth - e.clientX)))
                }
                onPointerUp={() => (tire.current = false)}
            />
            <div className="min-h-0 flex-1">
                <Fiche id={id} />
            </div>
        </aside>
    );
}

export function MenuCompte({ nom, admin }: { nom: string; admin: boolean; haut?: boolean }) {
    const { editer, arbre } = useSite();
    const { visiteur } = usePage<Partage>().props;
    const moi = visiteur?.moi && arbre.personnes.has(visiteur.moi) ? arbre.p(visiteur.moi) : null;
    return (
        <div className="[&>div>div]:top-auto [&>div>div]:bottom-full [&>div>div]:mb-1.5">
            <Volet
                titre="Ton compte"
                bouton={({ basculer }) => (
                    <button
                        type="button"
                        onClick={basculer}
                        className="flex w-full items-center gap-2.5 rounded-[6px] px-2 py-1.5 text-left text-sm hover:bg-survol"
                    >
                        <span className="grid size-6 place-items-center rounded-full bg-encre-pale text-[11px] font-semibold text-encre uppercase">
                            {nom[0]}
                        </span>
                        <span className="min-w-0 flex-1 truncate">{moi ? nomComplet(moi) : nom}</span>
                        {admin && <ShieldCheck size={15} className="text-encre" aria-label="Mode administrateur" />}
                    </button>
                )}
            >
                {(fermer) => (
                    <>
                        <Ligne icone={<Settings size={15} />} onClick={() => (fermer(), router.visit('/reglages'))}>
                            Réglages
                        </Ligne>
                        <Ligne icone={<Sun size={15} className="dark:hidden" />} onClick={basculerTheme}>
                            <span className="flex items-center gap-2">
                                <Moon size={15} className="-ml-[26px] hidden text-doux dark:block" /> Clair ou sombre
                            </span>
                        </Ligne>
                        {admin ? (
                            <Ligne
                                icone={<ShieldCheck size={15} />}
                                onClick={() => (fermer(), router.delete('/admin'))}
                            >
                                Quitter le mode administrateur
                            </Ligne>
                        ) : (
                            <Ligne
                                icone={<ShieldCheck size={15} />}
                                onClick={() => (fermer(), editer({ quoi: 'admin' }))}
                            >
                                Mode administrateur
                            </Ligne>
                        )}
                        <Ligne icone={<LogOut size={15} />} onClick={() => router.post('/sortie')}>
                            Sortir
                        </Ligne>
                    </>
                )}
            </Volet>
        </div>
    );
}
