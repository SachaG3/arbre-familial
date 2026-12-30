import { Eye, EyeOff } from 'lucide-react';
import { useState } from 'react';
import { Champ } from './ui';

/** Un mot de passe qu'on peut regarder avant d'envoyer. */
export function ChampSecret({
    nom,
    valeur,
    onChange,
    erreur,
    aide,
    premier,
}: {
    nom: string;
    valeur: string;
    onChange: (v: string) => void;
    erreur?: string;
    aide?: string;
    premier?: boolean;
}) {
    const [voir, setVoir] = useState(false);
    return (
        <Champ nom={nom} erreur={erreur} aide={aide}>
            {(id) => (
                <span className="relative block">
                    <input
                        id={id}
                        type={voir ? 'text' : 'password'}
                        className="champ pr-10"
                        autoFocus={premier}
                        autoComplete="current-password"
                        autoCapitalize="none"
                        spellCheck={false}
                        value={valeur}
                        onChange={(e) => onChange(e.target.value)}
                    />
                    <button
                        type="button"
                        onClick={() => setVoir(!voir)}
                        aria-label={voir ? 'Cacher le mot de passe' : 'Voir le mot de passe'}
                        className="absolute inset-y-0 right-0 grid w-10 place-items-center text-doux hover:text-texte"
                    >
                        {voir ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                </span>
            )}
        </Champ>
    );
}

/** L'adresse et le mot de passe de l'administrateur, à l'entrée comme dans le site. */
export function ChampsCompte({
    mail,
    motDePasse,
    erreurs,
    premiere,
    onChange,
}: {
    mail: string;
    motDePasse: string;
    erreurs: { mail?: string; mot_de_passe?: string };
    premiere?: boolean;
    onChange: (champ: 'mail' | 'mot_de_passe', v: string) => void;
}) {
    return (
        <>
            <Champ
                nom="Adresse e-mail"
                erreur={erreurs.mail}
                aide={
                    premiere
                        ? 'C’est la première fois : l’adresse que tu écris ici deviendra celle du compte.'
                        : undefined
                }
            >
                {(id) => (
                    <input
                        id={id}
                        data-premier
                        type="email"
                        className="champ"
                        autoFocus
                        autoComplete="username"
                        autoCapitalize="none"
                        spellCheck={false}
                        value={mail}
                        onChange={(e) => onChange('mail', e.target.value)}
                    />
                )}
            </Champ>
            <ChampSecret
                nom="Mot de passe administrateur"
                valeur={motDePasse}
                onChange={(v) => onChange('mot_de_passe', v)}
                erreur={erreurs.mot_de_passe}
            />
        </>
    );
}
