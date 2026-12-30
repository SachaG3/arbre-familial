import { type ReactNode, useCallback, useMemo, useState } from 'react';
import { FilePlus } from 'lucide-react';
import { Cadre } from '@/components/Cadre';
import { Bouton, Vide } from '@/components/ui';
import { TYPES, VignetteDocument, Visionneuse } from '@/components/Visionneuse';
import { nomComplet, sansAccents } from '@/lib/arbre';
import { useSite } from '@/lib/site';
import type { Document } from '@/lib/types';

export default function Documents({ documents }: { documents: Document[] }) {
    const { arbre, editer, filtres, filtrer } = useSite();
    const [texte, setTexte] = useState('');
    const [type, setType] = useState('');
    const [vue, setVue] = useState<number | null>(null);
    const [limite, setLimite] = useState(60);
    const branche = filtres.branches[0];
    const liste = useMemo(() => {
        const mots = sansAccents(texte).split(/\s+/).filter(Boolean);
        return documents.filter((d) => {
            if (type && d.type !== type) return false;
            if (
                branche &&
                d.branche !== branche &&
                !d.personnes.some((p) => arbre.personnes.get(p)?.branche === branche)
            )
                return false;
            if (!mots.length) return true;
            const t = sansAccents(
                [
                    d.titre,
                    d.sousTitre,
                    d.description,
                    d.source,
                    d.numero,
                    ...d.personnes.map((p) => (arbre.personnes.has(p) ? nomComplet(arbre.p(p)) : '')),
                ].join(' '),
            );
            return mots.every((m) => t.includes(m));
        });
    }, [documents, texte, type, branche, arbre]);
    const presents = useMemo(() => new Set(documents.map((d) => d.type)), [documents]);
    const fermer = useCallback(() => setVue(null), []);
    return (
        <div className="flex h-full flex-col">
            <div className="flex flex-wrap items-center gap-2 py-3 pr-3 pl-[calc(12px+var(--retrait,0px))] md:pr-6 md:pl-[calc(24px+var(--retrait,0px))]">
                <h1 className="mr-auto text-xl font-semibold">
                    Documents <span className="ml-1 text-sm font-normal text-doux tabular-nums">{liste.length}</span>
                </h1>
                <input
                    className="champ h-9 max-w-64 min-w-32 flex-1 max-md:order-1 max-md:max-w-none max-md:basis-full"
                    placeholder="Titre, personne, source…"
                    aria-label="Chercher un document"
                    value={texte}
                    onChange={(e) => setTexte(e.target.value)}
                />
                <select
                    className="champ h-9 w-auto max-md:order-2 max-md:min-w-0 max-md:flex-1"
                    aria-label="Type"
                    value={type}
                    onChange={(e) => setType(e.target.value)}
                >
                    <option value="">Tous les types</option>
                    {Object.entries(TYPES)
                        .filter(([v]) => presents.has(v))
                        .map(([v, n]) => (
                            <option key={v} value={v}>
                                {n}
                            </option>
                        ))}
                </select>
                <select
                    className="champ h-9 w-auto max-md:order-2 max-md:min-w-0 max-md:flex-1"
                    aria-label="Branche"
                    value={branche ?? ''}
                    onChange={(e) => filtrer({ branches: e.target.value ? [Number(e.target.value)] : [] })}
                >
                    <option value="">Toutes les branches</option>
                    {arbre.listeBranches.map((b) => (
                        <option key={b.id} value={b.id}>
                            {b.nom}
                        </option>
                    ))}
                </select>
                <Bouton allure="plein" onClick={() => editer({ quoi: 'document', personnes: [] })}>
                    <FilePlus size={15} /> Ajouter
                </Bouton>
            </div>
            <div
                className="min-h-0 flex-1 overflow-y-auto px-3 pb-10 md:px-6"
                onScroll={(e) =>
                    e.currentTarget.scrollHeight - e.currentTarget.scrollTop < e.currentTarget.clientHeight + 800 &&
                    limite < liste.length &&
                    setLimite(limite + 60)
                }
            >
                {liste.length ? (
                    <ul className="grid grid-cols-2 gap-x-3 gap-y-5 pt-2 sm:grid-cols-3 lg:grid-cols-[repeat(auto-fill,minmax(190px,1fr))]">
                        {liste.slice(0, limite).map((d, i) => (
                            <li key={d.id}>
                                <VignetteDocument d={d} haute onClick={() => setVue(i)} />
                            </li>
                        ))}
                    </ul>
                ) : (
                    <Vide titre="Aucun document ici">Change les filtres, ou ajoute une photo de famille.</Vide>
                )}
            </div>
            {vue !== null && <Visionneuse documents={liste} depart={vue} onClose={fermer} />}
        </div>
    );
}

Documents.layout = (page: ReactNode) => <Cadre>{page}</Cadre>;
