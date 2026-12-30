import type { Arbre } from './arbre';

/** Un maillon : « femme », « oncle », « cousin germain »… */
interface Maillon {
    m: string;
    f: string;
    /** Le mot quand on ne connaît pas le genre : « cousin(e) germain(e) », « enfant ». Sans lui, on dit les deux. */
    n?: string;
    sexe?: 'M' | 'F';
}

export interface Parente {
    /** Générations à remonter, puis à redescendre. Seulement pour la famille de sang. */
    haut: number;
    bas: number;
    sang: boolean;
    doute: boolean;
    /** Le plus petit nombre de pas. */
    degre: number;
    /** Écart de génération : +1 pour les parents, -1 pour les enfants. */
    generation: number;
    maillons: Maillon[];
}

const COUPLE_MARIE: Omit<Maillon, 'sexe'> = { m: 'mari', f: 'femme', n: 'conjoint(e)' };
const COUPLE: Omit<Maillon, 'sexe'> = { m: 'compagnon', f: 'compagne', n: 'conjoint(e)' };

type Mots = [m: string, f: string, n?: string];

function arriere(n: number, ...mots: Mots): Mots {
    return mots.map((x) => x && (n > 3 ? `arrière-${x} (${n} fois)` : 'arrière-'.repeat(Math.max(0, n)) + x)) as Mots;
}

function sangMaillons(
    arbre: Arbre,
    id: number,
    haut: number,
    bas: number,
    demi: boolean,
    lignee: (n: number) => Maillon[],
): Maillon[] {
    const sexe = arbre.p(id).sexe;
    const un = (...[m, f, n]: Mots): Maillon[] => [{ m, f, n, sexe }];
    if (haut === 0 && bas === 0) return [];
    if (haut === 0) {
        if (bas === 1) return un('fils', 'fille', 'enfant');
        return un(...arriere(bas - 2, 'petit-fils', 'petite-fille', 'petit-enfant'));
    }
    if (bas === 0) {
        if (haut === 1) return un('père', 'mère', 'parent');
        if (haut > 5) {
            const ancetre = `ancêtre à la ${haut}e génération`;
            return un(ancetre, ancetre, ancetre);
        }
        return un(...arriere(haut - 2, 'grand-père', 'grand-mère', 'grand-parent'));
    }
    const d = demi ? 'demi-' : '';
    if (haut === 1) {
        if (bas === 1) return un(`${d}frère`, `${d}sœur`);
        if (bas === 2) return un('neveu', 'nièce');
        return un(...arriere(bas - 3, 'petit-neveu', 'petite-nièce'));
    }
    if (bas === 1) {
        if (haut === 2) return un('oncle', 'tante');
        if (haut > 5) return [...un('frère', 'sœur'), ...lignee(haut - 1)];
        return un(...arriere(haut - 3, 'grand-oncle', 'grand-tante'));
    }
    if (haut === bas) {
        return un(...cousin(haut));
    }
    // Pas la même génération : on passe par l'ancêtre qui est à la hauteur de cette personne.
    if (haut > bas) return [...sangMaillons(arbre, id, bas, bas, false, lignee), ...lignee(haut - bas)];
    return [
        ...un(
            ...(bas - haut === 1
                ? (['fils', 'fille', 'enfant'] as Mots)
                : arriere(bas - haut - 2, 'petit-fils', 'petite-fille', 'petit-enfant')),
        ),
        ...cousinInconnu(haut),
    ];
}

function cousin(n: number): Mots {
    if (n === 2) return ['cousin germain', 'cousine germaine', 'cousin(e) germain(e)'];
    if (n === 3) return ['petit-cousin', 'petite-cousine', 'petit(e)-cousin(e)'];
    return [`cousin au ${n * 2}e degré`, `cousine au ${n * 2}e degré`, `cousin(e) au ${n * 2}e degré`];
}

/** Le cousin par qui on passe n'est pas dans l'arbre : on ne sait pas si c'est un homme ou une femme. */
function cousinInconnu(n: number): Maillon[] {
    const [m, f, neutre] = cousin(n);
    return [{ m, f, n: neutre }];
}

/** Tous les liens de sang depuis une personne. */
function sang(arbre: Arbre, de: number): Map<number, Parente> {
    const trouves = new Map<number, Parente>();
    // Les ancêtres, avec le chemin pour y arriver.
    let etage: { id: number; chemin: number[]; doute: boolean }[] = [{ id: de, chemin: [de], doute: false }];
    const vus = new Set<number>([de]);
    for (let niveau = 0; etage.length && niveau < 40; niveau++) {
        const suivant: typeof etage = [];
        for (const a of etage) {
            const chemin = a.chemin;
            const lignee = (n: number): Maillon[] => {
                const anc = chemin[n];
                return anc === undefined || n === 0 ? [] : sangMaillons(arbre, anc, n, 0, false, () => []);
            };
            // Puis on redescend de chaque ancêtre, et de ses frères et sœurs quand leurs parents sont inconnus.
            const isoles = arbre
                .fratrieSansParents(a.id)
                .filter((s) => !arbre.parents(s).some((p) => arbre.parents(a.id).includes(p)));
            for (const [depart, haut, saut] of [[[a.id], niveau, 0] as const, [isoles, niveau + 1, 1] as const]) {
                let bas: number = saut;
                let couche: { id: number; doute: boolean }[] = depart.map((id) => ({ id, doute: a.doute }));
                const ici = new Set<number>();
                while (couche.length && bas < 40) {
                    const dessous: typeof couche = [];
                    for (const c of couche) {
                        if (ici.has(c.id)) continue;
                        ici.add(c.id);
                        const deja = trouves.get(c.id);
                        const degre = haut + bas;
                        if (deja && (deja.degre < degre || (deja.degre === degre && deja.haut <= haut))) {
                            // Déjà trouvé par un ancêtre plus proche : ses descendants aussi.
                            if (c.id !== a.id) continue;
                        } else {
                            const demi =
                                haut === 1 &&
                                bas >= 1 &&
                                arbre.demi(
                                    de,
                                    bas === 1 ? c.id : (arbre.parents(c.id).find((p) => ici.has(p)) ?? c.id),
                                );
                            // Le cousin est nommé par son vrai parent quand il y en a un.
                            let maillons = sangMaillons(arbre, c.id, haut, bas, demi, lignee);
                            if (bas > haut && haut >= 2) {
                                const cousin = remonter(arbre, c.id, bas - haut, ici);
                                if (cousin !== undefined && maillons.length > 1)
                                    maillons = [maillons[0], ...sangMaillons(arbre, cousin, haut, haut, false, lignee)];
                            }
                            trouves.set(c.id, {
                                haut,
                                bas,
                                sang: true,
                                doute: c.doute,
                                degre,
                                generation: haut - bas,
                                maillons,
                            });
                        }
                        for (const f of arbre.liensEnfants(c.id))
                            dessous.push({ id: f.enfant, doute: c.doute || !!f.doute });
                    }
                    couche = dessous;
                    bas++;
                }
            }
            for (const f of arbre.liensParents(a.id)) {
                if (vus.has(f.parent)) continue;
                vus.add(f.parent);
                suivant.push({ id: f.parent, chemin: [...chemin, f.parent], doute: a.doute || !!f.doute });
            }
        }
        etage = suivant;
    }
    return trouves;
}

function remonter(arbre: Arbre, id: number, n: number, dans: Set<number>): number | undefined {
    let ici: number | undefined = id;
    for (let i = 0; i < n && ici !== undefined; i++) ici = arbre.parents(ici).find((p) => dans.has(p));
    return ici;
}

/** Le lien de tout le monde avec une personne : la famille de sang, puis les conjoints et leur famille. */
export function parentes(arbre: Arbre, de: number): Map<number, Parente> {
    const tous = sang(arbre, de);
    let anneau = [...tous.keys()];
    for (let tour = 0; anneau.length && tour < 8; tour++) {
        const suivant: number[] = [];
        const conjoints: { s: number; b: number; degre: number }[] = [];
        for (const b of anneau) {
            for (const s of arbre.conjoints(b))
                if (!tous.has(s)) conjoints.push({ s, b, degre: (tous.get(b)?.degre ?? 0) + 1 });
        }
        conjoints.sort((x, y) => x.degre - y.degre);
        for (const { s, b, degre } of conjoints) {
            const base = tous.get(b);
            if (!base || tous.has(s)) continue;
            const marie = arbre.union(s, b)?.type === 'mariage';
            const lien: Maillon = { ...(marie ? COUPLE_MARIE : COUPLE), sexe: arbre.p(s).sexe };
            tous.set(s, { ...base, haut: -1, bas: -1, sang: false, degre, maillons: [lien, ...base.maillons] });
            suivant.push(s);
        }
        for (const { s } of conjoints) {
            const base = tous.get(s);
            if (!base || base.sang) continue;
            for (const [x, k] of sang(arbre, s)) {
                if (tous.has(x) || !k.maillons.length) continue;
                tous.set(x, {
                    haut: -1,
                    bas: -1,
                    sang: false,
                    doute: base.doute || k.doute,
                    degre: base.degre + k.degre,
                    generation: base.generation + k.generation,
                    maillons: [...k.maillons, ...base.maillons],
                });
                suivant.push(x);
            }
        }
        anneau = suivant;
    }
    return tous;
}

const VOYELLE = /^[aeiouyhàâäéèêëîïôöùûüœæ]/i;

function avecDe(mot: string): string {
    return VOYELLE.test(mot) ? `d’${mot}` : `de ${mot}`;
}

/** Le mot avec son petit mot devant. Quand on ne connaît pas le genre, on ne choisit pas : « ton/ta cousin(e) ». */
function dire(l: Maillon, avant: (mot: string, genre: 'M' | 'F' | null) => string): string {
    if (l.sexe) return avant(l.sexe === 'F' ? l.f : l.m, l.sexe);
    if (l.n) return avant(l.n, l.n.includes('(e)') ? null : 'M');
    return `${avant(l.m, 'M')} ou ${avant(l.f, 'F')}`;
}

const nom = (l: Maillon) => dire(l, (mot) => mot);

const articleDe = (l: Maillon) =>
    dire(l, (mot, genre) =>
        VOYELLE.test(mot) ? `de l’${mot}` : `${genre === 'F' ? 'de la' : genre === 'M' ? 'du' : 'du/de la'} ${mot}`,
    );

const deTon = (l: Maillon, de = '') =>
    dire(
        l,
        (mot, genre) => `${de}${genre === null ? 'ton/ta' : genre === 'F' && !VOYELLE.test(mot) ? 'ta' : 'ton'} ${mot}`,
    );

/** « ton arrière-grand-père », « femme de ton oncle », ou « oncle de Claude » vu depuis quelqu'un d'autre. */
export function direParente(k: Parente | undefined, vue: { moi: boolean; prenom: string }): string {
    if (!k) return '';
    if (!k.maillons.length) return vue.moi ? 'toi' : '';
    const [premier, ...reste] = k.maillons;
    if (vue.moi) {
        if (!reste.length) return deTon(premier);
        const dernier = reste[reste.length - 1];
        return [nom(premier), ...reste.slice(0, -1).map(articleDe), deTon(dernier, 'de ')].join(' ');
    }
    return [nom(premier), ...reste.map(articleDe), avecDe(vue.prenom)].join(' ');
}

export const majuscule = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/** Le chemin le plus court entre deux personnes, pour montrer « comment on est liés ». */
export function chemin(arbre: Arbre, de: number, vers: number): number[] {
    const avant = new Map<number, number | null>([[de, null]]);
    let file = [de];
    while (file.length && !avant.has(vers)) {
        const suite: number[] = [];
        for (const id of file) {
            const voisins = [
                ...arbre.parents(id),
                ...arbre.enfants(id),
                ...arbre.conjoints(id),
                ...(arbre.parents(id).length ? [] : arbre.fratrie(id)),
            ];
            for (const v of voisins) {
                if (avant.has(v)) continue;
                avant.set(v, id);
                suite.push(v);
            }
        }
        file = suite;
    }
    if (!avant.has(vers)) return [];
    const retour: number[] = [];
    for (let i: number | null | undefined = vers; i !== null && i !== undefined; i = avant.get(i)) retour.push(i);
    return retour.reverse();
}
