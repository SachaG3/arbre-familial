import clsx from 'clsx';
import { Search } from 'lucide-react';
import { type KeyboardEvent, useMemo, useState } from 'react';
import { annees, nomComplet } from '@/lib/arbre';
import { chercher } from '@/lib/filtres';
import { majuscule } from '@/lib/parente';
import { useSite } from '@/lib/site';
import type { Personne } from '@/lib/types';
import { Portrait } from './Portrait';

/** Un champ qui cherche dans l'arbre pendant qu'on tape. */
export function ChoisirPersonne({
    onChoix,
    sauf,
    placeholder = 'Un prénom, un nom, un lieu…',
    premier,
    pied,
    proposees,
    titreProposees = 'Vues il y a peu',
}: {
    onChoix: (p: Personne) => void;
    sauf?: (p: Personne) => boolean;
    placeholder?: string;
    premier?: boolean;
    pied?: (texte: string) => React.ReactNode;
    proposees?: Personne[];
    titreProposees?: string;
}) {
    const { arbre, dire } = useSite();
    const [texte, setTexte] = useState('');
    const [rang, setRang] = useState(0);
    const resultats = useMemo(
        () =>
            texte.trim()
                ? chercher(arbre, texte, 30)
                      .filter((p) => !sauf?.(p))
                      .slice(0, 10)
                : (proposees ?? []).slice(0, 8),
        [arbre, texte, sauf, proposees],
    );
    const touche = (e: KeyboardEvent) => {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            setRang((r) =>
                resultats.length ? (r + (e.key === 'ArrowDown' ? 1 : resultats.length - 1)) % resultats.length : 0,
            );
        } else if (e.key === 'Enter' && resultats[rang]) {
            e.preventDefault();
            onChoix(resultats[rang]);
        }
    };
    return (
        <div>
            <div className="flex items-center gap-2.5 border-b border-bord px-4">
                <Search size={16} className="shrink-0 text-doux" />
                <input
                    data-premier={premier || undefined}
                    value={texte}
                    onChange={(e) => {
                        setTexte(e.target.value);
                        setRang(0);
                    }}
                    onKeyDown={touche}
                    placeholder={placeholder}
                    aria-label={placeholder}
                    autoComplete="off"
                    className="h-12 w-full bg-transparent text-[15px] outline-none placeholder:text-doux"
                />
            </div>
            <ul className="p-1.5">
                {!texte.trim() && !!proposees?.length && (
                    <li className="px-2.5 pt-1.5 pb-1 text-[13px] text-doux">{titreProposees}</li>
                )}
                {resultats.map((p, i) => (
                    <li key={p.id}>
                        <button
                            type="button"
                            onClick={() => onChoix(p)}
                            onPointerMove={() => setRang(i)}
                            className={clsx(
                                'flex w-full items-center gap-3 rounded-[8px] px-2.5 py-2 text-left',
                                i === rang && 'bg-survol',
                            )}
                        >
                            <Portrait p={p} taille={30} />
                            <span className="min-w-0 flex-1">
                                <span className="block truncate text-sm font-medium">
                                    {nomComplet(p)}
                                    {p.distinction && <span className="font-normal text-doux"> ({p.distinction})</span>}
                                </span>
                                <span className="block truncate text-[13px] text-doux">
                                    {majuscule([annees(p), dire(p.id)].filter(Boolean).join(', '))}
                                </span>
                            </span>
                        </button>
                    </li>
                ))}
                {texte.trim() && !resultats.length && (
                    <li className="px-3 py-5 text-center text-sm text-doux">Personne ne correspond à « {texte} ».</li>
                )}
            </ul>
            {pied?.(texte.trim())}
        </div>
    );
}
