import type { Arbre } from './arbre';

/*
 * Le dessin de l'arbre autour d'une personne.
 *
 * On ne montre que la famille de sang de la personne au centre, avec les conjoints. Chaque morceau se range
 * contre le bord de ce qui est déjà posé, rangée par rangée : deux cases ne se touchent jamais, et les traits
 * ne se croisent pas. Pour que ce soit toujours possible, on ouvre une seule lignée de grands-oncles à la fois
 * de chaque côté : en ouvrir une autre referme la précédente.
 */

export const L = 200;
export const H = 72;
const PAS_V = 142;
const COUPLE = 46;
const FRERE = 18;
const FAMILLE = 34;

export type Mode = 'proches' | 'ancetres' | 'descendants';

export interface Poignee {
    cle: string;
    ouvert: boolean;
    nombre: number;
}

export interface Boite {
    cle: string;
    id: number;
    x: number;
    y: number;
    rang: number;
    centre?: boolean;
    conjoint?: boolean;
    /** Montrer les parents. */
    haut?: Poignee;
    /** Montrer les frères et sœurs, du côté indiqué. */
    cote?: Poignee & { sens: 1 | -1 };
    /** Montrer le conjoint et les enfants. */
    bas?: Poignee;
    /** Pour un conjoint : sa famille à lui se regarde en partant de lui. */
    ailleurs?: number;
}

export interface Trait {
    cle: string;
    d: string;
    doute?: boolean;
    genre: 'couple' | 'enfants';
}

export interface Etiquette {
    x: number;
    y: number;
    texte: string;
}

export interface Dessin {
    boites: Boite[];
    traits: Trait[];
    etiquettes: Etiquette[];
    cadre: { x: number; y: number; l: number; h: number };
}

interface Bloc {
    boites: Boite[];
    traits: Trait[];
    etiquettes: Etiquette[];
    g: number[];
    d: number[];
}

const yDe = (rang: number) => rang * PAS_V;

function decaler(b: Bloc, dx: number): Bloc {
    if (!dx) return b;
    for (const x of b.boites) x.x += dx;
    for (const e of b.etiquettes) e.x += dx;
    for (const t of b.traits)
        t.d = t.d
            .replace(/([MLHQ]) ?(-?[\d.]+)/g, (_, c: string, n: string) => `${c}${+n + dx}`)
            .replace(/(Q-?[\d.]+ -?[\d.]+) (-?[\d.]+)/g, (_, a: string, n: string) => `${a} ${+n + dx}`);
    b.g = b.g.map((v) => v + dx);
    b.d = b.d.map((v) => v + dx);
    return b;
}

function fusionner(a: Bloc, b: Bloc) {
    a.boites.push(...b.boites);
    a.traits.push(...b.traits);
    a.etiquettes.push(...b.etiquettes);
    b.g.forEach((v, r) => (a.g[r] = Math.min(a.g[r] ?? Infinity, v)));
    b.d.forEach((v, r) => (a.d[r] = Math.max(a.d[r] ?? -Infinity, v)));
}

/** De combien pousser `b` vers la droite pour qu'il ne touche pas `a`. */
function ecart(a: Bloc, b: Bloc, marge: number): number {
    let dx = -Infinity;
    b.g.forEach((v, r) => {
        if (a.d[r] !== undefined) dx = Math.max(dx, a.d[r] + (r === 0 ? marge : FAMILLE) - v);
    });
    return dx === -Infinity ? 0 : dx;
}

const RAYON = 8;

/** Un trait vertical, une barre, puis un trait vers chaque enfant, avec des coins arrondis. */
function peigne(
    depart: number,
    y0: number,
    barre: number,
    y1: number,
    enfants: { x: number; doute?: boolean }[],
    cle: string,
): Trait[] {
    const traits: Trait[] = [];
    enfants.forEach((e, i) => {
        const dx = e.x - depart;
        const r = Math.min(RAYON, Math.abs(dx) / 2);
        const d =
            Math.abs(dx) < 0.5
                ? `M${depart} ${y0} L${depart} ${y1}`
                : `M${depart} ${y0} L${depart} ${barre - r} Q${depart} ${barre} ${depart + Math.sign(dx) * r} ${barre} L${e.x - Math.sign(dx) * r} ${barre} Q${e.x} ${barre} ${e.x} ${barre + r} L${e.x} ${y1}`;
        traits.push({ cle: `${cle}:${i}`, d, doute: e.doute, genre: 'enfants' });
    });
    return traits;
}

export interface Options {
    mode: Mode;
    /** Ce que la personne a ouvert (vrai) ou refermé (faux) elle-même. */
    choix: ReadonlyMap<string, boolean>;
    /** Combien de générations ouvrir d'office. */
    profondeur: number;
}

export function disposer(arbre: Arbre, centre: number, { mode, choix, profondeur }: Options): Dessin {
    const ouvert = (genre: 'p' | 'f' | 'e', cle: string, defaut: boolean) => choix.get(`${genre}:${cle}`) ?? defaut;
    const doute = (parents: number[], enfant: number) => {
        const liens = arbre.liensParents(enfant).filter((f) => parents.includes(f.parent));
        return liens.length > 0 && liens.every((f) => f.doute);
    };

    /* ---------- vers le bas : une personne, ses conjoints, leurs enfants ---------- */

    function descente(id: number, cle: string, niveau: number, montrerConjoints: boolean, rang: number): Bloc {
        const conjoints = arbre.conjoints(id);
        const enfants = arbre.enfants(id);
        const defaut =
            mode === 'descendants'
                ? niveau >= 0 && niveau < profondeur
                : mode === 'proches'
                  ? niveau === 0 || niveau === 1
                  : false;
        const o = ouvert('e', cle, defaut);
        const bloc: Bloc = { boites: [], traits: [], etiquettes: [], g: [], d: [] };
        const boite: Boite = { cle, id, x: 0, y: yDe(rang), rang };
        if (enfants.length || (conjoints.length && !montrerConjoints)) {
            boite.bas = { cle: `e:${cle}`, ouvert: o, nombre: enfants.length || conjoints.length };
        }
        bloc.boites.push(boite);
        bloc.g[0] = -L / 2;
        bloc.d[0] = L / 2;
        const voir = o || montrerConjoints ? conjoints : [];

        // Un conjoint à droite ; à partir de deux, le premier passe à gauche.
        const places = new Map<number, number>();
        const seulGauche = voir.length === 1 && arbre.p(id).sexe === 'F' && arbre.p(voir[0]).sexe === 'M';
        voir.forEach((c, i) => {
            const aGauche = i === 0 && (voir.length > 1 || seulGauche);
            const n = voir.length > 1 ? i : 1;
            const x = aGauche ? -(L + COUPLE) : (L + COUPLE) * n;
            places.set(c, x);
            const b: Boite = { cle: `${cle}+${c}`, id: c, x, y: yDe(rang), rang, conjoint: true };
            if (arbre.parents(c).length || arbre.fratrie(c).length) b.ailleurs = c;
            bloc.boites.push(b);
            bloc.g[0] = Math.min(bloc.g[0], x - L / 2);
            bloc.d[0] = Math.max(bloc.d[0], x + L / 2);
        });
        for (const [c, x] of places) {
            const y = yDe(rang) + H / 2;
            const loin = Math.abs(x) > L + COUPLE + 1;
            const bord = x < 0 ? x + L / 2 : x - L / 2;
            const depart = x < 0 ? -L / 2 : loin ? x - L / 2 - COUPLE : L / 2;
            bloc.traits.push({ cle: `${cle}+${c}~`, d: `M${depart} ${y} L${bord} ${y}`, genre: 'couple' });
            const an = arbre.union(id, c)?.annee;
            if (an) bloc.etiquettes.push({ x: (depart + bord) / 2, y: y - 7, texte: String(an) });
        }

        if (o && enfants.length) {
            const groupes: { chute: number; enfants: number[]; parents: number[] }[] = [];
            for (const [c, x] of [...places].sort((a, b) => a[1] - b[1])) {
                const e = arbre.enfantsDe(id, c);
                const chute = x < 0 ? x / 2 : x > L + COUPLE + 1 ? x - (L + COUPLE) / 2 : x / 2;
                if (e.length) groupes.push({ chute, enfants: e, parents: [id, c] });
            }
            const seuls = arbre.enfantsDe(id, null);
            if (seuls.length) groupes.push({ chute: 0, enfants: seuls, parents: [id] });
            groupes.sort((a, b) => a.chute - b.chute);

            const poses: { bloc: Bloc; ancres: { x: number; doute?: boolean }[]; chute: number }[] = [];
            for (const g of groupes) {
                const rangee: Bloc = { boites: [], traits: [], etiquettes: [], g: [], d: [] };
                const ancres: { x: number; doute?: boolean }[] = [];
                for (const e of g.enfants) {
                    const b = descente(
                        e,
                        `${cle}>${e}`,
                        niveau < 0 ? niveau : niveau + 1,
                        mode === 'descendants' || niveau >= 0,
                        rang + 1,
                    );
                    const dx = rangee.g.length ? ecart(rangee, b, FRERE) : 0;
                    decaler(b, dx);
                    ancres.push({ x: dx, doute: doute(g.parents, e) });
                    fusionner(rangee, b);
                }
                const milieu = (ancres[0].x + ancres[ancres.length - 1].x) / 2;
                const dx = g.chute - milieu;
                decaler(rangee, dx);
                for (const a of ancres) a.x += dx;
                poses.push({ bloc: rangee, ancres, chute: g.chute });
            }
            // Plusieurs familles : on les écarte à parts égales.
            for (let i = 1; i < poses.length; i++) {
                const reunis: Bloc = { boites: [], traits: [], etiquettes: [], g: [], d: [] };
                for (let k = 0; k < i; k++) {
                    poses[k].bloc.g.forEach((v, r) => (reunis.g[r] = Math.min(reunis.g[r] ?? Infinity, v)));
                    poses[k].bloc.d.forEach((v, r) => (reunis.d[r] = Math.max(reunis.d[r] ?? -Infinity, v)));
                }
                const dx = Math.max(0, ecart(reunis, poses[i].bloc, FAMILLE));
                if (!dx) continue;
                for (let k = 0; k <= i; k++) {
                    const pousse = k === i ? dx / 2 : -dx / 2;
                    decaler(poses[k].bloc, pousse);
                    for (const a of poses[k].ancres) a.x += pousse;
                }
            }
            poses.forEach((p, i) => {
                const barre =
                    yDe(rang + 1) - (PAS_V - H) / 2 + (poses.length > 1 ? (i - (poses.length - 1) / 2) * 12 : 0);
                const seul = p.chute === 0;
                bloc.traits.push(
                    ...peigne(p.chute, yDe(rang) + (seul ? H : H / 2), barre, yDe(rang + 1), p.ancres, `${cle}/${i}`),
                );
                p.bloc.g.forEach((v, r) => (bloc.g[r + 1] = Math.min(bloc.g[r + 1] ?? Infinity, v)));
                p.bloc.d.forEach((v, r) => (bloc.d[r + 1] = Math.max(bloc.d[r + 1] ?? -Infinity, v)));
                bloc.boites.push(...p.bloc.boites);
                bloc.traits.push(...p.bloc.traits);
                bloc.etiquettes.push(...p.bloc.etiquettes);
            });
        }
        return bloc;
    }

    /* ---------- vers le haut : les ancêtres ---------- */

    const parentsOuverts = (cle: string) => {
        const gen = cle.length - 1;
        const defaut = mode === 'ancetres' ? gen < profondeur : mode === 'proches' ? gen < 2 : false;
        return ouvert('p', cle, defaut) || fratrieOuverte(cle);
    };
    const fratrieOuverte = (cle: string) => ouvert('f', cle, mode === 'proches' && cle === '^');

    // La lignée dont on montre les frères et sœurs, de chaque côté. La plus longue ouverte gagne.
    const lignees = { P: '^P', M: '^M' };
    for (const [c, v] of choix) {
        if (!v || !c.startsWith('f:^')) continue;
        const cle = c.slice(2);
        const cote = cle[1] as 'P' | 'M' | undefined;
        if (cote && cle.length > lignees[cote].length) lignees[cote] = cle;
    }
    const surLignee = (cle: string) => {
        if (cle === '^') return true;
        const l = lignees[cle[1] as 'P' | 'M'];
        if (cle.length <= l.length) return l.startsWith(cle);
        // Au-delà, la lignée continue par les hommes du côté du père et par les femmes du côté de la mère.
        return cle.startsWith(l) && cle.slice(l.length) === cle[1].repeat(cle.length - l.length);
    };
    /** Le parent vers l'extérieur, là où il y a la place pour ses frères et sœurs. */
    const dehors = (cle: string): 'P' | 'M' => {
        const p = `${cle}P`;
        const m = `${cle}M`;
        return surLignee(p) ? 'P' : surLignee(m) ? 'M' : (cle[1] as 'P' | 'M');
    };

    const parentsDe = (id: number): { P?: number; M?: number } => {
        const [a, b] = arbre.parents(id);
        if (a === undefined) return {};
        if (b === undefined) return arbre.p(a).sexe === 'F' ? { M: a } : { P: a };
        return { P: a, M: b };
    };

    interface Lignage {
        g: number[];
        d: number[];
        distance: number;
        gauche?: { cote: 'P' | 'M'; id: number; bloc: Lignage };
        droite?: { cote: 'P' | 'M'; id: number; bloc: Lignage };
    }

    /** La place que prennent les ancêtres d'une personne, sans les frères et sœurs. */
    function lignage(id: number, cle: string): Lignage {
        const base: Lignage = { g: [-L / 2], d: [L / 2], distance: 0 };
        const { P, M } = parentsDe(id);
        if (!parentsOuverts(cle) || (P === undefined && M === undefined)) return base;
        // Du côté gauche, le parent « dehors » est à gauche ; du côté droit, il est à droite.
        const versGauche = cle === '^' ? 'P' : cle[1] === 'P' ? dehors(cle) : dehors(cle) === 'P' ? 'M' : 'P';
        const versDroite = versGauche === 'P' ? 'M' : 'P';
        const ids = { P, M };
        const faire = (c: 'P' | 'M') => {
            const i = ids[c];
            return i === undefined ? undefined : { cote: c, id: i, bloc: lignage(i, cle + c) };
        };
        const gauche = faire(versGauche);
        const droite = faire(versDroite);
        if (gauche && droite) {
            let dist = L + COUPLE;
            droite.bloc.g.forEach((v, r) => {
                if (r > 0 && gauche.bloc.d[r] !== undefined) dist = Math.max(dist, gauche.bloc.d[r] + FAMILLE - v);
            });
            base.distance = dist;
        }
        for (const [x, dx] of [
            [gauche, droite ? -base.distance / 2 : 0],
            [droite, gauche ? base.distance / 2 : 0],
        ] as const) {
            x?.bloc.g.forEach((v, r) => (base.g[r + 1] = Math.min(base.g[r + 1] ?? Infinity, v + dx)));
            x?.bloc.d.forEach((v, r) => (base.d[r + 1] = Math.max(base.d[r + 1] ?? -Infinity, v + dx)));
        }
        base.gauche = gauche;
        base.droite = droite;
        return base;
    }

    /* ---------- l'assemblage ---------- */

    const dessin: Dessin = { boites: [], traits: [], etiquettes: [], cadre: { x: 0, y: 0, l: 0, h: 0 } };
    const gauche = new Map<number, number>();
    const droite = new Map<number, number>();
    const borner = (rang: number, g: number, d: number) => {
        gauche.set(rang, Math.min(gauche.get(rang) ?? Infinity, g));
        droite.set(rang, Math.max(droite.get(rang) ?? -Infinity, d));
    };
    const poser = (b: Bloc, rang: number) => {
        dessin.boites.push(...b.boites);
        dessin.traits.push(...b.traits);
        dessin.etiquettes.push(...b.etiquettes);
        b.g.forEach((v, r) => borner(rang + r, v, b.d[r]));
    };
    /** Pose un bloc contre le bord extérieur de tout ce qui est déjà là. Rend le décalage. */
    const contre = (b: Bloc, rang: number, sens: 1 | -1, marge: number): number => {
        let dx = sens < 0 ? Infinity : -Infinity;
        b.g.forEach((_, r) => {
            const bord = (sens < 0 ? gauche : droite).get(rang + r);
            if (bord === undefined) return;
            const m = r === 0 ? marge : FAMILLE;
            dx = sens < 0 ? Math.min(dx, bord - m - b.d[r]) : Math.max(dx, bord + m - b.g[r]);
        });
        if (!Number.isFinite(dx)) dx = 0;
        decaler(b, dx);
        poser(b, rang);
        return dx;
    };

    const poignees = (id: number, cle: string, sens: 1 | -1): Partial<Boite> => {
        const freres = arbre.fratrie(id).length;
        const parents = arbre.parents(id).length;
        return {
            haut: parents ? { cle: `p:${cle}`, ouvert: parentsOuverts(cle), nombre: parents } : undefined,
            cote: freres
                ? { cle: `f:${cle}`, ouvert: fratrieOuverte(cle) && surLignee(cle), nombre: freres, sens }
                : undefined,
        };
    };

    const ancetre = (id: number, cle: string, x: number, rang: number, sens: 1 | -1) => {
        dessin.boites.push({ cle, id, x, y: yDe(rang), rang, ...poignees(id, cle, sens) });
        borner(rang, x - L / 2, x + L / 2);
    };

    const relierCouple = (
        a: number,
        xa: number,
        b: number,
        xb: number,
        rang: number,
        cle: string,
        enfants: { x: number; id: number }[],
    ) => {
        const y = yDe(rang) + H / 2;
        const milieu = (xa + xb) / 2;
        const u = arbre.union(a, b);
        const douteux = (p: number) =>
            enfants.every((e) => arbre.liensParents(e.id).some((f) => f.parent === p && f.doute));
        const tousDouteux = douteux(a) && douteux(b);
        dessin.traits.push({
            cle: `${cle}~a`,
            d: `M${xa + L / 2} ${y} L${milieu} ${y}`,
            genre: 'couple',
            doute: !tousDouteux && douteux(a),
        });
        dessin.traits.push({
            cle: `${cle}~b`,
            d: `M${milieu} ${y} L${xb - L / 2} ${y}`,
            genre: 'couple',
            doute: !tousDouteux && douteux(b),
        });
        if (u?.annee) dessin.etiquettes.push({ x: milieu, y: y - 7, texte: String(u.annee) });
        dessin.traits.push(
            ...peigne(
                milieu,
                y,
                yDe(rang + 1) - (PAS_V - H) / 2,
                yDe(rang + 1),
                enfants.map((e) => ({ x: e.x, doute: doute([a, b], e.id) })),
                cle,
            ),
        );
    };
    const relierSeul = (a: number, xa: number, rang: number, cle: string, enfants: { x: number; id: number }[]) => {
        dessin.traits.push(
            ...peigne(
                xa,
                yDe(rang) + H,
                yDe(rang + 1) - (PAS_V - H) / 2,
                yDe(rang + 1),
                enfants.map((e) => ({ x: e.x, doute: doute([a], e.id) })),
                cle,
            ),
        );
    };

    /** Les ancêtres « en dedans » : pas de frères et sœurs, juste les parents au-dessus. */
    const monter = (id: number, cle: string, x: number, rang: number, sens: 1 | -1, l: Lignage) => {
        ancetre(id, cle, x, rang, sens);
        const { gauche: g, droite: d, distance } = l;
        if (g && d) {
            monter(g.id, cle + g.cote, x - distance / 2, rang - 1, sens, g.bloc);
            monter(d.id, cle + d.cote, x + distance / 2, rang - 1, sens, d.bloc);
            relierCouple(g.id, x - distance / 2, d.id, x + distance / 2, rang - 1, `${cle}^`, [{ x, id }]);
        } else if (g ?? d) {
            const s = (g ?? d)!;
            monter(s.id, cle + s.cote, x, rang - 1, sens, s.bloc);
            relierSeul(s.id, x, rang - 1, `${cle}^`, [{ x, id }]);
        }
    };

    /** La lignée « dehors » : les frères et sœurs vers l'extérieur, puis les parents, et ainsi de suite. */
    const longer = (id: number, cle: string, x: number, rang: number, sens: 1 | -1, l: Lignage) => {
        const avecFratrie = fratrieOuverte(cle) && surLignee(cle);
        const parents = arbre.parents(id);
        const enfants: { x: number; id: number }[] = [{ x, id }];
        const freres = arbre.fratrie(id);
        const entiers = freres.filter(
            (f) => parents.length === 0 || arbre.parents(f).length === 0 || arbre.parents(f).join() === parents.join(),
        );
        if (avecFratrie) {
            for (const f of [...entiers].reverse()) {
                const dx = contre(descente(f, `${cle}~${f}`, -1, false, rang), rang, sens, FRERE);
                enfants.push({ x: dx, id: f });
            }
        }
        if (!parents.length) {
            // Des frères et sœurs sans parents connus : une simple barre au-dessus d'eux.
            if (avecFratrie && enfants.length > 1) {
                const y = yDe(rang) - 20;
                const xs = enfants.map((e) => e.x);
                dessin.traits.push({
                    cle: `${cle}=`,
                    d: `M${Math.min(...xs)} ${y + 20} L${Math.min(...xs)} ${y} L${Math.max(...xs)} ${y} L${Math.max(...xs)} ${y + 20}`,
                    genre: 'enfants',
                });
                for (const e of xs.slice(1, -1))
                    dessin.traits.push({ cle: `${cle}=${e}`, d: `M${e} ${y} L${e} ${y + 20}`, genre: 'enfants' });
            }
            return;
        }
        if (!l.gauche && !l.droite) return;
        const xs = enfants.map((e) => e.x);
        const milieu = (Math.min(...xs) + Math.max(...xs)) / 2;
        monterParents(id, cle, milieu, rang, sens, l, enfants, avecFratrie);
    };

    const monterParents = (
        id: number,
        cle: string,
        milieu: number,
        rang: number,
        sens: 1 | -1,
        l: Lignage,
        enfants: { x: number; id: number }[],
        avecFratrie: boolean,
    ) => {
        const { gauche: g, droite: d, distance } = l;
        const externe = sens < 0 ? (g ?? d)! : (d ?? g)!;
        const interne = g && d ? (sens < 0 ? d : g) : undefined;
        const xe = interne ? milieu + (sens * distance) / 2 : milieu;
        if (interne) {
            const xi = milieu - (sens * distance) / 2;
            monter(interne.id, cle + interne.cote, xi, rang - 1, sens, interne.bloc);
            ancetre(externe.id, cle + externe.cote, xe, rang - 1, sens);
            const [a, b] = sens < 0 ? [externe, interne] : [interne, externe];
            relierCouple(a.id, Math.min(xe, xi), b.id, Math.max(xe, xi), rang - 1, `${cle}^`, enfants);
        } else {
            ancetre(externe.id, cle + externe.cote, xe, rang - 1, sens);
            relierSeul(externe.id, xe, rang - 1, `${cle}^`, enfants);
        }
        if (avecFratrie) autresUnions(externe.id, cle + externe.cote, xe, rang - 1, sens, interne?.id ?? null, id);
        longer(externe.id, cle + externe.cote, xe, rang - 1, sens, externe.bloc);
    };

    /** Les autres couples d'un ancêtre, avec les demi-frères et demi-sœurs. */
    const autresUnions = (
        id: number,
        cle: string,
        x: number,
        rang: number,
        sens: 1 | -1,
        sauf: number | null,
        enfant: number,
    ) => {
        const groupes: { conjoint: number | null; enfants: number[] }[] = arbre
            .conjoints(id)
            .filter((c) => c !== sauf)
            .map((c) => ({ conjoint: c, enfants: arbre.enfantsDe(id, c) }));
        if (sauf !== null) {
            const seuls = arbre.enfantsDe(id, null).filter((e) => e !== enfant);
            if (seuls.length) groupes.push({ conjoint: null, enfants: seuls });
        }
        let bord = x;
        for (const g of groupes) {
            const ancres: { x: number; id: number }[] = [];
            const ordre = sens < 0 ? [...g.enfants].reverse() : g.enfants;
            for (const e of ordre) {
                const dx = contre(
                    descente(e, `${cle}<${e}`, -1, false, rang + 1),
                    rang + 1,
                    sens,
                    ancres.length ? FRERE : FAMILLE,
                );
                ancres.push({ x: dx, id: e });
            }
            if (g.conjoint === null) {
                dessin.traits.push(
                    ...peigne(
                        x,
                        yDe(rang) + H,
                        yDe(rang + 1) - (PAS_V - H) / 2 + 12,
                        yDe(rang + 1),
                        ancres.map((a) => ({ x: a.x, doute: doute([id], a.id) })),
                        `${cle}<0`,
                    ),
                );
                continue;
            }
            const xs = ancres.map((a) => a.x);
            const mil = xs.length ? (Math.min(...xs) + Math.max(...xs)) / 2 : bord + (sens * (L + COUPLE)) / 2;
            // Le conjoint se place de l'autre côté de leurs enfants, sans revenir sur ce qui est posé.
            const limite = bord + sens * (L + COUPLE);
            const voulu = 2 * mil - x;
            const xc = sens < 0 ? Math.min(limite, voulu) : Math.max(limite, voulu);
            const b: Boite = { cle: `${cle}+${g.conjoint}`, id: g.conjoint, x: xc, y: yDe(rang), rang, conjoint: true };
            if (arbre.parents(g.conjoint).length || arbre.fratrie(g.conjoint).length) b.ailleurs = g.conjoint;
            dessin.boites.push(b);
            borner(rang, xc - L / 2, xc + L / 2);
            const y = yDe(rang) + H / 2;
            const depuis = bord - (-sens * L) / 2;
            dessin.traits.push({
                cle: `${cle}+${g.conjoint}~`,
                d: `M${depuis} ${y} L${xc - (sens * L) / 2} ${y}`,
                genre: 'couple',
            });
            const an = arbre.union(id, g.conjoint)?.annee;
            const chute = xc - (sens * (L + COUPLE)) / 2;
            if (an) dessin.etiquettes.push({ x: chute, y: y - 7, texte: String(an) });
            if (ancres.length) {
                dessin.traits.push(
                    ...peigne(
                        chute,
                        y,
                        yDe(rang + 1) - (PAS_V - H) / 2 + 12,
                        yDe(rang + 1),
                        ancres.map((a) => ({ x: a.x, doute: doute([id, g.conjoint!], a.id) })),
                        `${cle}<${g.conjoint}`,
                    ),
                );
            }
            bord = xc;
        }
    };

    // Le centre et ses frères et sœurs, par âge.
    const bloc = descente(centre, '^', 0, true, 0);
    const parents = arbre.parents(centre);
    const avecFratrie = fratrieOuverte('^');
    const freres = avecFratrie
        ? arbre
              .fratrie(centre)
              .filter((f) => !parents.length || !arbre.parents(f).length || arbre.parents(f).join() === parents.join())
        : [];
    const rangee: Bloc = { boites: [], traits: [], etiquettes: [], g: [], d: [] };
    const ancres: { x: number; id: number }[] = [];
    for (const id of arbre.parAge([centre, ...freres])) {
        const b = id === centre ? bloc : descente(id, `^~${id}`, -1, false, 0);
        const dx = rangee.g.length ? ecart(rangee, b, FRERE) : 0;
        decaler(b, dx);
        ancres.push({ x: dx, id });
        fusionner(rangee, b);
    }
    poser(rangee, 0);
    const l = lignage(centre, '^');
    const milieu = (ancres[0].x + ancres[ancres.length - 1].x) / 2;
    if (l.gauche && l.droite) {
        const xg = milieu - l.distance / 2;
        const xd = milieu + l.distance / 2;
        ancetre(l.gauche.id, '^P', xg, -1, -1);
        ancetre(l.droite.id, '^M', xd, -1, 1);
        relierCouple(l.gauche.id, xg, l.droite.id, xd, -1, '^^', ancres);
        if (avecFratrie) {
            autresUnions(l.gauche.id, '^P', xg, -1, -1, l.droite.id, centre);
            autresUnions(l.droite.id, '^M', xd, -1, 1, l.gauche.id, centre);
        }
        longer(l.gauche.id, '^P', xg, -1, -1, l.gauche.bloc);
        longer(l.droite.id, '^M', xd, -1, 1, l.droite.bloc);
    } else if (l.gauche ?? l.droite) {
        const s = (l.gauche ?? l.droite)!;
        const sens = s.cote === 'P' ? -1 : 1;
        ancetre(s.id, `^${s.cote}`, milieu, -1, sens);
        relierSeul(s.id, milieu, -1, '^^', ancres);
        if (avecFratrie) autresUnions(s.id, `^${s.cote}`, milieu, -1, sens, null, centre);
        longer(s.id, `^${s.cote}`, milieu, -1, sens, s.bloc);
    } else if (!parents.length && ancres.length > 1) {
        const y = -20;
        const xs = ancres.map((a) => a.x);
        dessin.traits.push({
            cle: '^=',
            d: `M${xs[0]} 0 L${xs[0]} ${y} L${xs[xs.length - 1]} ${y} L${xs[xs.length - 1]} 0`,
            genre: 'enfants',
        });
        for (const e of xs.slice(1, -1))
            dessin.traits.push({ cle: `^=${e}`, d: `M${e} ${y} L${e} 0`, genre: 'enfants' });
    }

    const moi = dessin.boites.find((b) => b.cle === '^');
    if (moi) {
        moi.centre = true;
        Object.assign(moi, poignees(centre, '^', -1));
        // Tout est dessiné par rapport à la personne au centre.
        const dx = -moi.x;
        decaler({ ...dessin, g: [], d: [] }, dx);
    }
    // Une même personne peut apparaître deux fois quand deux cousins se marient : on garde les deux cases.
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const b of dessin.boites) {
        x0 = Math.min(x0, b.x - L / 2);
        x1 = Math.max(x1, b.x + L / 2);
        y0 = Math.min(y0, b.y);
        y1 = Math.max(y1, b.y + H);
    }
    dessin.cadre = { x: x0, y: y0, l: x1 - x0, h: y1 - y0 };
    return dessin;
}

/** Ouvre ou ferme une poignée. Ouvrir une lignée de grands-oncles referme celle qui prendrait la même place. */
export function basculer(choix: ReadonlyMap<string, boolean>, poignee: Poignee): Map<string, boolean> {
    const suite = new Map(choix);
    if (!poignee.ouvert && poignee.cle.startsWith('f:^') && poignee.cle.length > 3) {
        const cle = poignee.cle.slice(2);
        for (const [c, v] of choix) {
            if (!v || !c.startsWith('f:^') || c.length <= 3) continue;
            const autre = c.slice(2);
            if (autre[1] === cle[1] && !cle.startsWith(autre) && !autre.startsWith(cle)) suite.delete(c);
        }
    }
    // Cacher les parents cache aussi les frères et sœurs, qui sont accrochés à eux.
    if (poignee.ouvert && poignee.cle.startsWith('p:')) suite.set(`f:${poignee.cle.slice(2)}`, false);
    suite.set(poignee.cle, !poignee.ouvert);
    return suite;
}
