import type { Arbre } from './arbre';
import { sansAccents } from './arbre';
import type { Parente } from './parente';
import type { Personne } from './types';

export type Manque = 'naissance' | 'mort' | 'parents' | 'metier' | 'nom';
export type Lien = 'ancetres' | 'descendants' | 'sang' | 'alliance';

export interface Filtres {
    branches: number[];
    lien?: Lien;
    /** Nombre de pas au plus depuis la personne de départ. */
    proche?: number;
    generations: number[];
    vie?: 'vivant' | 'mort';
    de?: number;
    a?: number;
    lieu?: string;
    metier?: string;
    documents?: 'avec' | 'sans' | 'photo';
    confirmer?: boolean;
    manque?: Manque;
    ajouts?: 'famille' | 'mois';
}

export const AUCUN: Filtres = { branches: [], generations: [] };

export const NOMS_MANQUE: Record<Manque, string> = {
    naissance: 'la naissance',
    mort: 'la mort',
    parents: 'les parents',
    metier: 'le métier',
    nom: 'le nom de famille',
};
export const NOMS_LIEN: Record<Lien, string> = {
    ancetres: 'Ses ancêtres',
    descendants: 'Ses descendants',
    sang: 'Famille de sang',
    alliance: 'Par alliance',
};

export function nommerGeneration(g: number): string {
    if (g === 0) return 'Même génération';
    const noms: Record<number, string> = {
        1: 'Parents, oncles',
        2: 'Grands-parents',
        3: 'Arrière-grands-parents',
        [-1]: 'Enfants, neveux',
        [-2]: 'Petits-enfants',
    };
    return noms[g] ?? (g > 0 ? `${g} générations avant` : `${-g} générations après`);
}

/** « 12 mars 1912, Saint-Junien (Haute-Vienne) » → « Saint-Junien » */
export function commune(lieu?: string | null): string {
    return (lieu ?? '')
        .replace(/\(.*?\)/g, '')
        .replace(/^.*,\s*/, '')
        .replace(/\s+\d+e(r)?$/, '')
        .trim();
}

export function lieuxDe(arbre: Arbre): { nom: string; n: number }[] {
    const m = new Map<string, number>();
    for (const p of arbre.liste)
        for (const l of new Set([commune(p.naissance?.lieu), commune(p.mort?.lieu)]))
            if (l) m.set(l, (m.get(l) ?? 0) + 1);
    return [...m].map(([nom, n]) => ({ nom, n })).sort((a, b) => b.n - a.n || a.nom.localeCompare(b.nom));
}

export function metiersDe(arbre: Arbre): { nom: string; n: number }[] {
    const m = new Map<string, number>();
    for (const p of arbre.liste) {
        const mots = new Set(
            (p.metier ?? '')
                .replace(/\(.*?\)/g, '')
                .split(/,|\bpuis\b|\bet\b/)
                .map((x) => x.trim().replace(/^(.)/, (c) => c.toUpperCase()))
                .filter((x) => x.length > 2 && x !== 'Enfant' && !x.startsWith('Sans prof')),
        );
        for (const x of mots) m.set(x, (m.get(x) ?? 0) + 1);
    }
    return [...m].map(([nom, n]) => ({ nom, n })).sort((a, b) => b.n - a.n || a.nom.localeCompare(b.nom));
}

export function actifs(f: Filtres): number {
    return Object.entries(f).filter(([, v]) => (Array.isArray(v) ? v.length : v !== undefined && v !== false)).length;
}

export function passe(arbre: Arbre, f: Filtres, liens: Map<number, Parente>): (p: Personne) => boolean {
    const lieu = f.lieu && sansAccents(f.lieu);
    const metier = f.metier && sansAccents(f.metier);
    const mois = Date.now() - 31 * 86400_000;
    return (p) => {
        if (f.branches.length && !f.branches.includes(p.branche ?? -1)) return false;
        const k = liens.get(p.id);
        if (f.lien === 'ancetres' && !(k?.sang && k.bas === 0 && k.haut > 0)) return false;
        if (f.lien === 'descendants' && !(k?.sang && k.haut === 0 && k.bas > 0)) return false;
        if (f.lien === 'sang' && !k?.sang) return false;
        if (f.lien === 'alliance' && (!k || k.sang)) return false;
        if (f.proche !== undefined && !(k && k.degre <= f.proche)) return false;
        if (f.generations.length && !(k && f.generations.includes(k.generation))) return false;
        if (f.vie === 'vivant' && p.vie !== 'vivant') return false;
        if (f.vie === 'mort' && p.vie !== 'mort') return false;
        if (f.de !== undefined || f.a !== undefined) {
            // A vécu pendant cette période.
            const n = p.naissance?.annee ?? (p.mort?.annee ? p.mort.annee - 90 : undefined);
            if (n === undefined || n === null) return false;
            const m =
                p.vie === 'vivant'
                    ? 9999
                    : p.mort?.annee && p.mort.precision !== 'apres'
                      ? p.mort.annee
                      : Math.max(p.mort?.annee ?? 0, n + 60);
            if (f.a !== undefined && n > f.a) return false;
            if (f.de !== undefined && m < f.de) return false;
        }
        if (lieu && ![p.naissance?.lieu, p.mort?.lieu].some((l) => l && sansAccents(l).includes(lieu))) return false;
        if (metier && !(p.metier && sansAccents(p.metier).includes(metier))) return false;
        if (f.documents === 'avec' && !p.docs) return false;
        if (f.documents === 'sans' && p.docs) return false;
        if (f.documents === 'photo' && !p.photo) return false;
        if (f.confirmer && !arbre.aConfirmer(p.id)) return false;
        if (f.manque) {
            if (p.masque && f.manque !== 'parents' && f.manque !== 'nom') return false;
            if (f.manque === 'naissance' && p.naissance?.annee) return false;
            if (f.manque === 'mort' && (p.vie !== 'mort' || (p.mort?.annee && p.mort.precision !== 'apres')))
                return false;
            if (f.manque === 'parents' && arbre.parents(p.id).length === 2) return false;
            if (f.manque === 'metier' && p.metier) return false;
            if (f.manque === 'nom' && p.nom) return false;
        }
        if (f.ajouts === 'famille' && !p.ajoutePar) return false;
        if (f.ajouts === 'mois' && !(p.ajouteLe && new Date(p.ajouteLe).getTime() > mois)) return false;
        return true;
    };
}

/** Cherche dans les prénoms, noms, lieux, métiers et années. Les mots peuvent être dans n'importe quel ordre. */
export function chercher(arbre: Arbre, texte: string, limite = 12): Personne[] {
    const mots = sansAccents(texte)
        .split(/[^a-z0-9]+/)
        .filter(Boolean);
    if (!mots.length) return [];
    const notes: { p: Personne; note: number }[] = [];
    for (const p of arbre.liste) {
        const nom = sansAccents([p.usuel, p.nom, p.nomUsage, p.prenoms, p.autreNom].filter(Boolean).join(' '));
        const reste = sansAccents(
            [p.metier, p.naissance?.lieu, p.mort?.lieu, p.naissance?.annee, p.mort?.annee, p.distinction]
                .filter(Boolean)
                .join(' '),
        );
        const usuel = sansAccents(p.usuel);
        let note = 0;
        for (const m of mots) {
            const parties = nom.split(/[^a-z0-9]+/);
            if (usuel === m || sansAccents(p.nom ?? '') === m) note += 10;
            else if (parties.some((x) => x.startsWith(m))) note += 6;
            else if (nom.includes(m)) note += 3;
            else if (reste.split(/[^a-z0-9]+/).some((x) => x.startsWith(m))) note += 2;
            else {
                note = -1;
                break;
            }
        }
        if (note > 0) notes.push({ p, note });
    }
    return notes
        .sort((a, b) => b.note - a.note || (b.p.naissance?.annee ?? 3000) - (a.p.naissance?.annee ?? 3000))
        .slice(0, limite)
        .map((x) => x.p);
}
