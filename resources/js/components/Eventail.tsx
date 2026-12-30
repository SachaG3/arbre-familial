import { Maximize, Minus, Plus } from 'lucide-react';
import { useCallback, useLayoutEffect, useMemo, useRef } from 'react';
import { annees, nomComplet } from '@/lib/arbre';
import { useDeplacement, Z_MIN } from '@/lib/deplacement';
import { useSite } from '@/lib/site';
import { useTelephone } from '@/lib/telephone';

const DEBUT = -205;
const TOUR = 230;
const R0 = 78;
const LARGEURS = [84, 84, 84, 128, 128, 128, 128];

interface Part {
    cle: string;
    id: number | null;
    enfant: number;
    g: number;
    a0: number;
    a1: number;
    doute: boolean;
}

const rad = (a: number) => (a * Math.PI) / 180;
const point = (r: number, a: number) => `${(r * Math.cos(rad(a))).toFixed(2)} ${(r * Math.sin(rad(a))).toFixed(2)}`;
const rayon = (g: number) => R0 + LARGEURS.slice(0, g).reduce((a, b) => a + b, 0);

function secteur(r0: number, r1: number, a0: number, a1: number): string {
    const grand = a1 - a0 > 180 ? 1 : 0;
    return `M${point(r0, a0)} L${point(r1, a0)} A${r1} ${r1} 0 ${grand} 1 ${point(r1, a1)} L${point(r0, a1)} A${r0} ${r0} 0 ${grand} 0 ${point(r0, a0)} Z`;
}

/** Tous les ancêtres d'un coup d'œil, en éventail : le père à gauche, la mère à droite. */
export function Eventail() {
    const { arbre, centre, fiche, ouvrir, dire, garde, editer } = useSite();
    const cadre = useRef<HTMLDivElement>(null);
    const telephone = useTelephone();
    const { vue, doux, bouger, zoomer } = useDeplacement(cadre);

    const parts = useMemo(() => {
        const liste: Part[] = [];
        const monter = (enfant: number, g: number, a0: number, a1: number, cle: string) => {
            if (g > LARGEURS.length) return;
            const milieu = (a0 + a1) / 2;
            const parents = arbre.parents(enfant);
            const [pere, mere] =
                parents.length === 1 && arbre.p(parents[0]).sexe === 'F' ? [undefined, parents[0]] : parents;
            for (const [id, d, f, c] of [
                [pere, a0, milieu, 'P'],
                [mere, milieu, a1, 'M'],
            ] as const) {
                if (id === undefined && g > 5) continue;
                liste.push({
                    cle: cle + c,
                    id: id ?? null,
                    enfant,
                    g,
                    a0: d,
                    a1: f,
                    doute: arbre.liensParents(enfant).some((l) => l.parent === id && l.doute),
                });
                if (id !== undefined) monter(id, g + 1, d, f, cle + c);
            }
        };
        monter(centre, 1, DEBUT, DEBUT + TOUR, '');
        return liste;
    }, [arbre, centre]);
    const dernier = Math.max(1, ...parts.filter((p) => p.id !== null).map((p) => p.g));
    const visibles = parts.filter((p) => p.g <= Math.min(dernier + 1, LARGEURS.length));
    const r = rayon(Math.min(dernier + (visibles.some((p) => p.g > dernier) ? 1 : 0), LARGEURS.length));

    const cadrer = useCallback(
        (anime: boolean, tout = false) => {
            const e = cadre.current;
            if (!e) return;
            const { width: l, height: h } = e.getBoundingClientRect();
            // Sur téléphone, on montre d'abord les trois premières générations, assez grandes pour être lues.
            const vu = telephone && !tout ? Math.min(r, rayon(3)) : r;
            const bas = Math.max(R0, vu * Math.sin(rad(25)));
            const dessus = telephone ? 16 : 70;
            const z = Math.max(
                Z_MIN,
                Math.min(1.1, (l - (telephone ? 12 : 32)) / (2 * vu), (h - dessus - 40) / (vu + bas)),
            );
            bouger({ z, x: l / 2, y: dessus + (h - dessus - 20 - (vu + bas) * z) / 2 + vu * z }, anime);
        },
        [r, bouger, telephone],
    );
    useLayoutEffect(() => cadrer(false), [cadrer]);

    const p0 = arbre.p(centre);
    return (
        <div
            ref={cadre}
            className="relative size-full touch-none overflow-hidden bg-toile select-none"
            role="group"
            aria-label={`Les ancêtres de ${nomComplet(p0)} en éventail`}
        >
            <svg
                className="absolute top-0 left-0 overflow-visible"
                width={1}
                height={1}
                style={{
                    transform: `translate(${vue.x}px, ${vue.y}px) scale(${vue.z})`,
                    transformOrigin: '0 0',
                    transition: doux ? 'transform .34s cubic-bezier(.2,.8,.2,1)' : undefined,
                }}
            >
                <g className="traits" key={centre}>
                    {visibles.map((x) => {
                        const r0 = rayon(x.g - 1);
                        const r1 = rayon(x.g);
                        const p = x.id === null ? null : arbre.p(x.id);
                        const couleur = p ? arbre.couleur(p.branche) : 'var(--trait)';
                        const pale = !!garde && (!p || !garde.has(p.id));
                        const milieu = (x.a0 + x.a1) / 2;
                        const courbe = x.g <= 3;
                        const corps = x.g <= 3 ? (telephone ? 17 : 13) : x.g <= 5 ? 12 : 10.5;
                        const nom = p ? nomComplet(p) : '';
                        const place = courbe ? (rad(x.a1 - x.a0) * (r0 + r1)) / 2 - 16 : r1 - r0 - 16;
                        const max = Math.floor(place / (corps * 0.53));
                        const couper = (t: string) => (t.length > max ? `${t.slice(0, Math.max(1, max - 1))}…` : t);
                        // Du côté gauche, le texte est retourné pour rester lisible.
                        const tourne = milieu < -90;
                        return (
                            <g
                                key={x.cle}
                                role="button"
                                tabIndex={0}
                                aria-label={
                                    p
                                        ? `${nom}, ${dire(p.id)}`
                                        : `Ajouter un parent de ${nomComplet(arbre.p(x.enfant))}`
                                }
                                className="cursor-pointer outline-none [&:focus-visible>path]:stroke-[var(--encre)] [&:hover>path]:brightness-95"
                                style={{ opacity: pale ? 0.25 : 1 }}
                                onClick={() =>
                                    p ? ouvrir(p.id) : editer({ quoi: 'ajout', genre: 'parent', pres: x.enfant })
                                }
                                onKeyDown={(e) =>
                                    e.key === 'Enter' &&
                                    (p ? ouvrir(p.id) : editer({ quoi: 'ajout', genre: 'parent', pres: x.enfant }))
                                }
                            >
                                <path
                                    d={secteur(r0 + 1.5, r1 - 1.5, x.a0 + 85 / (r0 + r1), x.a1 - 85 / (r0 + r1))}
                                    fill={p ? `color-mix(in srgb, ${couleur} 15%, var(--fond))` : 'transparent'}
                                    stroke={
                                        fiche === x.id && p
                                            ? 'var(--texte)'
                                            : p
                                              ? `color-mix(in srgb, ${couleur} 34%, var(--fond))`
                                              : 'var(--bord)'
                                    }
                                    strokeDasharray={!p || x.doute ? '4 4' : undefined}
                                />
                                {p ? (
                                    courbe ? (
                                        <>
                                            <path
                                                id={`arc-${x.cle}-a`}
                                                d={`M${point((r0 + r1) / 2 + 3, x.a0)} A${(r0 + r1) / 2 + 3} ${(r0 + r1) / 2 + 3} 0 ${x.a1 - x.a0 > 180 ? 1 : 0} 1 ${point((r0 + r1) / 2 + 3, x.a1)}`}
                                                fill="none"
                                            />
                                            <path
                                                id={`arc-${x.cle}-b`}
                                                d={`M${point((r0 + r1) / 2 - 14, x.a0)} A${(r0 + r1) / 2 - 14} ${(r0 + r1) / 2 - 14} 0 ${x.a1 - x.a0 > 180 ? 1 : 0} 1 ${point((r0 + r1) / 2 - 14, x.a1)}`}
                                                fill="none"
                                            />
                                            <text
                                                fontSize={corps}
                                                fontWeight={600}
                                                fill="var(--texte)"
                                                textAnchor="middle"
                                            >
                                                <textPath href={`#arc-${x.cle}-a`} startOffset="50%">
                                                    {couper(telephone && p.nom ? p.usuel : nom)}
                                                </textPath>
                                            </text>
                                            <text
                                                fontSize={telephone ? 15 : 11.5}
                                                fill="var(--doux)"
                                                textAnchor="middle"
                                            >
                                                <textPath href={`#arc-${x.cle}-b`} startOffset="50%">
                                                    {telephone && p.nom ? couper(p.nom) : annees(p)}
                                                </textPath>
                                            </text>
                                        </>
                                    ) : (
                                        <g
                                            transform={`rotate(${tourne ? milieu + 180 : milieu}) translate(${((tourne ? -1 : 1) * (r0 + r1)) / 2} 0)`}
                                        >
                                            <text
                                                fontSize={corps}
                                                fontWeight={600}
                                                fill="var(--texte)"
                                                textAnchor="middle"
                                                y={x.g < 7 ? -1 : 3.5}
                                            >
                                                {couper(nom)}
                                            </text>
                                            {x.g < 7 && (
                                                <text
                                                    fontSize={corps - 1.5}
                                                    fill="var(--doux)"
                                                    textAnchor="middle"
                                                    y={corps}
                                                >
                                                    {couper(annees(p))}
                                                </text>
                                            )}
                                        </g>
                                    )
                                ) : (
                                    x.g < 6 && (
                                        <text
                                            transform={`translate(${point((r0 + r1) / 2, milieu)})`}
                                            fontSize={15}
                                            fill="var(--doux)"
                                            textAnchor="middle"
                                            dominantBaseline="middle"
                                        >
                                            +
                                        </text>
                                    )
                                )}
                            </g>
                        );
                    })}
                    <g
                        role="button"
                        tabIndex={0}
                        className="cursor-pointer"
                        aria-label={nomComplet(p0)}
                        onClick={() => ouvrir(centre)}
                        onKeyDown={(e) => e.key === 'Enter' && ouvrir(centre)}
                    >
                        <circle r={R0 - 4} fill="var(--encre-pale)" stroke="var(--encre)" />
                        <text
                            textAnchor="middle"
                            fontSize={14.5}
                            fontWeight={600}
                            fill="var(--texte)"
                            y={p0.nom ? -4 : 5}
                        >
                            {p0.usuel}
                        </text>
                        {p0.nom && (
                            <text textAnchor="middle" fontSize={13} fill="var(--texte)" y={14}>
                                {p0.nom}
                            </text>
                        )}
                    </g>
                </g>
            </svg>
            <div className="pas-imprime absolute right-3 bottom-3 flex flex-col overflow-hidden rounded-[9px] border border-bord bg-fond">
                {(
                    [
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
        </div>
    );
}
