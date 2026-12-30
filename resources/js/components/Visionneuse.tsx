import clsx from 'clsx';
import {
    ChevronLeft,
    ChevronRight,
    Download,
    ExternalLink,
    FileText,
    ImageOff,
    Link2,
    Lock,
    Pencil,
    X,
    ZoomIn,
    ZoomOut,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { nomComplet } from '@/lib/arbre';
import { useSite } from '@/lib/site';
import { useTelephone } from '@/lib/telephone';
import type { Document } from '@/lib/types';
import { Bouton } from './ui';

export const TYPES: Record<string, string> = {
    naissance: 'Naissance',
    mariage: 'Mariage',
    deces: 'Décès',
    recensement: 'Recensement',
    militaire: 'Armée',
    photo: 'Photo',
    lettre: 'Lettre',
    autre: 'Autre',
};

export function VignetteDocument({ d, onClick, haute }: { d: Document; onClick: () => void; haute?: boolean }) {
    const f = d.fichiers[0];
    const image = f?.mime.startsWith('image/');
    return (
        <button type="button" onClick={onClick} className="group block w-full text-left">
            <span
                className={clsx(
                    'relative grid place-items-center overflow-hidden rounded-[8px] border border-bord bg-cote group-hover:border-doux/60',
                    haute ? 'h-40' : 'h-28',
                )}
            >
                {image ? (
                    <img
                        src={`/fichiers/${f.id}/vignette`}
                        alt=""
                        loading="lazy"
                        className="size-full object-cover object-top"
                    />
                ) : f ? (
                    <FileText size={26} strokeWidth={1.4} className="text-doux" />
                ) : d.url ? (
                    <Link2 size={24} strokeWidth={1.4} className="text-doux" />
                ) : (
                    <ImageOff size={24} strokeWidth={1.4} className="text-doux" />
                )}
                {d.fichiers.length > 1 && (
                    <span className="absolute right-1.5 bottom-1.5 rounded-full bg-fond/90 px-1.5 text-[11px] font-medium">
                        {d.fichiers.length}
                    </span>
                )}
                {d.prive && (
                    <Lock
                        size={13}
                        className="absolute top-2 right-2 text-doux"
                        aria-label="Visible seulement par l’administrateur"
                    />
                )}
            </span>
            <span className="mt-1.5 line-clamp-2 text-[13px] leading-[17px]">{d.titre}</span>
            {d.sousTitre && <span className="line-clamp-1 text-[12px] text-doux">{d.sousTitre}</span>}
        </button>
    );
}

/** Le document en grand : on zoome, on déplace, on passe au suivant. */
export function Visionneuse({
    documents,
    depart,
    onClose,
}: {
    documents: Document[];
    depart: number;
    onClose: () => void;
}) {
    const { arbre, ouvrir, editer } = useSite();
    const [i, setI] = useState(depart);
    const [n, setN] = useState(0);
    const [zoom, setZoom] = useState(1);
    const telephone = useTelephone();
    const [infos, setInfos] = useState(!telephone);
    const d = documents[i];
    const f = d?.fichiers[n];
    const boite = useRef<HTMLDivElement>(null);
    const total = documents.length;

    const aller = useCallback(
        (sens: 1 | -1) => {
            setZoom(1);
            const m = n + sens;
            if (d && m >= 0 && m < d.fichiers.length) setN(m);
            else if (total > 1) {
                const j = (i + sens + total) % total;
                setI(j);
                setN(sens < 0 ? Math.max(0, documents[j].fichiers.length - 1) : 0);
            }
        },
        [n, d, i, total, documents],
    );
    useEffect(() => {
        const t = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                e.stopPropagation();
                onClose();
            } else if (e.key === 'ArrowRight') aller(1);
            else if (e.key === 'ArrowLeft') aller(-1);
            else if (e.key === '+' || e.key === '=') setZoom((z) => Math.min(6, z * 1.4));
            else if (e.key === '-') setZoom((z) => Math.max(1, z / 1.4));
        };
        document.addEventListener('keydown', t, true);
        return () => document.removeEventListener('keydown', t, true);
    }, [aller, onClose]);

    // Au doigt : pincer pour agrandir, glisser sur le côté pour passer au document suivant.
    const zoomRef = useRef(zoom);
    zoomRef.current = zoom;
    useEffect(() => {
        const b = boite.current;
        if (!b) return;
        let pince: { d: number; z: number } | null = null;
        let glisse: { x: number; y: number } | null = null;
        const ecart = (t: TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
        const debut = (e: TouchEvent) => {
            if (e.touches.length === 2) {
                pince = { d: ecart(e.touches), z: zoomRef.current };
                glisse = null;
            } else if (e.touches.length === 1 && zoomRef.current === 1)
                glisse = { x: e.touches[0].clientX, y: e.touches[0].clientY };
        };
        const bouge = (e: TouchEvent) => {
            if (!pince || e.touches.length !== 2) return;
            e.preventDefault();
            const avant = zoomRef.current;
            const z = Math.min(6, Math.max(1, (pince.z * ecart(e.touches)) / pince.d));
            const r = b.getBoundingClientRect();
            const cx = (e.touches[0].clientX + e.touches[1].clientX) / 2 - r.left;
            const cy = (e.touches[0].clientY + e.touches[1].clientY) / 2 - r.top;
            const k = z / avant;
            const l = (b.scrollLeft + cx) * k - cx;
            const t = (b.scrollTop + cy) * k - cy;
            zoomRef.current = z;
            setZoom(z);
            requestAnimationFrame(() => b.scrollTo(l, t));
        };
        const fin = (e: TouchEvent) => {
            if (e.touches.length < 2) pince = null;
            if (!glisse || e.touches.length) return;
            const dx = e.changedTouches[0].clientX - glisse.x;
            const dy = e.changedTouches[0].clientY - glisse.y;
            glisse = null;
            if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.6) aller(dx < 0 ? 1 : -1);
        };
        b.addEventListener('touchstart', debut, { passive: true });
        b.addEventListener('touchmove', bouge, { passive: false });
        b.addEventListener('touchend', fin, { passive: true });
        return () => {
            b.removeEventListener('touchstart', debut);
            b.removeEventListener('touchmove', bouge);
            b.removeEventListener('touchend', fin);
        };
    }, [aller]);

    // Déplacer l'image agrandie en la tirant.
    const tirer = useRef<{ x: number; y: number; l: number; t: number } | null>(null);
    if (!d) return null;
    const plusieurs = total > 1 || d.fichiers.length > 1;
    const gens = d.personnes.filter((p) => arbre.personnes.has(p));
    return createPortal(
        <div
            role="dialog"
            aria-modal
            aria-label={d.titre}
            className="fixed inset-0 z-40 flex animate-[apparaitre_.15s] flex-col bg-fond md:flex-row"
        >
            <div className="relative min-h-0 flex-1 bg-cote">
                <div
                    ref={boite}
                    className={clsx('absolute inset-0 overflow-auto', zoom > 1 && 'cursor-grab active:cursor-grabbing')}
                    onPointerDown={(e) => {
                        const b = boite.current;
                        if (zoom > 1 && b && e.pointerType === 'mouse') {
                            tirer.current = { x: e.clientX, y: e.clientY, l: b.scrollLeft, t: b.scrollTop };
                            b.setPointerCapture(e.pointerId);
                        }
                    }}
                    onPointerMove={(e) => {
                        const b = boite.current;
                        const t = tirer.current;
                        if (b && t) {
                            b.scrollLeft = t.l - (e.clientX - t.x);
                            b.scrollTop = t.t - (e.clientY - t.y);
                        }
                    }}
                    onPointerUp={() => (tirer.current = null)}
                >
                    {f?.mime.startsWith('image/') ? (
                        <div
                            className="grid min-h-full min-w-full place-items-center p-3 md:p-8"
                            style={{ width: `${zoom * 100}%`, height: zoom > 1 ? undefined : '100%' }}
                        >
                            <img
                                src={`/fichiers/${f.id}`}
                                alt={[d.titre, f.legende].filter(Boolean).join(', ')}
                                draggable={false}
                                onDoubleClick={() => setZoom(zoom > 1 ? 1 : 2.5)}
                                className={clsx(
                                    'select-none',
                                    zoom > 1 ? 'w-full' : 'max-h-full max-w-full object-contain',
                                )}
                                style={zoom > 1 ? undefined : { maxHeight: 'calc(100dvh - 4rem)' }}
                            />
                        </div>
                    ) : f ? (
                        <iframe src={`/fichiers/${f.id}`} title={d.titre} className="size-full border-0" />
                    ) : (
                        <div className="grid size-full place-items-center p-8 text-center text-sm text-doux">
                            <div className="max-w-sm">
                                <p>
                                    {d.noteImage ??
                                        (d.url
                                            ? 'Ce document se regarde sur le site des archives.'
                                            : 'Ce document n’a pas d’image.')}
                                </p>
                                {d.url && (
                                    <a
                                        href={d.url}
                                        target="_blank"
                                        rel="noreferrer noopener"
                                        className="mt-3 inline-flex items-center gap-1.5 font-medium text-encre hover:underline"
                                    >
                                        Ouvrir sur le site des archives <ExternalLink size={14} />
                                    </a>
                                )}
                            </div>
                        </div>
                    )}
                </div>
                {plusieurs && (
                    <>
                        {([-1, 1] as const).map((s) => (
                            <button
                                key={s}
                                type="button"
                                onClick={() => aller(s)}
                                aria-label={s < 0 ? 'Précédent' : 'Suivant'}
                                className={clsx(
                                    'absolute top-1/2 grid size-10 -translate-y-1/2 place-items-center rounded-full border border-bord bg-fond hover:bg-survol',
                                    s < 0 ? 'left-3' : 'right-3',
                                )}
                            >
                                {s < 0 ? <ChevronLeft size={18} /> : <ChevronRight size={18} />}
                            </button>
                        ))}
                    </>
                )}
                <div className="absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-0.5 rounded-[9px] border border-bord bg-fond p-0.5">
                    {f?.mime.startsWith('image/') && (
                        <>
                            <Bouton
                                allure="nu"
                                petit
                                onClick={() => setZoom(Math.max(1, zoom / 1.4))}
                                disabled={zoom <= 1}
                                aria-label="Réduire"
                            >
                                <ZoomOut size={16} />
                            </Bouton>
                            <Bouton
                                allure="nu"
                                petit
                                onClick={() => setZoom(Math.min(6, zoom * 1.4))}
                                aria-label="Agrandir"
                            >
                                <ZoomIn size={16} />
                            </Bouton>
                        </>
                    )}
                    {f && (
                        <a
                            href={`/fichiers/${f.id}/telecharger`}
                            aria-label="Télécharger"
                            title="Télécharger"
                            className="grid h-7 place-items-center rounded-[7px] px-2 text-doux hover:bg-survol hover:text-texte"
                        >
                            <Download size={16} />
                        </a>
                    )}
                    {d.fichiers.length > 1 && (
                        <span className="px-2 text-[13px] text-doux tabular-nums">
                            {f?.legende ?? 'Image'} {n + 1}/{d.fichiers.length}
                        </span>
                    )}
                </div>
            </div>
            <aside
                className={clsx(
                    'shrink-0 overflow-y-auto border-bord max-md:border-t md:w-80 md:border-l',
                    infos ? 'max-md:max-h-[60dvh]' : 'max-md:max-h-[104px] max-md:overflow-hidden',
                )}
            >
                <div className="flex items-center justify-between py-2 pr-2 pl-5">
                    <button
                        type="button"
                        className="flex-1 py-2 text-left text-[13px] text-doux md:pointer-events-none"
                        aria-expanded={infos}
                        onClick={() => setInfos(!infos)}
                    >
                        {telephone && (
                            <span className="font-medium text-encre">{infos ? 'Moins' : 'Plus d’infos'} </span>
                        )}
                        {TYPES[d.type] ?? 'Document'}
                        {d.numero ? `, preuve ${d.numero}` : ''}
                    </button>
                    <span className="flex">
                        <Bouton
                            allure="nu"
                            petit
                            onClick={() => (
                                onClose(),
                                editer({ quoi: 'document', personnes: d.personnes, document: d })
                            )}
                            aria-label="Modifier ce document"
                        >
                            <Pencil size={15} />
                        </Bouton>
                        <Bouton allure="nu" petit onClick={onClose} aria-label="Fermer">
                            <X size={17} />
                        </Bouton>
                    </span>
                </div>
                <div className="px-5 pb-6">
                    <h2
                        className="text-lg leading-6 font-semibold text-balance max-md:text-base max-md:leading-5"
                        onClick={() => telephone && setInfos(!infos)}
                    >
                        {d.titre}
                    </h2>
                    {d.sousTitre && <p className="mt-0.5 text-sm text-doux">{d.sousTitre}</p>}
                    {d.description && (
                        <p className="mt-3 text-sm leading-[22px] whitespace-pre-line">{d.description}</p>
                    )}
                    {gens.length > 0 && (
                        <div className="mt-4">
                            <h3 className="text-[13px] text-doux">Personnes</h3>
                            <div className="mt-1.5 flex flex-wrap gap-1.5">
                                {gens.map((p) => (
                                    <button
                                        key={p}
                                        type="button"
                                        onClick={() => (onClose(), ouvrir(p))}
                                        className="rounded-full border border-bord px-2.5 py-0.5 text-[13px] hover:bg-survol"
                                    >
                                        {nomComplet(arbre.p(p))}
                                    </button>
                                ))}
                            </div>
                        </div>
                    )}
                    {d.source && (
                        <div className="mt-4 text-[13px] text-doux">
                            <h3>Source</h3>
                            <p className="mt-0.5 text-texte">{d.source}</p>
                            {d.url && f && (
                                <a
                                    href={d.url}
                                    target="_blank"
                                    rel="noreferrer noopener"
                                    className="mt-1 inline-flex items-center gap-1 text-encre hover:underline"
                                >
                                    Voir l’original <ExternalLink size={12} />
                                </a>
                            )}
                        </div>
                    )}
                    {d.ajoutePar && <p className="mt-4 text-[13px] text-doux">Ajouté par {d.ajoutePar}</p>}
                </div>
            </aside>
        </div>,
        document.body,
    );
}
