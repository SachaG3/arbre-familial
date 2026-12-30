import { useForm, usePage } from '@inertiajs/react';
import { type FormEvent, useState } from 'react';
import { ChampsCompte, ChampSecret } from '@/components/Compte';
import { Bouton } from '@/components/ui';
import type { Partage } from '@/lib/site';

export default function Entree({ pret, premiere }: { pret: boolean; premiere: boolean }) {
    const { titre } = usePage<Partage>().props;
    const [admin, setAdmin] = useState(false);
    const famille = useForm({ mot_de_passe: '' });
    const compte = useForm({ mail: '', mot_de_passe: '' });
    const entrer = (e: FormEvent) => {
        e.preventDefault();
        if (admin) compte.post('/entree/admin', { onError: () => compte.reset('mot_de_passe') });
        else famille.post('/entree', { onError: () => famille.reset('mot_de_passe') });
    };
    return (
        <main className="grid min-h-dvh place-items-center bg-cote px-5 py-10">
            <div className="w-full max-w-sm">
                <svg viewBox="0 0 120 72" className="mx-auto mb-6 w-28" aria-hidden>
                    <path d="M30 22v14h60V22M60 36v12" fill="none" stroke="var(--trait)" strokeWidth="1.5" />
                    <rect x="8" y="6" width="44" height="17" rx="4" fill="var(--fond)" stroke="var(--trait)" />
                    <rect x="68" y="6" width="44" height="17" rx="4" fill="var(--fond)" stroke="var(--trait)" />
                    <rect x="38" y="48" width="44" height="17" rx="4" fill="var(--encre-pale)" stroke="var(--encre)" />
                </svg>
                <h1 className="text-center text-2xl font-semibold tracking-[-0.01em]">{titre}</h1>
                <p className="mt-1.5 text-center text-sm text-doux">
                    {pret
                        ? 'Cet arbre est réservé à la famille.'
                        : 'Le site n’a pas encore de mot de passe. Relance le script d’installation.'}
                </p>
                <form
                    key={admin ? 'admin' : 'famille'}
                    className="mt-7 space-y-3 rounded-xl border border-bord bg-fond p-5"
                    onSubmit={entrer}
                >
                    {admin ? (
                        <ChampsCompte
                            mail={compte.data.mail}
                            motDePasse={compte.data.mot_de_passe}
                            erreurs={compte.errors}
                            premiere={premiere}
                            onChange={compte.setData}
                        />
                    ) : (
                        <ChampSecret
                            nom="Mot de passe de la famille"
                            premier
                            valeur={famille.data.mot_de_passe}
                            onChange={(v) => famille.setData('mot_de_passe', v)}
                            erreur={famille.errors.mot_de_passe}
                            aide="Les majuscules, les accents et les tirets ne comptent pas."
                        />
                    )}
                    <Bouton
                        allure="plein"
                        type="submit"
                        className="w-full"
                        disabled={
                            admin
                                ? compte.processing || !compte.data.mail || !compte.data.mot_de_passe
                                : famille.processing || !famille.data.mot_de_passe
                        }
                    >
                        Entrer
                    </Bouton>
                </form>
                <p className="mt-4 text-center text-sm">
                    <button
                        type="button"
                        className="text-doux hover:text-texte hover:underline max-md:py-2"
                        onClick={() => setAdmin(!admin)}
                    >
                        {admin ? 'Entrer avec le mot de passe de la famille' : 'Entrer comme administrateur'}
                    </button>
                </p>
            </div>
        </main>
    );
}
