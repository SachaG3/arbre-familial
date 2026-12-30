import clsx from 'clsx';
import { ArrowDown, ArrowUp, FileText } from 'lucide-react';
import { type ReactNode, useMemo, useState } from 'react';
import { Cadre } from '@/components/Cadre';
import { BoutonFiltres, Puces } from '@/components/Filtrer';
import { Portrait } from '@/components/Portrait';
import { Bouton, Vide } from '@/components/ui';
import { annees, nomComplet, sansAccents } from '@/lib/arbre';
import { chercher, commune } from '@/lib/filtres';
import { majuscule } from '@/lib/parente';
import { useSite } from '@/lib/site';
import type { Personne } from '@/lib/types';

type Tri = 'proche' | 'nom' | 'naissance' | 'mort' | 'lieu' | 'metier';

export default function Personnes() {
    const { arbre, garde, dire, liens, ouvrir, fiche, filtrer } = useSite();
    const [texte, setTexte] = useState('');
    const [tri, setTri] = useState<Tri>('proche');
    const [sens, setSens] = useState<1 | -1>(1);
    const [limite, setLimite] = useState(120);

    const liste = useMemo(() => {
        let l = garde ? arbre.liste.filter((p) => garde.has(p.id)) : arbre.liste;
        if (texte.trim()) {
            const ok = new Set(chercher(arbre, texte, 9999).map((p) => p.id));
            l = l.filter((p) => ok.has(p.id));
        }
        const cle = (p: Personne): string | number => {
            switch (tri) {
                case 'proche':
                    return liens.get(p.id)?.degre ?? 999;
                case 'nom':
                    return sansAccents(`${p.nom ?? 'zzz'} ${p.usuel}`);
                case 'naissance':
                    return p.naissance?.date ?? (p.naissance?.annee ? String(p.naissance.annee) : '9999');
                case 'mort':
                    return p.mort?.date ?? (p.mort?.annee ? String(p.mort.annee) : '9999');
                case 'lieu':
                    return sansAccents(commune(p.naissance?.lieu ?? p.mort?.lieu) || 'zzz');
                default:
                    return sansAccents(p.metier ?? 'zzz');
            }
        };
        return (
            [...l]
                .map((p) => ({
                    p,
                    k: cle(p),
                    vide: ['zzz', '9999', 999].includes(cle(p)) || String(cle(p)).startsWith('zzz'),
                }))
                // Ceux dont on ne sait rien restent toujours à la fin.
                .sort((a, b) =>
                    a.vide !== b.vide ? (a.vide ? 1 : -1) : (a.k < b.k ? -1 : a.k > b.k ? 1 : a.p.id - b.p.id) * sens,
                )
                .map((x) => x.p)
        );
    }, [arbre, garde, texte, tri, sens, liens]);

    const colonne = (c: Tri, nom: string, classe?: string) => (
        <th
            scope="col"
            className={clsx('px-3 font-normal', classe)}
            aria-sort={tri === c ? (sens > 0 ? 'ascending' : 'descending') : undefined}
        >
            <button
                type="button"
                className={clsx('inline-flex h-9 items-center gap-1 hover:text-texte', tri === c && 'text-texte')}
                onClick={() => (tri === c ? setSens(sens > 0 ? -1 : 1) : (setTri(c), setSens(1)))}
            >
                {nom}
                {tri === c && (sens > 0 ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}
            </button>
        </th>
    );
    return (
        <div className="flex h-full flex-col">
            <div className="flex flex-wrap items-center gap-2 py-3 pr-3 pl-[calc(12px+var(--retrait,0px))] md:pl-[calc(24px+var(--retrait,0px))]">
                <h1 className="mr-auto text-xl font-semibold">
                    Personnes <span className="ml-1 text-sm font-normal text-doux tabular-nums">{liste.length}</span>
                </h1>
                <input
                    className="champ h-9 max-w-64 min-w-32 flex-1 max-md:order-2 max-md:max-w-none max-md:min-w-0 max-md:basis-0"
                    placeholder="Prénom, lieu, métier, année…"
                    aria-label="Chercher dans la liste"
                    value={texte}
                    onChange={(e) => setTexte(e.target.value)}
                />
                <select
                    className="champ !w-auto md:hidden"
                    aria-label="Trier par"
                    value={`${tri}${sens > 0 ? '' : '-'}`}
                    onChange={(e) => {
                        setTri(e.target.value.replace('-', '') as Tri);
                        setSens(e.target.value.endsWith('-') ? -1 : 1);
                    }}
                >
                    <option value="proche">Les plus proches</option>
                    <option value="nom">Par nom</option>
                    <option value="naissance">Les plus anciens</option>
                    <option value="naissance-">Les plus récents</option>
                    <option value="lieu">Par lieu</option>
                    <option value="metier">Par métier</option>
                </select>
                <span className="order-1 basis-full md:hidden" />
                <span className="max-md:order-3">
                    <BoutonFiltres />
                </span>
                <div className="basis-full empty:hidden max-md:order-4">
                    <Puces />
                </div>
            </div>
            <div
                className="min-h-0 flex-1 overflow-auto"
                onScroll={(e) =>
                    e.currentTarget.scrollHeight - e.currentTarget.scrollTop < e.currentTarget.clientHeight + 600 &&
                    limite < liste.length &&
                    setLimite(limite + 120)
                }
            >
                {!liste.length ? (
                    <Vide titre="Personne ne correspond">
                        <Bouton petit className="mt-2" onClick={() => (filtrer(null), setTexte(''))}>
                            Effacer les filtres
                        </Bouton>
                    </Vide>
                ) : (
                    <table className="w-full table-fixed text-left text-sm md:table-auto">
                        <thead className="sticky top-0 z-10 bg-fond text-[13px] text-doux shadow-[inset_0_-1px_0_var(--bord)] max-md:hidden">
                            <tr>
                                {colonne('nom', 'Nom', 'md:pl-6')}
                                {colonne('proche', 'Lien')}
                                {colonne('naissance', 'Naissance')}
                                {colonne('mort', 'Mort')}
                                {colonne('lieu', 'Lieu', 'max-lg:hidden')}
                                {colonne('metier', 'Métier', 'max-xl:hidden')}
                                <th scope="col" className="w-14 px-3">
                                    <span className="sr-only">Documents</span>
                                </th>
                            </tr>
                        </thead>
                        <tbody>
                            {liste.slice(0, limite).map((p) => (
                                <tr
                                    key={p.id}
                                    onClick={() => ouvrir(p.id)}
                                    className={clsx(
                                        'cursor-pointer border-b border-bord/70 hover:bg-cote',
                                        fiche === p.id && 'bg-encre-pale hover:bg-encre-pale',
                                    )}
                                >
                                    <td className="px-3 py-2 max-md:py-3 md:pl-6">
                                        <button type="button" className="flex w-full items-center gap-2.5 text-left">
                                            <Portrait p={p} taille={28} />
                                            <span className="min-w-0">
                                                <span className="block truncate font-medium max-md:text-[15px]">
                                                    {nomComplet(p)}
                                                    {p.distinction && (
                                                        <span className="font-normal text-doux">
                                                            {' '}
                                                            ({p.distinction})
                                                        </span>
                                                    )}
                                                </span>
                                                <span className="block truncate text-[13px] text-doux md:hidden">
                                                    {[annees(p), dire(p.id)].filter(Boolean).join(', ')}
                                                </span>
                                            </span>
                                        </button>
                                    </td>
                                    <td className="max-w-60 truncate px-3 text-doux max-md:hidden">
                                        {majuscule(dire(p.id)) || 'Pas encore relié'}
                                    </td>
                                    <td className="px-3 whitespace-nowrap tabular-nums max-md:hidden">
                                        {p.naissance?.texte}
                                    </td>
                                    <td className="px-3 whitespace-nowrap tabular-nums max-md:hidden">
                                        {p.mort?.texte}
                                    </td>
                                    <td className="max-w-44 truncate px-3 max-lg:hidden">
                                        {commune(p.naissance?.lieu ?? p.mort?.lieu)}
                                    </td>
                                    <td className="max-w-56 truncate px-3 max-xl:hidden">{p.metier}</td>
                                    <td className="w-14 px-3 text-right text-doux">
                                        {p.docs ? (
                                            <span
                                                className="inline-flex items-center gap-1 text-[13px] tabular-nums"
                                                title={`${p.docs} document${p.docs > 1 ? 's' : ''}`}
                                            >
                                                {p.docs} <FileText size={13} />
                                            </span>
                                        ) : null}
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                )}
            </div>
        </div>
    );
}

Personnes.layout = (page: ReactNode) => <Cadre>{page}</Cadre>;
