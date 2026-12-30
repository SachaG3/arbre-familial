import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, LocateFixed, Maximize, Minus, Plus } from 'lucide-react';
import {
    type MouseEvent,
    type ReactNode,
    useCallback,
    useEffect,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
} from 'react';
import { enSvg } from '@/components/Toile';
import { annees, type Arbre, nomComplet } from '@/lib/arbre';
import { useDeplacement, type Vue } from '@/lib/deplacement';
import { type Dessin, H, L } from '@/lib/disposition';
import { chemin } from '@/lib/parente';
import { useSite } from '@/lib/site';
import { useTelephone } from '@/lib/telephone';
import { type DessinTout, disposerTout } from '@/lib/tout';

let memoire: { arbre: Arbre; centre: number; dessin: DessinTout } | null = null;

function calculer(arbre: Arbre, centre: number): DessinTout {
    if (memoire?.arbre !== arbre || memoire.centre !== centre)
        memoire = { arbre, centre, dessin: disposerTout(arbre, centre) };
    return memoire.dessin;
}

const NOMS = ['fond', 'texte', 'doux', 'bord', 'encre', 'encre-pale', 'trait', 'toile'] as const;
type Teintes = Record<(typeof NOMS)[number], string> & { branche: (id?: number) => string };

function lireTeintes(arbre: Arbre): Teintes {
    const style = getComputedStyle(document.documentElement);
    const v = (n: string) => style.getPropertyValue(n).trim();
    const connues = new Map<number | undefined, string>();
    return {
        ...(Object.fromEntries(NOMS.map((n) => [n, v(`--${n}`)])) as Record<(typeof NOMS)[number], string>),
        branche: (id) => {
            let c = connues.get(id);
            if (!c) {
                const brut = arbre.couleur(id);
                c = brut.startsWith('var(--color') ? v('--doux') : v(brut.slice(4, -1));
                connues.set(id, c);
            }
            return c;
        },
    };
}

const POLICE = "'Hanken Grotesk Variable', system-ui, sans-serif";

/** De loin, la forme et les couleurs ; à mi-chemin, les prénoms ; de près, les mêmes cases que les autres vues. */
const DE_LOIN = 0.24;
const DE_PRES = 0.5;

/**
 * L'arbre est bien plus large que haut. De très loin, on l'étire en hauteur pour qu'il remplisse l'écran
 * au lieu de finir en une fine bande. De près, rien n'est déformé.
 */
function etirer(z: number, l: number, h: number, cadre: DessinTout['cadre']): number {
    const z0 = Math.min(l / cadre.l, h / cadre.h) * 0.94;
    if (z >= DE_LOIN || z0 >= DE_LOIN) return z;
    const plein = Math.max(1, (h * 0.62) / (cadre.h * z0));
    return z * plein ** Math.min(1, Math.log(DE_LOIN / z) / Math.log(DE_LOIN / z0));
}

/** Ses parents, leurs parents… et ses enfants, leurs enfants… */
function lignee(arbre: Arbre, de: number) {
    const suivre = (voisins: (id: number) => number[]) => {
        const s = new Set([de]);
        for (const x of s) for (const y of voisins(x)) s.add(y);
        return s;
    };
    return { hauts: suivre((x) => arbre.parents(x)), bas: suivre((x) => arbre.enfants(x)) };
}

/** Tout l'arbre d'un coup : les autres vues, avec tout le monde déjà déplié autour de la personne choisie. */
export function Tout({ liensVisibles }: { liensVisibles: boolean }) {
    const { arbre, centre, dire, fiche, ouvrir, garde } = useSite();
    const telephone = useTelephone();
    const cadre = useRef<HTMLDivElement>(null);
    const toile = useRef<HTMLCanvasElement>(null);
    const limites = useRef({ min: 0.03, max: 2 });
    const { vue, vueRef, doux, bouger, zoomer } = useDeplacement(cadre, limites);
    const dessin = useMemo(() => calculer(arbre, centre), [arbre, centre]);
    const place = useMemo(() => new Map(dessin.cases.map((c) => [c.id, c])), [dessin]);
    const teintes = useRef<Teintes | null>(null);
    const affiche = useRef<Vue>(vue);
    const [bulle, setBulle] = useState<{ x: number; y: number; nom: string } | null>(null);

    const { hauts, bas } = useMemo(() => lignee(arbre, centre), [arbre, centre]);
    const route = useMemo(
        () => (fiche && fiche !== centre ? chemin(arbre, centre, fiche) : []),
        [arbre, centre, fiche],
    );

    /** Les traits, du plus discret au plus important : l'arbre, la lignée, puis le chemin vers la fiche ouverte. */
    const traits = useMemo(() => {
        const pas = new Set(route.slice(1).flatMap((x, i) => [`${route[i]}+${x}`, `${x}+${route[i]}`]));
        return dessin.liens
            .map((k) => {
                const e = k.ids[k.ids.length - 1];
                const parents = k.ids.slice(0, -1);
                const direct =
                    k.genre === 'enfant'
                        ? hauts.has(e) || (bas.has(e) && parents.some((x) => bas.has(x)))
                        : k.genre === 'couple' && (k.ids.every((x) => hauts.has(x)) || k.ids.includes(centre));
                const passe = parents.some((x) => pas.has(`${x}+${e}`));
                return { ...k, force: passe ? 2 : direct ? 1 : 0, p: new Path2D(k.d) };
            })
            .sort((a, b) => a.force - b.force);
    }, [dessin, centre, hauts, bas, route]);

    const peindre = useCallback(() => {
        const e = toile.current;
        const ctx = e?.getContext('2d');
        if (!e || !ctx) return;
        const t = (teintes.current ??= lireTeintes(arbre));
        const v = affiche.current;
        const dpr = window.devicePixelRatio || 1;
        const l = e.width / dpr;
        const h = e.height / dpr;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, e.width, e.height);
        // L'étirement se fait autour du milieu de l'écran.
        const zy = etirer(v.z, l, h, dessin.cadre);
        const oy = h / 2 - ((h / 2 - v.y) / v.z) * zy;
        ctx.setTransform(dpr * v.z, 0, 0, dpr * zy, dpr * v.x, dpr * oy);
        const vx0 = -v.x / v.z;
        const vx1 = (l - v.x) / v.z;
        const vy0 = -oy / zy;
        const vy1 = (h - oy) / zy;
        const loin = v.z < DE_LOIN;
        const pres = v.z >= DE_PRES;
        const cache = (ids: number[]) => garde && ids.filter((x) => garde.has(x)).length < Math.min(2, ids.length);

        const visible = (x: (typeof traits)[number]) => x.dr >= vx0 && x.g <= vx1 && x.b >= vy0 && x.h <= vy1;
        if (loin) {
            // Étirés, les traits doivent garder la même épaisseur partout : on les trace à la taille de l'écran.
            const m = new DOMMatrix([v.z, 0, 0, zy, v.x, oy]);
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            for (const force of [0, 1, 2]) {
                const p = new Path2D();
                for (const x of traits) if (x.force === force && !cache(x.ids) && visible(x)) p.addPath(x.p, m);
                ctx.globalAlpha = force ? 1 : 0.7;
                ctx.strokeStyle = force ? t.encre : t.trait;
                ctx.lineWidth = [0.8, 1.3, 2.4][force];
                ctx.stroke(p);
            }
            ctx.setTransform(dpr * v.z, 0, 0, dpr * zy, dpr * v.x, dpr * oy);
        } else {
            const gros = [Math.max(1.5, 0.7 / v.z), Math.max(1.8, 1 / v.z), Math.max(3, 1.8 / v.z)];
            for (const x of traits) {
                if (!visible(x)) continue;
                ctx.globalAlpha = cache(x.ids) ? 0.25 : 1;
                ctx.strokeStyle = x.force ? t.encre : t.trait;
                ctx.lineWidth = gros[x.force];
                ctx.setLineDash(x.doute ? [4, 4] : []);
                ctx.stroke(x.p);
            }
        }
        ctx.setLineDash([]);
        ctx.globalAlpha = 1;
        if (pres) {
            ctx.textAlign = 'center';
            ctx.textBaseline = 'alphabetic';
            ctx.font = `400 11px ${POLICE}`;
            ctx.fillStyle = t.doux;
            for (const q of dessin.dates)
                if (q.x > vx0 - 20 && q.x < vx1 + 20 && q.y > vy0 && q.y < vy1 + 12) ctx.fillText(q.texte, q.x, q.y);
        }

        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        for (const c of dessin.cases) {
            if (c.x > vx1 || c.x + L < vx0 || c.y > vy1 || c.y + H < vy0) continue;
            const p = arbre.p(c.id);
            const lui = c.id === centre;
            const pale = !!garde && !garde.has(c.id);
            const couleur = t.branche(p.branche);
            // Étirées, les cases gardent une hauteur raisonnable.
            const haut = loin ? Math.min(H, Math.max(4, H * v.z * 1.6) / zy) : H;
            ctx.beginPath();
            ctx.roundRect(c.x, c.y + (H - haut) / 2, L, haut, loin ? 0 : 9);
            ctx.fillStyle = t.toile;
            ctx.fill();
            ctx.globalAlpha = pale ? 0.25 : 1;
            if (loin) {
                ctx.fillStyle = lui ? t.encre : couleur;
                ctx.globalAlpha *= lui || hauts.has(c.id) || bas.has(c.id) ? 1 : 0.5;
                ctx.fill();
            } else {
                ctx.fillStyle = lui ? t['encre-pale'] : t.fond;
                ctx.fill();
                ctx.save();
                ctx.clip();
                ctx.fillStyle = couleur;
                ctx.fillRect(c.x, c.y, Math.max(4, 3 / v.z), H);
                ctx.restore();
                ctx.lineWidth = Math.max(1, 0.8 / v.z);
                ctx.strokeStyle = lui ? t.encre : c.id === fiche ? t.texte : route.includes(c.id) ? t.encre : t.bord;
                ctx.stroke();
                if (pres) {
                    const photo = p.photo ? image(p.photo) : null;
                    let g = c.x + 15;
                    if (photo) {
                        ctx.save();
                        ctx.beginPath();
                        ctx.arc(g + 18, c.y + H / 2, 18, 0, Math.PI * 2);
                        ctx.clip();
                        const k = 36 / Math.min(photo.width, photo.height);
                        ctx.drawImage(
                            photo,
                            g + 18 - (photo.width * k) / 2,
                            c.y + H / 2 - (photo.height * k) / 2,
                            photo.width * k,
                            photo.height * k,
                        );
                        ctx.restore();
                        g += 44;
                    }
                    const large = c.x + L - 10 - g;
                    const lien = liensVisibles && !(lui && dire(c.id) !== 'toi') ? dire(c.id) : '';
                    const dates = annees(p);
                    ctx.font = `400 12px ${POLICE}`;
                    const lignes = [
                        ...(lien ? deuxLignes(ctx, lien, large, dates ? 1 : 2) : []),
                        ...(dates ? [dates] : []),
                    ];
                    let y = c.y + H / 2 - (lignes.length * 16) / 2 + 0.5;
                    ctx.fillStyle = t.doux;
                    lignes.forEach((x, i) => ctx.fillText(x, g, y + 17 + 16 * i));
                    ctx.font = `600 13.5px ${POLICE}`;
                    ctx.fillStyle = t.texte;
                    ctx.fillText(couper(ctx, nomComplet(p), large), g, y);
                } else {
                    ctx.font = `600 ${Math.min(30, Math.max(18, 10 / v.z))}px ${POLICE}`;
                    ctx.fillStyle = t.texte;
                    ctx.fillText(couper(ctx, p.usuel, L - 30), c.x + 18, c.y + H / 2 + 1);
                }
            }
            ctx.globalAlpha = 1;
        }
        // De très loin, un repère garde la personne choisie visible.
        const ici = place.get(centre);
        if (ici && loin) {
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            const x = v.x + (ici.x + L / 2) * v.z;
            const y = oy + (ici.y + H / 2) * zy;
            ctx.font = `600 13px ${POLICE}`;
            ctx.textAlign = 'center';
            const nom = arbre.p(centre).usuel;
            const w = ctx.measureText(nom).width + 18;
            const cx = Math.min(Math.max(x, w / 2 + 6), l - w / 2 - 6);
            const bas = y + Math.max(2, (H / 2) * v.z * 1.6) + 7;
            ctx.fillStyle = t.encre;
            ctx.beginPath();
            ctx.roundRect(cx - w / 2, bas, w, 24, 12);
            ctx.fill();
            ctx.fillStyle = t.fond;
            ctx.fillText(nom, cx, bas + 12.5);
        }
    }, [arbre, dessin, traits, place, centre, hauts, bas, route, dire, fiche, garde, liensVisibles]);
    const peindreRef = useRef(peindre);
    peindreRef.current = peindre;
    const photos = useRef(new Map<number, HTMLImageElement>());
    /** La photo d'une personne, dès qu'elle est chargée. */
    const image = (id: number): HTMLImageElement | null => {
        let i = photos.current.get(id);
        if (!i) {
            i = new Image();
            i.onload = () => peindreRef.current();
            i.src = `/fichiers/${id}/vignette`;
            photos.current.set(id, i);
        }
        return i.complete && i.naturalWidth ? i : null;
    };

    // Un mouvement demandé par un bouton glisse ; un mouvement du doigt suit le doigt.
    useEffect(() => {
        const calme = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        if (!doux || calme) {
            affiche.current = vue;
            const r = requestAnimationFrame(peindre);
            return () => cancelAnimationFrame(r);
        }
        const de = affiche.current;
        const t0 = performance.now();
        let r = 0;
        const image = (t: number) => {
            const k = Math.min(1, Math.max(0, (t - t0) / 420));
            const s = 1 - (1 - k) ** 3;
            // Le zoom avance par multiplication : le trajet reste régulier de très loin à très près.
            const z = de.z * (vue.z / de.z) ** s;
            const f = Math.abs(vue.z - de.z) < 1e-4 ? s : (z - de.z) / (vue.z - de.z);
            affiche.current = { z, x: de.x + (vue.x - de.x) * f, y: de.y + (vue.y - de.y) * f };
            peindre();
            if (k < 1) r = requestAnimationFrame(image);
        };
        r = requestAnimationFrame(image);
        return () => cancelAnimationFrame(r);
    }, [vue, doux, peindre]);

    const toutVoir = useCallback(() => {
        const e = cadre.current;
        if (!e) return;
        const { width: l, height: h } = e.getBoundingClientRect();
        const dessus = telephone ? 12 : 72;
        const m = telephone ? 12 : 24;
        const k = dessin.cadre;
        const z = Math.min(1, (l - 2 * m) / k.l, (h - dessus - m) / k.h);
        // Étiré, l'arbre s'agrandit autour du milieu de l'écran : c'est là qu'il faut le mettre.
        const milieu = etirer(z, l, h, k) > z ? h / 2 : dessus + (h - dessus - m) / 2;
        bouger({ z, x: l / 2 - (k.x + k.l / 2) * z, y: milieu - (k.y + k.h / 2) * z }, true);
    }, [bouger, dessin, telephone]);

    /** S'approche de quelqu'un, avec le plus possible de sa famille proche à l'écran. */
    const aller = useCallback(
        (id: number, anime: boolean, garderZoom = false) => {
            const c = place.get(id);
            const e = cadre.current;
            if (!c || !e) return;
            const { width: l, height: h } = e.getBoundingClientRect();
            const dessus = telephone ? 0 : 60;
            const mini = telephone ? 0.8 : 0.78;
            // Sa famille la plus proche, si elle est à côté sur le dessin : on la cadre avec lui.
            const boite = (ids: number[]) => {
                const k = [id, ...ids].flatMap((x) => place.get(x) ?? []);
                const x0 = Math.min(...k.map((q) => q.x));
                const y0 = Math.min(...k.map((q) => q.y));
                return {
                    x: x0,
                    y: y0,
                    l: Math.max(...k.map((q) => q.x)) + L - x0,
                    h: Math.max(...k.map((q) => q.y)) + H - y0,
                };
            };
            const tient = (q: ReturnType<typeof boite>, z: number) => q.l * z <= l - 12 && q.h * z <= h - dessus;
            const [parents, enfants, couple] = [arbre.parents(id), arbre.enfants(id), arbre.conjoints(id)];
            const grands = parents.flatMap((x) => arbre.parents(x));
            const freres = arbre.fratrie(id);
            const essais = [
                [...grands, ...parents, ...freres, ...couple, ...enfants],
                [...grands, ...parents, ...couple, ...enfants],
                [...parents, ...freres, ...couple, ...enfants],
                [...parents, ...couple, ...enfants],
                [...parents, ...couple],
                [...couple, ...enfants],
                parents,
                enfants,
                couple,
                [],
            ];
            const zone = essais.map(boite).find((q) => tient(q, mini)) ?? boite([]);
            const juste = Math.min((l - 24) / zone.l, (h - dessus - 30) / zone.h);
            const z = garderZoom
                ? Math.max(vueRef.current.z, mini)
                : Math.max(mini, Math.min(telephone ? 0.85 : 1.05, juste));
            const mx = zone.x + zone.l / 2;
            const my = zone.y + zone.h / 2;
            bouger({ z, x: l / 2 - mx * z, y: dessus + (h - dessus) / 2 - my * z }, anime);
        },
        [arbre, place, bouger, telephone, vueRef],
    );

    // Le dessin a changé : la personne choisie reste d'abord où elle était, puis la vue glisse vers elle.
    const avant = useRef({ centre, place });
    useLayoutEffect(() => {
        const a = avant.current;
        avant.current = { centre, place };
        const [de, vers] = [a.place.get(centre), place.get(centre)];
        if (a.place === place || !de || !vers) return;
        const v = affiche.current;
        const w = { z: v.z, x: v.x + (de.x - vers.x) * v.z, y: v.y + (de.y - vers.y) * v.z };
        affiche.current = w;
        if (a.centre === centre) bouger(w);
        else aller(centre, true);
    }, [centre, place, aller, bouger]);

    // La taille de l'image suit celle de l'écran.
    const premiere = useRef(true);
    useLayoutEffect(() => {
        const e = cadre.current;
        const c = toile.current;
        if (!e || !c) return;
        const ajuster = () => {
            const { width: l, height: h } = e.getBoundingClientRect();
            if (!l || !h) return;
            setTaille((t) => (t.l === l && t.h === h ? t : { l, h }));
            const dpr = window.devicePixelRatio || 1;
            c.width = Math.round(l * dpr);
            c.height = Math.round(h * dpr);
            limites.current.min = Math.min(l / dessin.cadre.l, h / dessin.cadre.h) * 0.6;
            if (premiere.current) {
                premiere.current = false;
                aller(centre, false);
            } else peindre();
        };
        ajuster();
        const o = new ResizeObserver(ajuster);
        o.observe(e);
        return () => o.disconnect();
    }, [aller, centre, dessin, peindre]);

    // Clair ou sombre : on relit les couleurs.
    useEffect(() => {
        const o = new MutationObserver(() => {
            teintes.current = null;
            peindre();
        });
        o.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
        void document.fonts?.ready.then(peindre);
        return () => o.disconnect();
    }, [peindre]);

    // Une fiche ouverte depuis ailleurs : on va voir la personne si elle est hors de l'écran.
    useEffect(() => {
        const c = fiche ? place.get(fiche) : null;
        const e = cadre.current;
        if (!c || !e || fiche === centre) return;
        const r = setTimeout(() => {
            const { width: l, height: h } = e.getBoundingClientRect();
            const v = vueRef.current;
            const x = v.x + (c.x + L / 2) * v.z;
            const y = v.y + (c.y + H / 2) * v.z;
            if (x < 40 || x > l - 40 || y < 80 || y > h - 30) aller(fiche!, true, true);
        }, 260);
        return () => clearTimeout(r);
    }, [fiche, centre, place, aller, vueRef]);

    const sous = (e: MouseEvent) => {
        const r = cadre.current!.getBoundingClientRect();
        const v = vueRef.current;
        const px = e.clientX - r.left;
        const py = e.clientY - r.top;
        const x = (px - v.x) / v.z;
        const zy = etirer(v.z, r.width, r.height, dessin.cadre);
        const y = (py - r.height / 2) / zy + (r.height / 2 - v.y) / v.z;
        const m = 5 / v.z;
        const c = dessin.cases.find((k) => x >= k.x - m && x <= k.x + L + m && y >= k.y - m && y <= k.y + H + m);
        return { px, py, x, y, c };
    };
    const toucher = (e: MouseEvent) => {
        if ((e.target as HTMLElement).closest('button')) return;
        const { c, x, y } = sous(e);
        if (vueRef.current.z < DE_LOIN) {
            // De si loin, on ne peut pas viser une personne : le premier toucher rapproche.
            const r = cadre.current!.getBoundingClientRect();
            const z = telephone ? 0.7 : 0.8;
            bouger({ z, x: r.width / 2 - x * z, y: r.height / 2 - y * z }, true);
            return;
        }
        if (c) ouvrir(c.id);
    };

    useEffect(() => {
        const donner = () => {
            const image: Dessin = {
                boites: dessin.cases.map((c) => ({
                    cle: String(c.id),
                    id: c.id,
                    x: c.x + L / 2,
                    y: c.y,
                    rang: 0,
                    centre: c.id === centre,
                })),
                traits: dessin.liens.map((k, n) => ({
                    cle: String(n),
                    d: k.d,
                    doute: k.doute,
                    genre: k.genre === 'couple' ? 'couple' : 'enfants',
                })),
                etiquettes: dessin.dates,
                cadre: dessin.cadre,
            };
            const lien = document.createElement('a');
            lien.href = URL.createObjectURL(
                new Blob([enSvg(arbre, image, dire, liensVisibles)], { type: 'image/svg+xml' }),
            );
            lien.download = `Tout l’arbre autour de ${nomComplet(arbre.p(centre))}.svg`;
            lien.click();
            setTimeout(() => URL.revokeObjectURL(lien.href), 5000);
        };
        window.addEventListener('arbre:image', donner);
        return () => window.removeEventListener('arbre:image', donner);
    }, [arbre, dessin, centre, dire, liensVisibles]);

    // Ses parents, son couple et ses enfants, quand ils sont hors de l'écran : une étiquette au bord y emmène.
    const [taille, setTaille] = useState({ l: 0, h: 0 });
    const bords = useMemo(() => {
        const vide = {
            haut: [] as number[],
            bas: [] as number[],
            gauche: [] as number[],
            droite: [] as number[],
            x: 0,
        };
        const ici = place.get(centre);
        const { l, h } = taille;
        if (!ici || !l || vue.z < DE_PRES) return vide;
        const ou = (id: number) => {
            const c = place.get(id)!;
            return { x: vue.x + (c.x + L / 2) * vue.z, y: vue.y + (c.y + H / 2) * vue.z, d: (L / 2) * vue.z - 20 };
        };
        const lui = ou(centre);
        if (lui.x < 0 || lui.x > l || lui.y < 0 || lui.y > h) return vide;
        for (const id of new Set([...arbre.parents(centre), ...arbre.conjoints(centre), ...arbre.enfants(centre)])) {
            if (!place.has(id)) continue;
            const q = ou(id);
            const cote =
                q.y < 0 ? 'haut' : q.y > h ? 'bas' : q.x + q.d < 0 ? 'gauche' : q.x - q.d > l ? 'droite' : null;
            if (cote) vide[cote].push(id);
        }
        return { ...vide, x: lui.x };
    }, [arbre, centre, place, taille, vue]);
    const etiquette = (id: number, icone: ReactNode) => (
        <button
            key={id}
            type="button"
            onClick={() => aller(id, true, true)}
            className="flex max-w-64 items-center gap-1.5 rounded-full border border-bord bg-fond py-1 pr-3 pl-2 text-[13px] hover:bg-survol max-md:py-2"
        >
            <span className="shrink-0 text-encre">{icone}</span>
            <span className="truncate">
                <span className="font-semibold">{arbre.p(id).usuel}</span>,{' '}
                <span className="text-doux">{dire(id)}</span>
            </span>
        </button>
    );
    const pile = 'pas-imprime absolute z-10 flex flex-col items-center gap-1.5 -translate-x-1/2';
    const pileX = Math.min(Math.max(bords.x, 132), Math.max(132, taille.l - (telephone ? 132 : 190)));

    const prenom = arbre.p(centre).usuel;
    const boutons: [ReactNode, string, () => void][] = [
        ...(telephone
            ? []
            : ([
                  [<Plus size={16} key="p" />, 'Agrandir', () => zoomer(1.5, undefined, undefined, true)],
                  [<Minus size={16} key="m" />, 'Réduire', () => zoomer(1 / 1.5, undefined, undefined, true)],
              ] as [ReactNode, string, () => void][])),
        [<Maximize size={16} key="t" />, 'Tout voir', toutVoir],
        [<LocateFixed size={16} key="u" />, `Revenir à ${prenom}`, () => aller(centre, true)],
    ];
    return (
        <div
            ref={cadre}
            className="relative size-full touch-none overflow-hidden bg-toile select-none"
            onClick={toucher}
            onMouseMove={(e) => {
                if (telephone) return;
                const { c, px, py } = sous(e);
                e.currentTarget.style.cursor = c ? 'pointer' : 'grab';
                setBulle(
                    c && vueRef.current.z < DE_PRES
                        ? { x: px, y: py, nom: [nomComplet(arbre.p(c.id)), dire(c.id)].filter(Boolean).join(', ') }
                        : null,
                );
            }}
            onMouseLeave={() => setBulle(null)}
        >
            <canvas
                ref={toile}
                className="absolute inset-0 size-full"
                role="img"
                aria-label={`Tout l’arbre : ${arbre.liste.length} personnes. La page Personnes donne la même chose en liste.`}
            />
            {bulle && (
                <span
                    className="pointer-events-none absolute z-10 rounded-[7px] bg-texte px-2 py-1 text-[13px] whitespace-nowrap text-fond"
                    style={{ left: bulle.x + 14, top: bulle.y + 14 }}
                >
                    {bulle.nom}
                </span>
            )}
            {bords.haut.length > 0 && (
                <div className={pile} style={{ left: pileX, top: telephone ? 10 : 66 }}>
                    {bords.haut.slice(0, 4).map((id) => etiquette(id, <ArrowUp size={15} />))}
                </div>
            )}
            {bords.bas.length > 0 && (
                <div className={pile} style={{ left: pileX, bottom: telephone ? 10 : 14 }}>
                    {bords.bas.slice(0, 4).map((id) => etiquette(id, <ArrowDown size={15} />))}
                </div>
            )}
            {bords.gauche.length > 0 && (
                <div className="pas-imprime absolute top-1/2 left-2 z-10 flex -translate-y-1/2 flex-col items-start gap-1.5">
                    {bords.gauche.slice(0, 4).map((id) => etiquette(id, <ArrowLeft size={15} />))}
                </div>
            )}
            {bords.droite.length > 0 && (
                <div className="pas-imprime absolute top-1/2 right-2 z-10 flex -translate-y-1/2 flex-col items-end gap-1.5">
                    {bords.droite.slice(0, 4).map((id) => etiquette(id, <ArrowRight size={15} />))}
                </div>
            )}
            <div className="pas-imprime absolute right-3 bottom-3 flex flex-col overflow-hidden rounded-[9px] border border-bord bg-fond">
                {boutons.map(([icone, nom, faire]) => (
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

function couper(ctx: CanvasRenderingContext2D, texte: string, place: number): string {
    if (ctx.measureText(texte).width <= place) return texte;
    let n = texte.length - 1;
    while (n > 1 && ctx.measureText(`${texte.slice(0, n)}…`).width > place) n--;
    return `${texte.slice(0, n)}…`;
}

/** Un texte sur une ou deux lignes, coupé à la fin s'il est trop long. */
function deuxLignes(ctx: CanvasRenderingContext2D, texte: string, place: number, max: 1 | 2): string[] {
    if (max === 1 || ctx.measureText(texte).width <= place) return [couper(ctx, texte, place)];
    const mots = texte.split(' ');
    let n = 1;
    while (n < mots.length && ctx.measureText(mots.slice(0, n + 1).join(' ')).width <= place) n++;
    return [mots.slice(0, n).join(' '), couper(ctx, mots.slice(n).join(' '), place)];
}
