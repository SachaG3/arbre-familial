import type { Branche, Donnees, Filiation, Personne, Quand, Union } from './types';

function rangerDans<T>(m: Map<number, T[]>, cle: number, valeur: T) {
    const liste = m.get(cle);
    if (liste) liste.push(valeur);
    else m.set(cle, [valeur]);
}

/** L'arbre en mémoire, avec tous les index utiles pour dessiner, chercher et filtrer. */
export class Arbre {
    readonly personnes = new Map<number, Personne>();
    readonly branches = new Map<number, Branche>();
    readonly liste: Personne[];
    readonly listeBranches: Branche[];
    private readonly versParents = new Map<number, Filiation[]>();
    private readonly versEnfants = new Map<number, Filiation[]>();
    private readonly versUnions = new Map<number, Union[]>();
    private readonly versFratries = new Map<number, number[]>();

    constructor(readonly donnees: Donnees) {
        this.liste = donnees.personnes;
        this.listeBranches = donnees.branches;
        for (const p of donnees.personnes) this.personnes.set(p.id, p);
        for (const b of donnees.branches) this.branches.set(b.id, b);
        for (const f of donnees.filiations) {
            rangerDans(this.versParents, f.enfant, f);
            rangerDans(this.versEnfants, f.parent, f);
        }
        for (const u of donnees.unions) {
            rangerDans(this.versUnions, u.a, u);
            rangerDans(this.versUnions, u.b, u);
        }
        for (const f of donnees.fratries) {
            rangerDans(this.versFratries, f.a, f.b);
            rangerDans(this.versFratries, f.b, f.a);
        }
    }

    p(id: number): Personne {
        const p = this.personnes.get(id);
        if (!p) throw new Error(`Personne ${id} introuvable`);
        return p;
    }

    liensParents(id: number): Filiation[] {
        return this.versParents.get(id) ?? [];
    }

    liensEnfants(id: number): Filiation[] {
        return this.versEnfants.get(id) ?? [];
    }

    /** Les deux parents de naissance au plus ; à défaut, les parents adoptifs. Le père d'abord. */
    parents(id: number): number[] {
        const liens = this.liensParents(id);
        const naissance = liens.filter((f) => !f.adoption);
        const ids = [...new Set((naissance.length ? naissance : liens).map((f) => f.parent))].slice(0, 2);
        return ids.sort((a, b) => this.ordreSexe(a) - this.ordreSexe(b) || a - b);
    }

    private ordreSexe(id: number) {
        const s = this.p(id).sexe;
        return s === 'M' ? 0 : s === 'F' ? 2 : 1;
    }

    unions(id: number): Union[] {
        return this.versUnions.get(id) ?? [];
    }

    union(a: number, b: number): Union | undefined {
        return this.unions(a).find((u) => u.a === b || u.b === b);
    }

    /** Conjoints et co-parents, dans l'ordre des mariages puis des enfants. */
    conjoints(id: number): number[] {
        const dates = new Map<number, number>();
        for (const u of this.unions(id)) dates.set(u.a === id ? u.b : u.a, u.annee ?? Infinity);
        for (const e of this.enfants(id)) {
            for (const autre of this.parents(e)) {
                if (autre === id) continue;
                const an = this.annee(e) ?? Infinity;
                dates.set(autre, Math.min(dates.get(autre) ?? Infinity, an));
            }
        }
        return [...dates.entries()].sort((x, y) => (x[1] === y[1] ? 0 : x[1] - y[1])).map(([x]) => x);
    }

    enfants(id: number): number[] {
        return this.parAge([...new Set(this.liensEnfants(id).map((f) => f.enfant))]);
    }

    enfantsDe(a: number, b: number | null): number[] {
        return this.enfants(a).filter((e) => {
            const autre = this.parents(e).find((p) => p !== a) ?? null;
            return autre === b;
        });
    }

    /** Frères et sœurs notés sans leurs parents. */
    fratrieSansParents(id: number): number[] {
        return this.versFratries.get(id) ?? [];
    }

    /** Frères, sœurs, demi-frères et demi-sœurs. */
    fratrie(id: number): number[] {
        const s = new Set<number>(this.versFratries.get(id) ?? []);
        for (const p of this.parents(id)) for (const e of this.enfants(p)) s.add(e);
        s.delete(id);
        return this.parAge([...s]);
    }

    demi(a: number, b: number): boolean {
        const pa = this.parents(a);
        const pb = this.parents(b);
        const communs = pa.filter((p) => pb.includes(p));
        return communs.length === 1 && (pa.length === 2 || pb.length === 2);
    }

    annee(id: number): number | undefined {
        return this.p(id).naissance?.annee ?? undefined;
    }

    parAge(ids: number[]): number[] {
        const cle = (id: number) => {
            const n = this.p(id).naissance;
            return n?.date ?? (n?.annee ? `${n.annee}-99` : '9999');
        };
        return ids.sort((a, b) => cle(a).localeCompare(cle(b)) || a - b);
    }

    couleur(branche?: number): string {
        const i = this.listeBranches.findIndex((b) => b.id === branche);
        return i < 0 ? 'var(--color-doux)' : `var(--b${(i % 12) + 1})`;
    }

    /** Un lien de parenté pas encore prouvé touche cette personne. */
    aConfirmer(id: number): boolean {
        return this.liensParents(id).some((f) => f.doute) || this.liensEnfants(id).some((f) => f.doute);
    }
}

export const nomComplet = (p: Personne) => [p.usuel, p.nom].filter(Boolean).join(' ');

/** « 1912 – 1990 », « né vers 1850 », « mort en 1862 »… */
export function annees(p: Personne): string {
    const f = p.sexe === 'F';
    const n = p.naissance;
    const m = p.mort;
    const sur = (q: Quand, vers: string, avant: string, apres: string) =>
        q.precision === 'vers' || q.precision === 'entre'
            ? vers
            : q.precision === 'avant'
              ? avant
              : q.precision === 'apres'
                ? apres
                : '';
    const court = (q: Quand) => sur(q, 'v. ', 'av. ', 'ap. ') + q.annee;
    const long = (q: Quand) => (sur(q, 'vers ', 'avant ', 'après ') || 'en ') + q.annee;
    const fin = m?.annee && m.precision !== 'apres' ? m : undefined;
    if (n?.annee && fin) return `${court(n)} – ${court(fin)}`;
    if (n?.annee) return `${f ? 'née' : p.sexe === 'M' ? 'né' : 'né(e)'} ${long(n)}`;
    if (fin) return `${f ? 'morte' : p.sexe === 'M' ? 'mort' : 'mort(e)'} ${long(fin)}`;
    return '';
}

export function sansAccents(t: string): string {
    return t
        .toLowerCase()
        .replace(/œ/g, 'oe')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');
}
