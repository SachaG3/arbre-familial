import { type RefObject, useEffect, useState, useSyncExternalStore } from 'react';

const PETIT = '(max-width: 767px)';

/** Vrai sur un écran de téléphone. */
export function useTelephone(): boolean {
    return useSyncExternalStore(
        (dire) => {
            const m = window.matchMedia(PETIT);
            m.addEventListener('change', dire);
            return () => m.removeEventListener('change', dire);
        },
        () => window.matchMedia(PETIT).matches,
    );
}

/** La place qui reste au-dessus du clavier : les boutons du bas ne passent jamais derrière. */
export function useEcranVisible(): { haut: number; hauteur: number } | null {
    const [place, setPlace] = useState<{ haut: number; hauteur: number } | null>(null);
    useEffect(() => {
        const v = window.visualViewport;
        if (!v) return;
        const lire = () => setPlace({ haut: v.offsetTop, hauteur: v.height });
        lire();
        v.addEventListener('resize', lire);
        v.addEventListener('scroll', lire);
        return () => {
            v.removeEventListener('resize', lire);
            v.removeEventListener('scroll', lire);
        };
    }, []);
    return place;
}

/** Fermer un panneau en le tirant vers le bas par sa poignée. */
export function useTirer(
    panneau: RefObject<HTMLElement | null>,
    poignee: RefObject<HTMLElement | null>,
    fermer: () => void,
) {
    useEffect(() => {
        const p = panneau.current;
        const g = poignee.current;
        if (!p || !g) return;
        let y0: number | null = null;
        let t0 = 0;
        const bas = (e: PointerEvent) => {
            if ((e.target as HTMLElement).closest('button,a')) return;
            y0 = e.clientY;
            t0 = e.timeStamp;
            g.setPointerCapture(e.pointerId);
            p.style.transition = 'none';
        };
        const bouge = (e: PointerEvent) => {
            if (y0 !== null) p.style.transform = `translateY(${Math.max(0, e.clientY - y0)}px)`;
        };
        const haut = (e: PointerEvent) => {
            if (y0 === null) return;
            const d = e.clientY - y0;
            const vite = d > 30 && d / Math.max(1, e.timeStamp - t0) > 0.6;
            y0 = null;
            p.style.transition = 'transform .2s ease-out';
            if (d > 110 || vite) {
                p.style.transform = 'translateY(100%)';
                setTimeout(fermer, 170);
            } else p.style.transform = '';
        };
        g.addEventListener('pointerdown', bas);
        g.addEventListener('pointermove', bouge);
        g.addEventListener('pointerup', haut);
        g.addEventListener('pointercancel', haut);
        return () => {
            g.removeEventListener('pointerdown', bas);
            g.removeEventListener('pointermove', bouge);
            g.removeEventListener('pointerup', haut);
            g.removeEventListener('pointercancel', haut);
        };
    }, [panneau, poignee, fermer]);
}
