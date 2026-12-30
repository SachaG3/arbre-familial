import { useForm } from '@inertiajs/react';
import clsx from 'clsx';
import { useMemo, useState } from 'react';
import { Bouton, Champ } from '@/components/ui';
import { sansAccents } from '@/lib/arbre';

export default function Bienvenue({
    vivants,
    nom,
    moi,
}: {
    vivants: { id: number; nom: string }[];
    nom: string | null;
    moi: number | null;
}) {
    const { data, setData, post, processing, errors } = useForm<{ nom: string; moi: number | null }>({
        nom: moi ? '' : (nom ?? ''),
        moi,
    });
    const [texte, setTexte] = useState('');
    const [ailleurs, setAilleurs] = useState((!!nom && !moi) || !vivants.length);
    const liste = useMemo(() => {
        const t = sansAccents(texte.trim());
        return vivants.filter(
            (v) =>
                !t ||
                sansAccents(v.nom)
                    .split(' ')
                    .some((m) => m.startsWith(t)) ||
                sansAccents(v.nom).includes(t),
        );
    }, [vivants, texte]);
    return (
        <main className="grid min-h-dvh place-items-center bg-cote px-5 py-10">
            <form
                className="w-full max-w-md"
                onSubmit={(e) => {
                    e.preventDefault();
                    post('/bienvenue');
                }}
            >
                <h1 className="text-2xl font-semibold tracking-[-0.01em]">Qui es-tu ?</h1>
                <p className="mt-1.5 text-sm text-doux">
                    L’arbre part de toi, et ton nom est noté à côté de ce que tu ajoutes.
                </p>
                <div className="mt-6 rounded-xl border border-bord bg-fond p-4">
                    {!ailleurs ? (
                        <>
                            {vivants.length > 9 && (
                                <input
                                    className="champ mb-3"
                                    placeholder="Chercher ton prénom"
                                    aria-label="Chercher ton prénom"
                                    value={texte}
                                    onChange={(e) => setTexte(e.target.value)}
                                    autoFocus
                                />
                            )}
                            <div
                                role="radiogroup"
                                aria-label="Les personnes de l’arbre"
                                className="flex max-h-72 flex-wrap gap-1.5 overflow-y-auto"
                            >
                                {liste.map((v) => (
                                    <button
                                        key={v.id}
                                        type="button"
                                        role="radio"
                                        aria-checked={data.moi === v.id}
                                        onClick={() => setData({ nom: '', moi: v.id })}
                                        className={clsx(
                                            'rounded-full border px-3 py-1 text-sm',
                                            data.moi === v.id
                                                ? 'border-encre bg-encre text-fond'
                                                : 'border-bord hover:bg-survol',
                                        )}
                                    >
                                        {v.nom}
                                    </button>
                                ))}
                                {!liste.length && <p className="py-2 text-sm text-doux">Personne avec ce prénom.</p>}
                            </div>
                            <button
                                type="button"
                                className="mt-4 text-sm text-encre hover:underline"
                                onClick={() => (setAilleurs(true), setData({ nom: '', moi: null }))}
                            >
                                Je ne suis pas dans la liste
                            </button>
                        </>
                    ) : (
                        <>
                            <Champ nom="Ton prénom">
                                {(id) => (
                                    <input
                                        id={id}
                                        className="champ"
                                        autoFocus
                                        value={data.nom}
                                        onChange={(e) => setData({ nom: e.target.value, moi: null })}
                                        autoComplete="given-name"
                                    />
                                )}
                            </Champ>
                            {vivants.length > 0 && (
                                <button
                                    type="button"
                                    className="mt-3 text-sm text-encre hover:underline"
                                    onClick={() => setAilleurs(false)}
                                >
                                    Me chercher dans la liste
                                </button>
                            )}
                        </>
                    )}
                    {errors.nom && <p className="mt-2 text-[13px] text-alerte">{errors.nom}</p>}
                </div>
                <Bouton
                    allure="plein"
                    type="submit"
                    className="mt-4 w-full"
                    disabled={processing || !(data.moi || data.nom.trim())}
                >
                    Voir l’arbre
                </Bouton>
            </form>
        </main>
    );
}
