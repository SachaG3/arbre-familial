import { type RefObject, useCallback, useEffect, useRef, useState } from 'react';

export interface Vue {
    x: number;
    y: number;
    z: number;
}

export const Z_MIN = 0.18;
export const Z_MAX = 2.2;

/** Se déplacer et zoomer dans un dessin, à la souris, au pavé tactile ou avec deux doigts. */
export function useDeplacement(
    cadre: RefObject<HTMLDivElement | null>,
    limites?: RefObject<{ min: number; max: number }>,
) {
    const [vue, setVue] = useState<Vue>({ x: 0, y: 0, z: 1 });
    const [doux, setDoux] = useState(false);
    const vueRef = useRef(vue);
    vueRef.current = vue;

    const bouger = useCallback((v: Vue, anime = false) => {
        vueRef.current = v;
        setDoux(anime);
        setVue(v);
    }, []);

    const zoomer = useCallback(
        (facteur: number, px?: number, py?: number, anime = false) => {
            const e = cadre.current;
            if (!e) return;
            const r = e.getBoundingClientRect();
            const cx = px === undefined ? r.width / 2 : px - r.left;
            const cy = py === undefined ? r.height / 2 : py - r.top;
            const v = vueRef.current;
            const z = Math.min(limites?.current.max ?? Z_MAX, Math.max(limites?.current.min ?? Z_MIN, v.z * facteur));
            const k = z / v.z;
            bouger({ z, x: cx - (cx - v.x) * k, y: cy - (cy - v.y) * k }, anime);
        },
        [bouger, cadre, limites],
    );

    // La molette et les deux doigts : zoomer et se déplacer, comme sur une carte.
    useEffect(() => {
        const e = cadre.current;
        if (!e) return;
        const molette = (ev: WheelEvent) => {
            ev.preventDefault();
            if (ev.ctrlKey || ev.metaKey || (Math.abs(ev.deltaY) >= 100 && ev.deltaX === 0 && !ev.shiftKey)) {
                zoomer(
                    Math.exp(-Math.max(-60, Math.min(60, ev.deltaY)) * (ev.ctrlKey ? 0.012 : 0.004)),
                    ev.clientX,
                    ev.clientY,
                );
            } else {
                const v = vueRef.current;
                bouger({ ...v, x: v.x - ev.deltaX, y: v.y - ev.deltaY });
            }
        };
        const doigts = new Map<number, { x: number; y: number }>();
        let ecart = 0;
        let glisse = false;
        const bas = (ev: PointerEvent) => {
            if (ev.pointerType === 'mouse' && ev.button !== 0) return;
            doigts.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
            glisse = false;
            ecart = 0;
        };
        const bouge = (ev: PointerEvent) => {
            const avant = doigts.get(ev.pointerId);
            if (!avant) return;
            const ici = { x: ev.clientX, y: ev.clientY };
            if (!glisse && doigts.size === 1 && Math.hypot(ici.x - avant.x, ici.y - avant.y) < 5) return;
            if (!glisse) {
                glisse = true;
                try {
                    e.setPointerCapture(ev.pointerId);
                } catch {
                    /* le doigt est déjà levé */
                }
            }
            doigts.set(ev.pointerId, ici);
            const v = vueRef.current;
            if (doigts.size === 1) {
                bouger({ ...v, x: v.x + ici.x - avant.x, y: v.y + ici.y - avant.y });
            } else if (doigts.size === 2) {
                const [a, b] = [...doigts.values()];
                const d = Math.hypot(a.x - b.x, a.y - b.y);
                const mx = (a.x + b.x) / 2;
                const my = (a.y + b.y) / 2;
                if (ecart) zoomer(d / ecart, mx, my);
                const w = vueRef.current;
                bouger({ ...w, x: w.x + (ici.x - avant.x) / 2, y: w.y + (ici.y - avant.y) / 2 });
                ecart = d;
            }
        };
        const haut = (ev: PointerEvent) => {
            doigts.delete(ev.pointerId);
            ecart = 0;
        };
        // Après un glissé, le clic qui suit n'ouvre pas la case.
        const clic = (ev: MouseEvent) => {
            if (!glisse) return;
            ev.stopPropagation();
            ev.preventDefault();
            glisse = false;
        };
        e.addEventListener('wheel', molette, { passive: false });
        e.addEventListener('pointerdown', bas);
        e.addEventListener('pointermove', bouge);
        e.addEventListener('pointerup', haut);
        e.addEventListener('pointercancel', haut);
        e.addEventListener('click', clic, true);
        return () => {
            e.removeEventListener('wheel', molette);
            e.removeEventListener('pointerdown', bas);
            e.removeEventListener('pointermove', bouge);
            e.removeEventListener('pointerup', haut);
            e.removeEventListener('pointercancel', haut);
            e.removeEventListener('click', clic, true);
        };
    }, [zoomer, bouger]);

    return { vue, vueRef, doux, bouger, zoomer };
}
