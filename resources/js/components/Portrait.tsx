import type { Personne } from '@/lib/types';
import { useSite } from '@/lib/site';

/** La photo si elle existe, sinon les initiales dans la couleur de la branche. */
export function Portrait({ p, taille = 32 }: { p: Personne; taille?: number }) {
    const { arbre } = useSite();
    const couleur = arbre.couleur(p.branche);
    if (p.photo) {
        return (
            <img
                src={`/fichiers/${p.photo}/vignette`}
                alt=""
                loading="lazy"
                className="shrink-0 rounded-full object-cover"
                style={{ width: taille, height: taille }}
            />
        );
    }
    const initiales = (p.usuel[0] ?? '') + (p.nom?.[0] ?? '');
    return (
        <span
            aria-hidden
            className="grid shrink-0 place-items-center rounded-full font-semibold uppercase"
            style={{
                width: taille,
                height: taille,
                fontSize: taille * 0.36,
                color: couleur,
                background: `color-mix(in srgb, ${couleur} 13%, var(--fond))`,
            }}
        >
            {initiales}
        </span>
    );
}
