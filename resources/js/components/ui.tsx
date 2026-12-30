import clsx from 'clsx';
import { Check, X } from 'lucide-react';
import { type ButtonHTMLAttributes, type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useEcranVisible, useTelephone, useTirer } from '@/lib/telephone';

type Allure = 'plein' | 'bord' | 'nu' | 'alerte';

export function Bouton({
    allure = 'bord',
    petit,
    className,
    ...reste
}: ButtonHTMLAttributes<HTMLButtonElement> & { allure?: Allure; petit?: boolean }) {
    return (
        <button
            type="button"
            {...reste}
            className={clsx(
                'inline-flex shrink-0 items-center justify-center gap-1.5 rounded-[7px] font-medium whitespace-nowrap transition-colors disabled:opacity-50',
                petit
                    ? 'h-7 px-2 text-[13px] max-md:h-10 max-md:min-w-10 max-md:text-sm'
                    : 'h-9 px-3 text-sm max-md:h-11 max-md:px-4 max-md:text-[15px]',
                allure === 'plein' && 'bg-encre text-fond hover:opacity-90',
                allure === 'bord' && 'border border-bord bg-fond hover:bg-survol',
                allure === 'nu' && 'text-doux hover:bg-survol hover:text-texte',
                allure === 'alerte' && 'border border-bord text-alerte hover:bg-survol',
                className,
            )}
        />
    );
}

export function Champ({
    nom,
    erreur,
    aide,
    children,
}: {
    nom: string;
    erreur?: string;
    aide?: ReactNode;
    children: (id: string) => ReactNode;
}) {
    const id = useId();
    return (
        <div>
            <label htmlFor={id} className="mb-1 block text-[13px] font-medium">
                {nom}
            </label>
            {children(id)}
            {erreur ? (
                <p className="mt-1 text-[13px] text-alerte">{erreur}</p>
            ) : aide ? (
                <p className="mt-1 text-[13px] text-doux">{aide}</p>
            ) : null}
        </div>
    );
}

export function Coche({
    oui,
    onChange,
    children,
}: {
    oui: boolean;
    onChange: (oui: boolean) => void;
    children: ReactNode;
}) {
    return (
        <label className="flex cursor-pointer items-start gap-2.5 text-sm max-md:py-1.5 max-md:text-[15px]">
            <input
                type="checkbox"
                className="peer sr-only"
                checked={oui}
                onChange={(e) => onChange(e.target.checked)}
            />
            <span
                className={clsx(
                    'mt-0.5 grid size-4 shrink-0 place-items-center rounded-[4px] border peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-encre',
                    oui ? 'border-encre bg-encre text-fond' : 'border-doux/50',
                )}
            >
                {oui && <Check size={12} strokeWidth={3} />}
            </span>
            <span>{children}</span>
        </label>
    );
}

/** Quelques choix côte à côte. */
export function Segments<T extends string>({
    valeur,
    choix,
    onChange,
    nom,
}: {
    valeur: T;
    choix: { v: T; nom: ReactNode }[];
    onChange: (v: T) => void;
    nom: string;
}) {
    return (
        <div
            role="radiogroup"
            aria-label={nom}
            className="inline-flex max-w-full rounded-[8px] bg-survol p-0.5 max-md:flex max-md:[scrollbar-width:none] max-md:overflow-x-auto"
        >
            {choix.map((c) => (
                <button
                    key={c.v}
                    type="button"
                    role="radio"
                    aria-checked={c.v === valeur}
                    onClick={() => onChange(c.v)}
                    className={clsx(
                        'h-7 rounded-[6px] px-2.5 text-[13px] font-medium whitespace-nowrap transition-colors max-md:h-10 max-md:flex-1 max-md:px-2 max-md:text-[14px]',
                        c.v === valeur
                            ? 'bg-fond text-texte shadow-[0_0_0_1px_var(--bord)]'
                            : 'text-doux hover:text-texte',
                    )}
                >
                    {c.nom}
                </button>
            ))}
        </div>
    );
}

/** Une fenêtre au milieu de l'écran ; sur téléphone, elle prend tout l'écran. */
export function Fenetre({
    titre,
    onClose,
    children,
    large,
}: {
    titre: string;
    onClose: () => void;
    children: ReactNode;
    large?: boolean;
}) {
    const ref = useRef<HTMLDivElement>(null);
    const id = useId();
    const telephone = useTelephone();
    const place = useEcranVisible();
    useEffect(() => {
        const avant = document.activeElement as HTMLElement | null;
        const boite = ref.current;
        (boite?.querySelector<HTMLElement>('[data-premier]') ?? boite)?.focus();
        const touche = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                e.stopPropagation();
                onClose();
            }
            if (e.key !== 'Tab' || !boite) return;
            const f = [
                ...boite.querySelectorAll<HTMLElement>('a[href],button:not(:disabled),input,select,textarea'),
            ].filter((x) => x.offsetParent);
            if (!f.length) return;
            if (e.shiftKey && document.activeElement === f[0]) {
                e.preventDefault();
                f[f.length - 1].focus();
            } else if (!e.shiftKey && document.activeElement === f[f.length - 1]) {
                e.preventDefault();
                f[0].focus();
            }
        };
        document.addEventListener('keydown', touche, true);
        return () => {
            document.removeEventListener('keydown', touche, true);
            avant?.focus?.();
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    return createPortal(
        <div
            className="fixed inset-0 z-50 flex justify-center md:items-start md:pt-[8vh]"
            style={telephone && place ? { top: place.haut, height: place.hauteur, bottom: 'auto' } : undefined}
        >
            <div className="absolute inset-0 animate-[apparaitre_.15s] bg-black/30" onClick={onClose} />
            <div
                ref={ref}
                role="dialog"
                aria-modal
                aria-labelledby={id}
                tabIndex={-1}
                className={clsx(
                    'relative flex w-full animate-[monter_.2s_ease-out] flex-col overflow-hidden bg-fond outline-none max-md:h-full md:max-h-[84vh] md:rounded-xl md:border md:border-bord md:shadow-2xl md:shadow-black/10',
                    large ? 'md:max-w-2xl' : 'md:max-w-md',
                )}
            >
                <header className="flex shrink-0 items-center justify-between gap-3 border-b border-bord py-2.5 pr-2.5 pl-5 max-md:py-1.5">
                    <h2 id={id} className="text-[15px] font-semibold">
                        {titre}
                    </h2>
                    <Bouton allure="nu" petit onClick={onClose} aria-label="Fermer">
                        <X size={16} />
                    </Bouton>
                </header>
                <div className="min-h-0 overflow-y-auto overscroll-contain max-md:flex-1">{children}</div>
            </div>
        </div>,
        document.body,
    );
}

/** Sur téléphone, un panneau qui monte du bas. On le ferme en le tirant ou en touchant à côté. */
export function Feuille({
    titre,
    onClose,
    children,
    pied,
}: {
    titre: string;
    onClose: () => void;
    children: ReactNode;
    pied?: ReactNode;
}) {
    const panneau = useRef<HTMLDivElement>(null);
    const poignee = useRef<HTMLDivElement>(null);
    const fermer = useRef(onClose);
    fermer.current = onClose;
    const [clore] = useState(() => () => fermer.current());
    const place = useEcranVisible();
    useTirer(panneau, poignee, clore);
    useEffect(() => {
        const touche = (e: KeyboardEvent) => e.key === 'Escape' && clore();
        document.addEventListener('keydown', touche);
        return () => document.removeEventListener('keydown', touche);
    }, [clore]);
    return createPortal(
        <div
            className="fixed inset-0 z-50 flex items-end"
            style={place ? { top: place.haut, height: place.hauteur, bottom: 'auto' } : undefined}
        >
            <div className="absolute inset-0 animate-[apparaitre_.15s] bg-black/40" onClick={clore} />
            <div
                ref={panneau}
                role="dialog"
                aria-modal
                aria-label={titre}
                className="relative flex max-h-[88%] w-full animate-[monter_.2s_ease-out] flex-col overflow-hidden rounded-t-2xl bg-fond"
            >
                <div ref={poignee} className="shrink-0 cursor-grab touch-none pt-2">
                    <span className="mx-auto block h-1 w-9 rounded-full bg-trait" />
                    <div className="flex items-center justify-between py-1 pr-2 pl-4">
                        <h2 className="text-base font-semibold">{titre}</h2>
                        <Bouton allure="nu" petit onClick={clore} aria-label="Fermer">
                            <X size={18} />
                        </Bouton>
                    </div>
                </div>
                <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-3">{children}</div>
                {pied && (
                    <div className="shrink-0 border-t border-bord px-4 pt-3 pb-[max(12px,env(safe-area-inset-bottom))]">
                        {pied}
                    </div>
                )}
                {!pied && <div className="shrink-0 pb-[env(safe-area-inset-bottom)]" />}
            </div>
        </div>,
        document.body,
    );
}

/** Un petit menu accroché à son bouton ; sur téléphone, une feuille qui monte du bas. */
export function Volet({
    titre,
    bouton,
    children,
    pied,
    droite,
    large,
}: {
    titre: string;
    bouton: (o: { ouvert: boolean; basculer: () => void }) => ReactNode;
    children: (fermer: () => void) => ReactNode;
    /** Les boutons qui restent visibles en bas du panneau. */
    pied?: (fermer: () => void) => ReactNode;
    droite?: boolean;
    large?: boolean;
}) {
    const [ouvert, setOuvert] = useState(false);
    const telephone = useTelephone();
    const ref = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (!ouvert || telephone) return;
        const dehors = (e: PointerEvent) => {
            if (!ref.current?.contains(e.target as Node)) setOuvert(false);
        };
        const touche = (e: KeyboardEvent) => e.key === 'Escape' && setOuvert(false);
        document.addEventListener('pointerdown', dehors, true);
        document.addEventListener('keydown', touche);
        return () => {
            document.removeEventListener('pointerdown', dehors, true);
            document.removeEventListener('keydown', touche);
        };
    }, [ouvert, telephone]);
    const fermer = () => setOuvert(false);
    return (
        <div ref={ref} className="relative">
            {bouton({ ouvert, basculer: () => setOuvert(!ouvert) })}
            {ouvert && telephone && (
                <Feuille titre={titre} onClose={fermer} pied={pied?.(fermer)}>
                    <div className="px-1.5">{children(fermer)}</div>
                </Feuille>
            )}
            {ouvert && !telephone && (
                <div
                    className={clsx(
                        'absolute top-full z-30 mt-1.5 max-h-[70vh] animate-[apparaitre_.1s] overflow-y-auto rounded-[10px] border border-bord bg-fond p-1 shadow-xl shadow-black/8',
                        droite ? 'right-0' : 'left-0',
                        large ? 'w-[340px]' : 'min-w-52',
                    )}
                >
                    {children(fermer)}
                    {pied && <div className="mt-1 border-t border-bord px-3 py-3">{pied(fermer)}</div>}
                </div>
            )}
        </div>
    );
}

export function Ligne({
    icone,
    children,
    alerte,
    ...reste
}: ButtonHTMLAttributes<HTMLButtonElement> & { icone?: ReactNode; alerte?: boolean }) {
    return (
        <button
            type="button"
            {...reste}
            className={clsx(
                'flex w-full items-center gap-2.5 rounded-[6px] px-2 py-1.5 text-left text-sm hover:bg-survol max-md:gap-3.5 max-md:px-3 max-md:py-3.5 max-md:text-base',
                alerte && 'text-alerte',
            )}
        >
            {icone && <span className={clsx('grid w-4 place-items-center', !alerte && 'text-doux')}>{icone}</span>}
            <span className="min-w-0 flex-1">{children}</span>
        </button>
    );
}

export function Vide({ titre, children }: { titre: string; children?: ReactNode }) {
    return (
        <div className="mx-auto max-w-sm px-6 py-16 text-center">
            <p className="font-medium">{titre}</p>
            {children && <div className="mt-1.5 text-sm text-doux">{children}</div>}
        </div>
    );
}

export const Touche = ({ children }: { children: ReactNode }) => (
    <kbd className="rounded-[4px] border border-bord px-1 font-sans text-[11px] text-doux">{children}</kbd>
);
