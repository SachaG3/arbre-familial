import type { Arbre } from './arbre';
import { H, L } from './disposition';

/*
 * Tout l'arbre, déplié autour d'une personne, avec le même dessin que les autres vues.
 *
 * Au milieu, ses ancêtres au-dessus et ses descendants en dessous, serrés pour tenir à l'écran. Leurs frères et
 * sœurs se rangent sur les côtés avec leur famille : ceux du premier parent à gauche, ceux du second à droite.
 * Puis viennent les familles des conjoints. Chaque morceau prend la place libre la plus proche.
 */

const COUPLE = 46;
const FRERE = 18;
const FAMILLE = 34;
const ENTRE = 70;
const VOIE = 12;
const SAUT = 5;
const RAYON = 8;

export interface Lien {
    genre: 'enfant' | 'couple' | 'fratrie';
    /** Pour un enfant : ses parents, puis lui. */
    ids: number[];
    d: string;
    doute: boolean;
    g: number;
    dr: number;
    h: number;
    b: number;
}
export interface DessinTout {
    cases: { id: number; x: number; y: number }[];
    liens: Lien[];
    dates: { x: number; y: number; texte: string }[];
    cadre: { x: number; y: number; l: number; h: number };
}

export function disposerTout(arbre: Arbre, centre: number): DessinTout {
    return tracer(arbre, placer(arbre, centre));
}

/* ------------------------------------------------------------------ la place de chacun */

interface Place {
    /** La rangée : 0 pour la personne au centre, 1 pour ses parents, -1 pour ses enfants. */
    r: number;
    /** Le milieu de la case. */
    x: number;
}
type Bloc = Map<number, Place>;
type Bords = Map<number, [number, number]>;

function bords(b: Bloc): Bords {
    const m: Bords = new Map();
    for (const { r, x } of b.values()) {
        const q = m.get(r);
        if (!q) m.set(r, [x - L / 2, x + L / 2]);
        else {
            q[0] = Math.min(q[0], x - L / 2);
            q[1] = Math.max(q[1], x + L / 2);
        }
    }
    return m;
}

/** Met les blocs côte à côte, chacun contre le bord du précédent. */
function aligner(blocs: Bloc[]): Bloc {
    const tout: Bloc = new Map();
    const droite = new Map<number, number>();
    for (const b of blocs) {
        const bb = bords(b);
        const haut = Math.max(...bb.keys());
        let dx = droite.size ? -Infinity : 0;
        for (const [r, [g]] of bb) {
            const d = droite.get(r);
            if (d !== undefined) dx = Math.max(dx, d + (r === haut ? FRERE : FAMILLE) - g);
        }
        for (const [id, p] of b) tout.set(id, { r: p.r, x: p.x + dx });
        for (const [r, [, d]] of bb) droite.set(r, Math.max(droite.get(r) ?? -Infinity, d + dx));
    }
    return tout;
}

/** Les places déjà prises, rangée par rangée. */
class Plan {
    readonly gens: Bloc = new Map();
    private readonly pris = new Map<number, [number, number][]>();

    /** Pose un bloc le plus près possible de l'endroit voulu. `borne` l'oblige à rester d'un côté. */
    poser(b: Bloc, borne?: { sens: 1 | -1; r: number; x: number }) {
        if (!b.size) return;
        const bb = [...bords(b)];
        const essais = [0];
        for (const [r, [g, d]] of bb)
            for (const [pg, pd] of this.pris.get(r) ?? []) essais.push(pd + FAMILLE - g, pg - FAMILLE - d);
        if (borne) {
            const q = bb.find(([r]) => r === borne.r)?.[1];
            if (q) essais.push(borne.sens < 0 ? borne.x - q[1] : borne.x - q[0]);
        }
        const libre = (dx: number) =>
            bb.every(([r, [g, d]]) => {
                if (borne && r === borne.r && (borne.sens < 0 ? d + dx > borne.x + 0.5 : g + dx < borne.x - 0.5))
                    return false;
                return (this.pris.get(r) ?? []).every(
                    ([pg, pd]) => g + dx >= pd + FAMILLE - 0.5 || d + dx <= pg - FAMILLE + 0.5,
                );
            });
        const dx = essais.sort((p, q) => Math.abs(p) - Math.abs(q)).find(libre) ?? 0;
        this.fixer(b, dx);
    }

    fixer(b: Bloc, dx = 0) {
        for (const [id, p] of b) this.gens.set(id, { r: p.r, x: p.x + dx });
        for (const [r, [g, d]] of bords(b)) {
            const l = this.pris.get(r) ?? [];
            l.push([g + dx, d + dx]);
            l.sort((p, q) => p[0] - q[0]);
            // Un trou où aucune case ne tient compte comme pris.
            const net: [number, number][] = [];
            for (const q of l) {
                const avant = net[net.length - 1];
                if (avant && q[0] - avant[1] < L + 2 * FAMILLE) avant[1] = Math.max(avant[1], q[1]);
                else net.push([...q]);
            }
            this.pris.set(r, net);
        }
    }

    bord(r: number, sens: 1 | -1): number {
        const xs = [...this.gens.values()].filter((p) => p.r === r).map((p) => p.x);
        return xs.length ? (sens < 0 ? Math.min(...xs) - L / 2 : Math.max(...xs) + L / 2) : 0;
    }
}

function placer(arbre: Arbre, centre: number): Map<number, Place> {
    const vus = new Set<number>();
    const neufs = (l: number[]) => l.filter((x) => !vus.has(x));

    /** Des enfants côte à côte, chacun avec sa famille. */
    const fratrie = (ids: number[], r: number): Bloc => {
        const l = neufs(ids);
        for (const x of l) vus.add(x);
        return aligner(l.map((x) => famille(x, r)));
    };

    /** Une personne, ses conjoints et tous leurs descendants. */
    const famille = (id: number, r: number): Bloc => {
        vus.add(id);
        const conjoints = neufs(arbre.conjoints(id));
        for (const s of conjoints) vus.add(s);
        const rang = conjoints.length > 1 ? [conjoints[0], id, ...conjoints.slice(1)] : [id, ...conjoints];
        const enfants: number[] = [];
        const deja = new Set<number>();
        const seuls = arbre.enfantsDe(id, null);
        for (const s of rang) {
            const l = s === id ? seuls : [...arbre.enfantsDe(id, s), ...arbre.enfants(s)];
            for (const e of l)
                if (!deja.has(e)) {
                    deja.add(e);
                    enfants.push(e);
                }
        }
        for (const e of arbre.enfants(id)) if (!deja.has(e)) enfants.push(e);
        const dessous = fratrie(enfants, r - 1);
        const xs = enfants.flatMap((e) => (dessous.get(e) ? [dessous.get(e)!.x] : []));
        const milieu = xs.length ? (Math.min(...xs) + Math.max(...xs)) / 2 : 0;
        const pas = L + COUPLE;
        rang.forEach((x, i) => dessous.set(x, { r, x: milieu + (i - (rang.length - 1) / 2) * pas }));
        return dessous;
    };

    /** Tout ce qui tient à quelqu'un. `sans` : il est déjà posé ailleurs, on ne place que sa famille d'origine. */
    const autour = (moi: number, sans: boolean): Bloc => {
        const plan = new Plan();
        vus.add(moi);
        if (!sans) {
            const f = famille(moi, 0);
            plan.fixer(f, -f.get(moi)!.x);
        }

        // Les ancêtres, au plus serré : chaque couple cherche à rester au-dessus de son enfant.
        const etages: { id: number; cote: 1 | -1 | 0 }[][] = [[{ id: moi, cote: 0 }]];
        const ou = new Map<number, number>([[moi, 0]]);
        for (let r = 1; etages[r - 1].length; r++) {
            const couples: { ids: number[]; cible: number; cote: 1 | -1 | 0 }[] = [];
            for (const e of etages[r - 1]) {
                const ids = neufs(arbre.parents(e.id));
                for (const x of ids) vus.add(x);
                if (ids.length) couples.push({ ids, cible: ou.get(e.id)!, cote: e.cote });
            }
            const large = (c: (typeof couples)[number]) => c.ids.length * L + (c.ids.length - 1) * COUPLE;
            const tas: { l: typeof couples; somme: number; deca: number[]; x: number }[] = [];
            for (const c of couples) {
                tas.push({ l: [c], somme: c.cible, deca: [0], x: c.cible });
                while (tas.length > 1) {
                    const b = tas[tas.length - 1];
                    const a = tas[tas.length - 2];
                    const fin = a.x + a.deca[a.deca.length - 1] + large(a.l[a.l.length - 1]) / 2;
                    const debut = b.x - large(b.l[0]) / 2;
                    if (debut >= fin + FAMILLE - 0.01) break;
                    const saut =
                        a.deca[a.deca.length - 1] + large(a.l[a.l.length - 1]) / 2 + FAMILLE + large(b.l[0]) / 2;
                    a.deca.push(...b.deca.map((d) => d + saut));
                    a.l.push(...b.l);
                    a.somme += b.somme - saut * b.l.length;
                    a.x = a.somme / a.l.length;
                    tas.pop();
                }
            }
            const etage: (typeof etages)[number] = [];
            const bloc: Bloc = new Map();
            for (const t of tas)
                t.l.forEach((c, i) => {
                    const x = t.x + t.deca[i];
                    c.ids.forEach((id, k) => {
                        const ici = x + (k - (c.ids.length - 1) / 2) * (L + COUPLE);
                        ou.set(id, ici);
                        bloc.set(id, { r, x: ici });
                        etage.push({ id, cote: c.cote || (c.ids.length > 1 ? (k ? 1 : -1) : 0) });
                    });
                });
            if (bloc.size) plan.fixer(bloc);
            etages.push(etage);
        }

        // Leurs autres conjoints, leurs frères et sœurs, avec leur famille, du plus proche au plus lointain.
        etages.forEach((etage, r) => {
            for (const sens of [-1, 1] as const) {
                const l = etage.filter((e) => e.cote === sens || (!e.cote && sens === 1));
                for (const { id, cote } of sens < 0 ? l : l.reverse()) {
                    const borne = (s: 1 | -1, rang: number) => ({
                        sens: s,
                        r: rang,
                        x: plan.bord(rang, s) + s * (rang === 0 ? FRERE : FAMILLE),
                    });
                    const tous = neufs(arbre.fratrie(id));
                    const parents = arbre.parents(id);
                    const deux = (x: number) => parents.every((p) => arbre.parents(x).includes(p));
                    const pleins = tous.filter((x) => !parents.length || deux(x));
                    if (cote) plan.poser(pousser(fratrie(pleins, r), cote), borne(cote, r));
                    else {
                        // La personne au centre : les aînés à gauche, les plus jeunes à droite.
                        const age = arbre.parAge([id, ...pleins]);
                        const i = age.indexOf(id);
                        plan.poser(pousser(fratrie(age.slice(0, i), r), -1), borne(-1, r));
                        plan.poser(pousser(fratrie(age.slice(i + 1), r), 1), borne(1, r));
                    }
                    for (const p of parents) {
                        const s = cote || (parents.length > 1 && p === parents[1] ? 1 : -1);
                        const seuls = neufs(arbre.enfantsDe(p, null));
                        if (seuls.length) plan.poser(pousser(fratrie(seuls, r), s), borne(s, r));
                        for (const o of neufs(arbre.conjoints(p))) {
                            const rang = plan.gens.get(p)?.r ?? r + 1;
                            plan.poser(pousser(famille(o, rang), s), borne(s, rang));
                        }
                    }
                }
            }
        });

        // Les familles des conjoints, au plus près d'eux.
        const fait = new Set<number>([moi]);
        for (let tour = 0; tour < 400; tour++) {
            const [suivant] = [...plan.gens]
                .filter(([x]) => !fait.has(x))
                .sort((a, b) => Math.abs(a[1].r) - Math.abs(b[1].r) || Math.abs(a[1].x) - Math.abs(b[1].x));
            if (!suivant) break;
            const [x, p] = suivant;
            fait.add(x);
            const manque = neufs([
                ...arbre.parents(x),
                ...arbre.fratrie(x),
                ...arbre.enfants(x),
                ...arbre.conjoints(x),
            ]);
            if (!manque.length) continue;
            const b = autour(x, true);
            const la: Bloc = new Map();
            for (const [id, q] of b) {
                la.set(id, { r: q.r + p.r, x: q.x + p.x });
                fait.add(id);
            }
            plan.poser(la);
            // Un enfant ou un conjoint resté de côté.
            for (const e of neufs(arbre.enfants(x))) plan.poser(decale(famille(e, p.r - 1), p.x));
            for (const s of neufs(arbre.conjoints(x))) plan.poser(decale(famille(s, p.r), p.x));
        }
        return plan.gens;
    };

    const tout = new Plan();
    tout.fixer(autour(centre, false));
    // Ceux qui ne sont reliés à personne d'autre : à droite de tout le reste.
    for (const { id } of arbre.liste) {
        if (vus.has(id)) continue;
        const b = autour(id, false);
        const droite = Math.max(...[...tout.gens.values()].map((p) => p.x));
        const gauche = Math.min(...[...b.values()].map((p) => p.x));
        tout.fixer(b, droite - gauche + 2 * L);
    }
    return tout.gens;
}

function decale(b: Bloc, x: number): Bloc {
    const xs = [...b.values()].map((p) => p.x);
    const milieu = (Math.min(...xs) + Math.max(...xs)) / 2;
    return new Map([...b].map(([id, p]) => [id, { r: p.r, x: p.x - milieu + x }]));
}

/** Prépare un bloc à être posé d'un côté : son bord part de zéro. */
function pousser(b: Bloc, sens: 1 | -1): Bloc {
    if (!b.size) return b;
    const haut = Math.max(...[...b.values()].map((p) => p.r));
    const xs = [...b.values()].filter((p) => p.r === haut).map((p) => p.x);
    const dx = sens < 0 ? -Math.max(...xs) : -Math.min(...xs);
    return new Map([...b].map(([id, p]) => [id, { r: p.r, x: p.x + dx }]));
}

/* ------------------------------------------------------------------ les traits */

interface Tronc {
    f: number;
    /** Les traits debout qui touchent la barre, par le haut et par le bas. */
    haut: number[];
    bas: number[];
    g: number;
    d: number;
    droit: boolean;
}

/** Combien de fois deux familles se croisent quand la première a sa barre au-dessus. */
function croisements(a: Tronc, b: Tronc): number {
    let n = 0;
    if (!a.droit)
        for (const x of b.haut) {
            if (x > a.g + 1 && x < a.d - 1) n++;
            for (const z of a.bas) if (Math.abs(x - z) < 5) n += 6;
        }
    if (!b.droit) for (const x of a.bas) if (x > b.g + 1 && x < b.d - 1) n++;
    return n;
}

function ranger(l: Tronc[]): Tronc[] {
    const n = l.length;
    const prix = l.map((a) => l.map((b) => (a === b ? 0 : croisements(a, b))));
    let ordre = l.map((_, i) => i).sort((a, b) => l[a].d - l[a].g - (l[b].d - l[b].g) || a - b);
    for (let tour = 0; tour < 12; tour++) {
        let bouge = false;
        for (let k = 0; k < n; k++) {
            const sans = ordre.filter((x) => x !== k);
            let cout = sans.reduce((s, x) => s + prix[k][x], 0);
            const ici = ordre.indexOf(k);
            let mieux = { i: 0, cout };
            let actuel = ici === 0 ? cout : 0;
            for (let i = 0; i < sans.length; i++) {
                cout += prix[sans[i]][k] - prix[k][sans[i]];
                if (i + 1 === ici) actuel = cout;
                if (cout < mieux.cout) mieux = { i: i + 1, cout };
            }
            if (mieux.cout < actuel) {
                sans.splice(mieux.i, 0, k);
                ordre = sans;
                bouge = true;
            }
        }
        if (!bouge) break;
    }
    return ordre.map((i) => l[i]);
}

const r1 = (n: number) => Math.round(n * 10) / 10;

/** Une barre couchée, qui passe par-dessus les traits debout avec un petit pont. */
function couche(y: number, de: number, a: number, ponts: number[]): string {
    const sens = a > de ? 1 : -1;
    const l = ponts
        .filter((x) => (x - de) * sens > SAUT + 1 && (a - x) * sens > SAUT + 1)
        .sort((p, q) => (p - q) * sens);
    let d = '';
    let dernier = -Infinity * sens;
    for (const x of l) {
        if ((x - dernier) * sens < 2 * SAUT) continue;
        d += `H${r1(x - SAUT * sens)}A${SAUT} ${SAUT} 0 0 ${sens > 0 ? 1 : 0} ${r1(x + SAUT * sens)} ${r1(y)}`;
        dernier = x;
    }
    return `${d}H${r1(a)}`;
}

/** Descend, suit la barre, puis redescend : des coins arrondis, comme dans les autres vues. */
function coude(x0: number, y0: number, barre: number, x1: number, y1: number, ponts: number[]): string {
    const dx = x1 - x0;
    if (Math.abs(dx) < 0.5) return `M${r1(x0)} ${r1(y0)}V${r1(y1)}`;
    const s = Math.sign(dx);
    const r = Math.min(RAYON, Math.abs(dx) / 2);
    const h0 = Math.sign(barre - y0);
    const h1 = Math.sign(y1 - barre);
    return `M${r1(x0)} ${r1(y0)}V${r1(barre - h0 * r)}Q${r1(x0)} ${r1(barre)} ${r1(x0 + s * r)} ${r1(barre)}${couche(barre, x0 + s * r, x1 - s * r, ponts)}Q${r1(x1)} ${r1(barre)} ${r1(x1)} ${r1(barre + h1 * r)}V${r1(y1)}`;
}

function tracer(arbre: Arbre, gens: Map<number, Place>): DessinTout {
    const sommet = Math.max(...[...gens.values()].map((p) => p.r));
    const nl = sommet - Math.min(...[...gens.values()].map((p) => p.r)) + 2;
    // La première ligne reste vide : elle laisse passer le trait des frères et sœurs sans parents connus.
    const ligne = (id: number) => sommet - gens.get(id)!.r + 1;
    const X = (id: number) => gens.get(id)!.x;
    const lignes: number[][] = Array.from({ length: nl }, () => []);
    for (const id of gens.keys()) lignes[ligne(id)].push(id);
    for (const l of lignes) l.sort((a, b) => X(a) - X(b));
    const rang = new Map(lignes.flatMap((l) => l.map((id, i) => [id, i] as const)));
    const cleDe = (a: number, b: number) => (a < b ? `${a}+${b}` : `${b}+${a}`);

    // Les couples. Quand d'autres sont entre les deux, le trait passe sous la ligne.
    interface Couple {
        a: number;
        b: number;
        voie: number;
        voisins: boolean;
        l: number;
    }
    const couples = new Map<string, Couple>();
    for (const { id } of arbre.liste)
        for (const s of arbre.conjoints(id)) {
            const cle = cleDe(id, s);
            if (couples.has(cle) || !gens.has(s) || !gens.has(id)) continue;
            const avant = ligne(id) < ligne(s) || (ligne(id) === ligne(s) && X(id) <= X(s));
            const [a, b] = avant ? [id, s] : [s, id];
            const voisins = ligne(a) === ligne(b) && rang.get(b)! - rang.get(a)! === 1;
            couples.set(cle, { a, b, voie: -1, voisins, l: Math.max(ligne(a), ligne(b)) });
        }
    const loin = [...couples.values()].filter((c) => !c.voisins);
    loin.sort((p, q) => Math.abs(X(p.a) - X(p.b)) - Math.abs(X(q.a) - X(q.b)));
    const voies = lignes.map(() => 0);
    loin.forEach((c, i) => {
        const [g, d] = [Math.min(X(c.a), X(c.b)), Math.max(X(c.a), X(c.b))];
        let voie = 0;
        const gene = (q: Couple) =>
            q.l === c.l && q.voie === voie && Math.min(X(q.a), X(q.b)) < d + 12 && g < Math.max(X(q.a), X(q.b)) + 12;
        while (loin.slice(0, i).some(gene)) voie++;
        c.voie = voie;
        voies[c.l] = Math.max(voies[c.l], voie + 1);
    });

    // Les familles, puis les frères et sœurs dont on ne connaît pas les parents.
    const groupes = new Map<string, { parents: number[]; enfants: number[] }>();
    for (const { id } of arbre.liste) {
        const parents = arbre.parents(id).filter((x) => gens.has(x));
        if (!parents.length) continue;
        const cle = [...parents].sort((a, b) => a - b).join('+');
        const g = groupes.get(cle);
        if (g) g.enfants.push(id);
        else groupes.set(cle, { parents, enfants: [id] });
    }
    const familles = [...groupes.values()].map((g) => {
        const [a, b] = g.parents;
        const couple = b === undefined ? undefined : couples.get(cleDe(a, b));
        const l = Math.max(...g.parents.map(ligne));
        const meme = b !== undefined && ligne(a) === ligne(b);
        const depuis = meme ? null : g.parents.find((x) => ligne(x) === l)!;
        let x0 = depuis !== null ? X(depuis) : (X(a) + X(b)) / 2;
        const proche = g.enfants.map(X).sort((p, q) => Math.abs(p - x0) - Math.abs(q - x0))[0];
        if (Math.abs(proche - x0) <= 14) x0 = proche;
        return { ...g, l, x0, depuis, couple };
    });
    const vus = new Set<number>();
    for (const { id } of arbre.liste) {
        const isoles = arbre.fratrieSansParents(id).filter((x) => gens.has(x));
        if (vus.has(id) || !gens.has(id) || !isoles.length) continue;
        const groupe = [id];
        vus.add(id);
        for (const x of groupe)
            for (const f of arbre.fratrieSansParents(x))
                if (!vus.has(f) && gens.has(f)) {
                    vus.add(f);
                    groupe.push(f);
                }
        groupe.sort((p, q) => X(p) - X(q));
        if (groupe.length < 2) continue;
        const l = Math.min(...groupe.map(ligne)) - 1;
        familles.push({ parents: [], enfants: groupe, l, x0: X(groupe[0]), depuis: null, couple: undefined });
    }

    const etages = lignes.map((_, l) => {
        const troncs: Tronc[] = [];
        familles.forEach((f, i) => {
            if (f.l !== l) return;
            const bas = f.enfants.filter((e) => ligne(e) > l).map(X);
            const haut = f.enfants.filter((e) => ligne(e) <= l).map(X);
            const xs = [f.x0, ...bas, ...haut];
            const [g, d] = [Math.min(...xs), Math.max(...xs)];
            troncs.push({
                f: i,
                haut: f.parents.length ? [f.x0, ...haut] : haut,
                bas,
                g,
                d,
                droit: d - g < 0.5 && !haut.length,
            });
        });
        const niveaux = new Map<number, number>();
        const faits: { t: Tronc; n: number }[] = [];
        for (const t of ranger(troncs)) {
            if (t.droit) continue;
            let n = 0;
            for (const q of faits) if (q.t.g < t.d + 10 && t.g < q.t.d + 10) n = Math.max(n, q.n + 1);
            faits.push({ t, n });
            niveaux.set(t.f, n);
        }
        return { niveaux, nombre: Math.max(0, ...[...niveaux.values()].map((n) => n + 1)) };
    });

    const Y: number[] = [0];
    const marge = (l: number) => (voies[l] ? 14 + 12 * voies[l] : 0);
    for (let l = 0; l + 1 < nl; l++)
        Y.push(Y[l] + H + Math.max(ENTRE, marge(l) + 56 + VOIE * Math.max(0, etages[l].nombre - 1)));
    const y = (id: number) => Y[ligne(id)];
    const yCouple = (c: Couple) => Y[c.l] + H + 14 + 12 * c.voie;
    // Une seule barre est au milieu de l'espace ; plusieurs se répartissent autour.
    const barre = familles.map((f, i) => {
        const e = etages[f.l];
        const vide = (Y[f.l + 1] ?? Y[f.l] + H + ENTRE) - Y[f.l] - H - marge(f.l);
        const debut = marge(f.l) + (vide - VOIE * Math.max(0, e.nombre - 1)) / 2;
        return Y[f.l] + H + debut + VOIE * (e.niveaux.get(i) ?? 0);
    });
    const departs = familles.map((f) =>
        f.depuis !== null ? Y[f.l] + H : f.couple && !f.couple.voisins ? yCouple(f.couple) : Y[f.l] + H / 2,
    );

    // Les traits debout de chaque espace, pour savoir où faire un pont.
    const debout = lignes.map(() => [] as { x: number; de: number; a: number; f: number }[]);
    familles.forEach((f, i) => {
        const droit = !etages[f.l].niveaux.has(i);
        if (f.parents.length)
            debout[f.l].push({ x: f.x0, de: departs[i], a: droit ? (Y[f.l + 1] ?? barre[i]) : barre[i], f: i });
        if (!droit)
            for (const e of f.enfants) {
                const bout = ligne(e) > f.l ? y(e) : y(e) + H;
                debout[f.l].push({ x: X(e), de: Math.min(barre[i], bout), a: Math.max(barre[i], bout), f: i });
            }
    });
    const ponts = (l: number, h: number, sauf: number) =>
        debout[l].filter((k) => k.f !== sauf && k.de < h - 2 && k.a > h + 2).map((k) => k.x);

    const liens: Lien[] = [];
    familles.forEach((f, i) => {
        const p = ponts(f.l, barre[i], i);
        for (const e of f.enfants) {
            const bout = ligne(e) > f.l ? y(e) : y(e) + H;
            const seul = !f.parents.length;
            if (seul && e === f.enfants[0]) continue;
            const depart = seul ? y(f.enfants[0]) : departs[i];
            liens.push({
                genre: seul ? 'fratrie' : 'enfant',
                ids: seul ? [f.enfants[f.enfants.indexOf(e) - 1], e] : [...f.parents, e],
                d: coude(f.x0, depart, barre[i], X(e), bout, p),
                doute: arbre.liensParents(e).some((k) => k.doute && f.parents.includes(k.parent)),
                g: Math.min(f.x0, X(e)),
                dr: Math.max(f.x0, X(e)),
                h: Math.min(depart, barre[i], bout),
                b: Math.max(depart, barre[i], bout),
            });
        }
    });
    const dates: DessinTout['dates'] = [];
    for (const c of couples.values()) {
        const [xa, xb] = [X(c.a), X(c.b)];
        const annee = arbre.union(c.a, c.b)?.annee;
        const base = {
            genre: 'couple' as const,
            ids: [c.a, c.b],
            doute: false,
            g: Math.min(xa, xb),
            dr: Math.max(xa, xb),
        };
        if (c.voisins) {
            const h = y(c.a) + H / 2;
            liens.push({ ...base, d: `M${r1(xa + L / 2)} ${r1(h)}H${r1(xb - L / 2)}`, h, b: h });
            if (annee && xb - xa - L >= 34) dates.push({ x: (xa + xb) / 2, y: h - 7, texte: String(annee) });
        } else {
            const h = yCouple(c);
            const s = Math.sign(xb - xa) || 1;
            const [x1, x2] = [xa + s * 34, xb - s * 34];
            const [y1, y2] = [y(c.a) + H, y(c.b) + H];
            liens.push({
                ...base,
                d: coude(x1, y1, h, x2, y2, ponts(c.l, h, -1)),
                h: Math.min(y1, y2),
                b: h,
            });
        }
    }
    const cases = [...gens.keys()].map((id) => ({ id, x: X(id) - L / 2, y: y(id) }));
    const g = Math.min(...cases.map((c) => c.x));
    const h = Math.min(...cases.map((c) => c.y));
    return {
        cases,
        liens,
        dates,
        cadre: {
            x: g,
            y: h,
            l: Math.max(...cases.map((c) => c.x)) + L - g,
            h: Math.max(...cases.map((c) => c.y)) + H - h,
        },
    };
}
