import clsx from 'clsx';
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Locate, Maximize, Minus, Plus } from 'lucide-react';
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { annees, type Arbre, nomComplet } from '@/lib/arbre';
import { basculer, type Boite, type Dessin, disposer, H, L, type Mode, type Poignee } from '@/lib/disposition';
import { useSite } from '@/lib/site';
import { useTelephone } from '@/lib/telephone';
import { useDeplacement, Z_MIN } from '@/lib/deplacement';

const Case = memo(function Case({
    b,
    nom,
    lien,
    dates,
    couleur,
    photo,
    pale,
    choisie,
    onFiche,
    onPoignee,
    onAilleurs,
}: {
    b: Boite;
    nom: string;
    lien: string;
    dates: string;
    couleur: string;
    photo?: number;
    pale: boolean;
    choisie: boolean;
    onFiche: (id: number) => void;
    onPoignee: (p: Poignee, b: Boite) => void;
    onAilleurs: (id: number) => void;
}) {
    const petit =
        'absolute z-10 flex h-5 min-w-5 items-center justify-center gap-px rounded-full border border-bord bg-fond px-1 text-[11px] scale-(--k) font-medium text-doux tabular-nums hover:border-encre hover:text-encre before:absolute before:-inset-2';
    return (
        <div
            data-cle={b.cle}
            className={clsx('case-arbre absolute top-0 left-0', pale && 'opacity-25')}
            style={{ transform: `translate(${b.x - L / 2}px, ${b.y}px)`, width: L, height: H }}
        >
            <button
                type="button"
                data-id={b.id}
                onClick={() => onFiche(b.id)}
                title={lien ? `${nom}, ${lien}` : nom}
                className={clsx(
                    'relative flex size-full flex-col justify-center overflow-hidden rounded-[9px] border bg-fond pr-2.5 pl-3.5 text-left transition-colors',
                    b.centre ? 'border-encre' : choisie ? 'border-texte' : 'border-bord hover:border-doux/60',
                    b.centre && 'bg-encre-pale',
                )}
            >
                <span className="absolute inset-y-0 left-0 w-1" style={{ background: couleur }} />
                <span className="flex items-center gap-2">
                    {photo && (
                        <img
                            src={`/fichiers/${photo}/vignette`}
                            alt=""
                            className="size-9 shrink-0 rounded-full object-cover"
                        />
                    )}
                    <span className="min-w-0">
                        <span className="line-clamp-1 text-[13.5px] leading-[18px] font-semibold">{nom}</span>
                        {lien && (
                            <span
                                className={clsx(
                                    'block text-[12px] leading-4 text-doux',
                                    dates ? 'truncate' : 'line-clamp-2',
                                )}
                            >
                                {lien}
                            </span>
                        )}
                        {dates && (
                            <span className="block truncate text-[12px] leading-4 text-doux tabular-nums">{dates}</span>
                        )}
                    </span>
                </span>
            </button>
            {b.haut && (
                <button
                    type="button"
                    className={clsx(petit, '-top-2.5 left-1/2 -translate-x-1/2')}
                    onClick={() => onPoignee(b.haut!, b)}
                    aria-label={`${b.haut.ouvert ? 'Cacher' : 'Montrer'} les parents de ${nom}`}
                >
                    {b.haut.ouvert ? <ChevronDown size={12} /> : <ChevronUp size={12} />}
                </button>
            )}
            {b.ailleurs && (
                <button
                    type="button"
                    className={clsx(petit, '-top-2.5 left-1/2 -translate-x-1/2 border-dashed')}
                    onClick={() => onAilleurs(b.ailleurs!)}
                    title={`Voir la famille de ${nom}`}
                    aria-label={`Voir la famille de ${nom}`}
                >
                    <Locate size={11} />
                </button>
            )}
            {b.cote && (
                <button
                    type="button"
                    className={clsx(petit, 'top-1/2 -translate-y-1/2', b.cote.sens < 0 ? '-left-2.5' : '-right-2.5')}
                    onClick={() => onPoignee(b.cote!, b)}
                    title={
                        b.cote.ouvert
                            ? 'Cacher les frères et sœurs'
                            : `${b.cote.nombre} ${b.cote.nombre > 1 ? 'frères et sœurs' : 'frère ou sœur'}`
                    }
                    aria-label={`${b.cote.ouvert ? 'Cacher' : 'Montrer'} les frères et sœurs de ${nom}`}
                >
                    {b.cote.ouvert ? (
                        b.cote.sens < 0 ? (
                            <ChevronRight size={12} />
                        ) : (
                            <ChevronLeft size={12} />
                        )
                    ) : (
                        <>{b.cote.nombre}</>
                    )}
                </button>
            )}
            {b.bas && (
                <button
                    type="button"
                    className={clsx(petit, '-bottom-2.5 left-1/2 -translate-x-1/2')}
                    onClick={() => onPoignee(b.bas!, b)}
                    aria-label={`${b.bas.ouvert ? 'Cacher' : 'Montrer'} la famille de ${nom}`}
                >
                    {b.bas.ouvert ? (
                        <ChevronUp size={12} />
                    ) : (
                        <>
                            {b.bas.nombre}
                            <ChevronDown size={11} />
                        </>
                    )}
                </button>
            )}
        </div>
    );
});

export function Toile({ mode, liensVisibles, profondeur }: { mode: Mode; liensVisibles: boolean; profondeur: number }) {
    const { arbre, centre, dire, fiche, ouvrir, partirDe, garde } = useSite();
    const [choix, setChoix] = useState<ReadonlyMap<string, boolean>>(new Map());
    const cadre = useRef<HTMLDivElement>(null);
    const { vue, vueRef, doux, bouger, zoomer } = useDeplacement(cadre);
    const ancre = useRef<{ cle: string; x: number; y: number } | null>(null);

    // Une autre personne ou une autre vue : on repart de zéro.
    const depart = `${centre}:${mode}:${profondeur}`;
    const [ancienDepart, setAncienDepart] = useState(depart);
    if (depart !== ancienDepart) {
        setAncienDepart(depart);
        setChoix(new Map());
    }

    const dessin = useMemo(
        () => disposer(arbre, centre, { mode, choix, profondeur }),
        [arbre, centre, mode, choix, profondeur],
    );

    /** Montre tout, ou au moins la personne au centre quand tout serait trop petit pour être lu. */
    const cadrer = useCallback(
        (anime: boolean, tout = false) => {
            const e = cadre.current;
            if (!e) return;
            const { width: l, height: h } = e.getBoundingClientRect();
            const c = dessin.cadre;
            const marge = l < 640 ? 24 : 56;
            const juste = Math.min((l - marge * 2) / c.l, (h - marge * 2 - 40) / c.h);
            const lisible = l < 640 ? 0.86 : 0.72;
            const z = Math.max(tout ? Z_MIN : lisible, Math.min(1, juste));
            const tient = juste >= z - 0.001;
            const cx = tient ? c.x + c.l / 2 : borner(0, c.x + l / 2 / z - marge, c.x + c.l - l / 2 / z + marge);
            const cy = tient ? c.y + c.h / 2 : borner(H / 2, c.y + h / 2 / z - marge, c.y + c.h - h / 2 / z + marge);
            bouger({ z, x: l / 2 - cx * z, y: h / 2 - cy * z }, anime);
        },
        [dessin, bouger],
    );

    const telephone = useTelephone();
    const dernier = useRef('');
    useLayoutEffect(() => {
        if (dernier.current !== depart) {
            cadrer(dernier.current !== '');
            dernier.current = depart;
            ancre.current = null;
            return;
        }
        // Après avoir ouvert une branche, la case touchée reste sous le doigt.
        const a = ancre.current;
        if (!a) return;
        ancre.current = null;
        const b = dessin.boites.find((x) => x.cle === a.cle);
        if (!b) return;
        const v = vueRef.current;
        bouger({ z: v.z, x: v.x + (a.x - b.x) * v.z, y: v.y + (a.y - b.y) * v.z }, true);
    }, [depart, dessin, cadrer, bouger]);

    // Quand la fiche s'ouvre, elle prend de la place : la case choisie reste visible.
    const dessinRef = useRef(dessin);
    dessinRef.current = dessin;
    const taille = useRef({ l: 0, h: 0 });
    useEffect(() => {
        const e = cadre.current;
        if (!e) return;
        const montrer = () => {
            const { width: l, height: h } = e.getBoundingClientRect();
            const avant = taille.current;
            taille.current = { l, h };
            const b = dessinRef.current.boites.find((x) => x.id === fiche);
            if (!b || (!avant.l && l)) return;
            const v = vueRef.current;
            const g = v.x + (b.x - L / 2) * v.z;
            const t = v.y + b.y * v.z;
            const dx = g < 28 ? 28 - g : g + L * v.z > l - 28 ? l - 28 - g - L * v.z : 0;
            const dy = t < 80 ? 80 - t : t + H * v.z > h - 40 ? h - 40 - t - H * v.z : 0;
            if (dx || dy) bouger({ ...v, x: v.x + dx, y: v.y + dy }, true);
        };
        montrer();
        const o = new ResizeObserver(montrer);
        o.observe(e);
        return () => o.disconnect();
    }, [fiche, bouger]);

    /** Les flèches passent d'une case à la plus proche dans cette direction. */
    const surTouche = (e: React.KeyboardEvent) => {
        const sens = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[e.key];
        const ici = (e.target as HTMLElement).closest<HTMLElement>('[data-cle]')?.dataset.cle;
        const b = dessin.boites.find((x) => x.cle === ici);
        if (!sens || !b) return;
        e.preventDefault();
        const [dx, dy] = sens;
        const cible = dessin.boites
            .filter((x) => (dy ? Math.sign(x.y - b.y) === dy : x.y === b.y && Math.sign(x.x - b.x) === dx))
            .sort(
                (x, y) =>
                    Math.abs(x.y - b.y) * 4 + Math.abs(x.x - b.x) - (Math.abs(y.y - b.y) * 4 + Math.abs(y.x - b.x)),
            )[0];
        if (!cible) return;
        cadre.current
            ?.querySelector<HTMLElement>(`[data-cle="${CSS.escape(cible.cle)}"] button[data-id]`)
            ?.focus({ preventScroll: true });
        const r = cadre.current?.getBoundingClientRect();
        const v = vueRef.current;
        if (!r) return;
        const x = v.x + cible.x * v.z;
        const y = v.y + (cible.y + H / 2) * v.z;
        if (x < 120 || x > r.width - 120 || y < 110 || y > r.height - 60)
            bouger({ ...v, x: v.x + r.width / 2 - x, y: v.y + r.height / 2 - y }, true);
    };

    const surPoignee = useCallback((p: Poignee, b: Boite) => {
        ancre.current = { cle: b.cle, x: b.x, y: b.y };
        setChoix((c) => basculer(c, p));
    }, []);
    const surFiche = useCallback((id: number) => ouvrir(id), [ouvrir]);
    const surAilleurs = useCallback((id: number) => partirDe(id, fiche), [partirDe, fiche]);

    // La même personne garde la même case d'un dessin à l'autre : elle glisse au lieu de sauter.
    const cles = useMemo(() => {
        const vus = new Map<number, number>();
        return dessin.boites.map((b) => {
            const n = vus.get(b.id) ?? 0;
            vus.set(b.id, n + 1);
            return `${b.id}-${n}`;
        });
    }, [dessin]);
    const { x: tx, y: ty, l: tl, h: th } = dessin.cadre;
    // La page peut demander l'image du dessin en cours.
    useEffect(() => {
        const donner = () => {
            const lien = document.createElement('a');
            lien.href = URL.createObjectURL(
                new Blob([enSvg(arbre, dessin, dire, liensVisibles)], { type: 'image/svg+xml' }),
            );
            lien.download = `Arbre de ${nomComplet(arbre.p(centre))}.svg`;
            lien.click();
            setTimeout(() => URL.revokeObjectURL(lien.href), 5000);
        };
        window.addEventListener('arbre:image', donner);
        return () => window.removeEventListener('arbre:image', donner);
    }, [arbre, dessin, dire, liensVisibles, centre]);
    const signature = useMemo(() => dessin.boites.map((b) => b.cle).join('|'), [dessin]);
    const visibles = garde ? dessin.boites.filter((b) => garde.has(b.id)).length : 0;

    return (
        <div
            ref={cadre}
            className="relative size-full touch-none overflow-hidden bg-toile select-none"
            role="group"
            aria-label="Arbre généalogique"
            onKeyDown={surTouche}
            onDoubleClick={(e) => e.target === e.currentTarget && zoomer(1.4, e.clientX, e.clientY, true)}
        >
            <div
                className="absolute top-0 left-0 origin-top-left will-change-transform"
                style={{
                    // Les petits ronds gardent une taille qu'on peut toucher, même de loin.
                    ['--k' as string]: Math.min(telephone ? 2 : 1.5, Math.max(1, (telephone ? 1.2 : 0.85) / vue.z)),
                    transform: `translate(${vue.x}px, ${vue.y}px) scale(${vue.z})`,
                    transition: doux ? 'transform .34s cubic-bezier(.2,.8,.2,1)' : undefined,
                }}
            >
                <svg
                    key={signature}
                    className="traits pointer-events-none absolute"
                    style={{ left: tx - 40, top: ty - 60 }}
                    width={tl + 80}
                    height={th + 120}
                    viewBox={`${tx - 40} ${ty - 60} ${tl + 80} ${th + 120}`}
                    aria-hidden
                >
                    {dessin.traits.map((t) => (
                        <path
                            key={t.cle}
                            d={t.d}
                            fill="none"
                            stroke="var(--trait)"
                            strokeWidth={1.5}
                            strokeDasharray={t.doute ? '4 4' : undefined}
                        />
                    ))}
                    {dessin.etiquettes.map((e, i) => (
                        <text key={i} x={e.x} y={e.y} textAnchor="middle" fontSize={11} fill="var(--doux)">
                            {e.texte}
                        </text>
                    ))}
                </svg>
                {dessin.boites.map((b, i) => {
                    const p = arbre.p(b.id);
                    return (
                        <Case
                            key={cles[i]}
                            b={b}
                            nom={nomComplet(p)}
                            lien={liensVisibles ? dire(b.id) : ''}
                            dates={annees(p)}
                            couleur={arbre.couleur(p.branche)}
                            photo={p.photo}
                            pale={!!garde && !garde.has(b.id)}
                            choisie={fiche === b.id}
                            onFiche={surFiche}
                            onPoignee={surPoignee}
                            onAilleurs={surAilleurs}
                        />
                    );
                })}
            </div>
            <div
                className="pas-imprime absolute right-3 bottom-3 flex flex-col overflow-hidden rounded-[9px] border border-bord bg-fond"
                onPointerDown={(e) => e.stopPropagation()}
            >
                {(
                    [
                        // Sur téléphone, on zoome avec deux doigts.
                        ...(telephone
                            ? []
                            : [
                                  [
                                      <Plus size={16} key="p" />,
                                      'Agrandir',
                                      () => zoomer(1.3, undefined, undefined, true),
                                  ],
                                  [
                                      <Minus size={16} key="m" />,
                                      'Réduire',
                                      () => zoomer(1 / 1.3, undefined, undefined, true),
                                  ],
                              ]),
                        [<Maximize size={15} key="t" />, 'Tout voir', () => cadrer(true, true)],
                        [<Locate size={16} key="c" />, 'Revenir au centre', () => cadrer(true)],
                    ] as [React.ReactNode, string, () => void][]
                ).map(([icone, nom, faire]) => (
                    <button
                        key={nom}
                        type="button"
                        onClick={faire}
                        aria-label={nom}
                        title={nom}
                        className="grid size-9 place-items-center text-doux hover:bg-survol hover:text-texte max-md:size-11"
                    >
                        {icone}
                    </button>
                ))}
            </div>
            {dessin.boites.length === 1 && (
                <p className="pointer-events-none absolute inset-x-6 bottom-20 text-center text-sm text-doux">
                    {mode === 'descendants'
                        ? `Pas encore de descendants pour ${arbre.p(centre).usuel}.`
                        : mode === 'ancetres'
                          ? `Les parents de ${arbre.p(centre).usuel} ne sont pas encore dans l’arbre.`
                          : `${arbre.p(centre).usuel} n’est pas encore relié à quelqu’un.`}
                </p>
            )}
            <Astuce />
            {garde && (
                <p className="pointer-events-none absolute bottom-3 left-3 rounded-full border border-bord bg-fond px-3 py-1 text-[13px] text-doux">
                    {visibles} sur {garde.size}{' '}
                    {garde.size > 1 ? 'personnes filtrées sont visibles' : 'personne filtrée est visible'} ici
                </p>
            )}
        </div>
    );
}

/** La première fois, on dit comment ça marche. Ensuite, on se tait. */
function Astuce() {
    const [vue, setVue] = useState(() => {
        try {
            return localStorage.getItem('astuce') === '1';
        } catch {
            return true;
        }
    });
    if (vue) return null;
    return (
        <div
            className="pas-imprime absolute bottom-4 left-1/2 w-[min(400px,calc(100%-88px))] -translate-x-1/2 rounded-[10px] border border-bord bg-fond px-4 py-3 text-sm shadow-xl shadow-black/8 max-md:left-3 max-md:translate-x-0"
            onPointerDown={(e) => e.stopPropagation()}
        >
            <p>
                Touche une case pour lire la fiche. Les petits ronds autour ouvrent la suite : parents en haut, frères
                et sœurs sur le côté, enfants en bas.
            </p>
            <button
                type="button"
                className="mt-1.5 font-medium text-encre hover:underline"
                onClick={() => {
                    setVue(true);
                    try {
                        localStorage.setItem('astuce', '1');
                    } catch {
                        /* navigation privée */
                    }
                }}
            >
                Compris
            </button>
        </div>
    );
}

/** Le dessin affiché, en image vectorielle à imprimer ou à envoyer. */
export function enSvg(arbre: Arbre, dessin: Dessin, dire: (id: number) => string, liensVisibles: boolean): string {
    const t = (x: string) => x.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const style = getComputedStyle(document.documentElement);
    const v = (nom: string) => style.getPropertyValue(nom).trim();
    const { x, y, l, h } = dessin.cadre;
    const m = 48;
    const couper = (texte: string, n: number) => (texte.length > n ? `${texte.slice(0, n - 1)}…` : texte);
    const cases = dessin.boites
        .map((b) => {
            const p = arbre.p(b.id);
            const lignes = [liensVisibles ? dire(b.id) : '', annees(p)].filter(Boolean);
            const haut = b.y + H / 2 - (lignes.length * 16) / 2 + 4;
            const couleur = arbre.couleur(p.branche).replace(/var\((--[\w-]+)\)/, (_, n: string) => v(n));
            return `<g><rect x="${b.x - L / 2}" y="${b.y}" width="${L}" height="${H}" rx="9" fill="${b.centre ? v('--encre-pale') : v('--fond')}" stroke="${b.centre ? v('--encre') : v('--bord')}"/><rect x="${b.x - L / 2 + 5}" y="${b.y + 12}" width="4" height="${H - 24}" rx="2" fill="${couleur}"/><text x="${b.x - L / 2 + 17}" y="${haut}" font-size="13.5" font-weight="600" fill="${v('--texte')}">${t(couper(nomComplet(p), 26))}</text>${lignes.map((z, i) => `<text x="${b.x - L / 2 + 17}" y="${haut + 16 * (i + 1)}" font-size="12" fill="${v('--doux')}">${t(couper(z, 31))}</text>`).join('')}</g>`;
        })
        .join('');
    const traits = dessin.traits
        .map(
            (z) =>
                `<path d="${z.d}" fill="none" stroke="${v('--trait')}" stroke-width="1.5"${z.doute ? ' stroke-dasharray="4 4"' : ''}/>`,
        )
        .join('');
    const dates = dessin.etiquettes
        .map(
            (e) =>
                `<text x="${e.x}" y="${e.y}" text-anchor="middle" font-size="11" fill="${v('--doux')}">${t(e.texte)}</text>`,
        )
        .join('');
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x - m} ${y - m} ${l + 2 * m} ${h + 2 * m}" width="${l + 2 * m}" height="${h + 2 * m}" font-family="'Hanken Grotesk', 'Helvetica Neue', Arial, sans-serif"><rect x="${x - m}" y="${y - m}" width="${l + 2 * m}" height="${h + 2 * m}" fill="${v('--fond')}"/>${traits}${dates}${cases}</svg>`;
}

function borner(v: number, a: number, b: number) {
    return a > b ? (a + b) / 2 : Math.min(b, Math.max(a, v));
}
