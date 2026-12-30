import { ListFilter, X } from 'lucide-react';
import { type ReactNode, useMemo } from 'react';
import { router, usePage } from '@inertiajs/react';
import { nomComplet } from '@/lib/arbre';
import { actifs, type Filtres, lieuxDe, metiersDe, nommerGeneration, NOMS_LIEN, NOMS_MANQUE } from '@/lib/filtres';
import { useSite } from '@/lib/site';
import { useTelephone } from '@/lib/telephone';
import { Bouton, Coche, Volet } from './ui';

function Rangee({ nom, children }: { nom: string; children: ReactNode }) {
    return (
        <label className="grid grid-cols-[96px_1fr] items-center gap-3 py-1.5 text-sm max-md:text-[15px]">
            <span className="text-doux">{nom}</span>
            {children}
        </label>
    );
}

export function BoutonFiltres() {
    const { arbre, filtres: f, filtrer, liens, centre, garde } = useSite();
    const lieux = useMemo(() => lieuxDe(arbre), [arbre]);
    const metiers = useMemo(() => metiersDe(arbre), [arbre]);
    const generations = useMemo(
        () => [...new Set([...liens.values()].map((k) => k.generation))].sort((a, b) => b - a),
        [liens],
    );
    const n = actifs(f);
    const telephone = useTelephone();
    const surListe = usePage().url.startsWith('/personnes');
    const total = garde?.size ?? arbre.liste.length;
    const choix = (v: string) => (v === '' ? undefined : v);
    return (
        <Volet
            titre="Filtrer"
            large
            droite
            pied={(fermer) => (
                <div className="flex items-center justify-between gap-2 text-sm">
                    <Bouton petit allure="nu" disabled={!n} onClick={() => filtrer(null)}>
                        Tout effacer
                    </Bouton>
                    {telephone ? (
                        <Bouton
                            allure="plein"
                            className="flex-1"
                            onClick={() => (fermer(), surListe || router.visit('/personnes'))}
                        >
                            {total > 1
                                ? `Voir les ${total} personnes`
                                : total
                                  ? 'Voir la personne'
                                  : 'Personne ne correspond'}
                        </Bouton>
                    ) : (
                        <span className="text-doux tabular-nums">
                            {garde ? `${garde.size} sur ${arbre.liste.length}` : `${arbre.liste.length} personnes`}
                        </span>
                    )}
                </div>
            )}
            bouton={({ basculer, ouvert }) => (
                <Bouton onClick={basculer} aria-expanded={ouvert} aria-label="Filtrer" className="bg-fond max-md:!px-3">
                    <ListFilter size={telephone ? 18 : 15} /> <span className="max-md:hidden">Filtrer</span>
                    {n > 0 && (
                        <span className="rounded-full bg-encre px-1.5 text-[11px] leading-4 text-fond tabular-nums">
                            {n}
                        </span>
                    )}
                </Bouton>
            )}
        >
            {() => (
                <div className="p-3 pb-1">
                    <Rangee nom="Branche">
                        <select
                            className="champ"
                            value={f.branches[0] ?? ''}
                            onChange={(e) => filtrer({ branches: e.target.value ? [Number(e.target.value)] : [] })}
                        >
                            <option value="">Toutes</option>
                            {arbre.listeBranches.map((b) => (
                                <option key={b.id} value={b.id}>
                                    {b.nom}
                                </option>
                            ))}
                        </select>
                    </Rangee>
                    <Rangee nom={arbre.liste.length ? `Pour ${arbre.p(centre).usuel}` : 'Lien'}>
                        <select
                            className="champ"
                            value={f.lien ?? ''}
                            onChange={(e) => filtrer({ lien: choix(e.target.value) as Filtres['lien'] })}
                        >
                            <option value="">Tout le monde</option>
                            {Object.entries(NOMS_LIEN).map(([v, nom]) => (
                                <option key={v} value={v}>
                                    {nom}
                                </option>
                            ))}
                        </select>
                    </Rangee>
                    <Rangee nom="Proximité">
                        <select
                            className="champ"
                            value={f.proche ?? ''}
                            onChange={(e) => filtrer({ proche: e.target.value ? Number(e.target.value) : undefined })}
                        >
                            <option value="">Sans limite</option>
                            <option value="2">Très proche (2 pas)</option>
                            <option value="4">Proche (4 pas)</option>
                            <option value="6">Élargie (6 pas)</option>
                        </select>
                    </Rangee>
                    <Rangee nom="Génération">
                        <select
                            className="champ"
                            value={f.generations[0] ?? ''}
                            onChange={(e) =>
                                filtrer({ generations: e.target.value === '' ? [] : [Number(e.target.value)] })
                            }
                        >
                            <option value="">Toutes</option>
                            {generations.map((g) => (
                                <option key={g} value={g}>
                                    {nommerGeneration(g)}
                                </option>
                            ))}
                        </select>
                    </Rangee>
                    <Rangee nom="A vécu entre">
                        <span className="flex items-center gap-2">
                            <input
                                className="champ"
                                inputMode="numeric"
                                placeholder="1850"
                                aria-label="À partir de l’année"
                                value={f.de ?? ''}
                                onChange={(e) =>
                                    filtrer({ de: Number(e.target.value.replace(/\D/g, '').slice(0, 4)) || undefined })
                                }
                            />
                            <span className="text-doux">et</span>
                            <input
                                className="champ"
                                inputMode="numeric"
                                placeholder="1900"
                                aria-label="Jusqu’à l’année"
                                value={f.a ?? ''}
                                onChange={(e) =>
                                    filtrer({ a: Number(e.target.value.replace(/\D/g, '').slice(0, 4)) || undefined })
                                }
                            />
                        </span>
                    </Rangee>
                    <Rangee nom="Lieu">
                        <>
                            <input
                                className="champ"
                                list="lieux"
                                placeholder="Tous"
                                value={f.lieu ?? ''}
                                onChange={(e) => filtrer({ lieu: e.target.value || undefined })}
                            />
                            <datalist id="lieux">
                                {lieux.map((l) => (
                                    <option key={l.nom} value={l.nom} />
                                ))}
                            </datalist>
                        </>
                    </Rangee>
                    <Rangee nom="Métier">
                        <>
                            <input
                                className="champ"
                                list="metiers"
                                placeholder="Tous"
                                value={f.metier ?? ''}
                                onChange={(e) => filtrer({ metier: e.target.value || undefined })}
                            />
                            <datalist id="metiers">
                                {metiers.map((l) => (
                                    <option key={l.nom} value={l.nom} />
                                ))}
                            </datalist>
                        </>
                    </Rangee>
                    <Rangee nom="Aujourd’hui">
                        <select
                            className="champ"
                            value={f.vie ?? ''}
                            onChange={(e) => filtrer({ vie: choix(e.target.value) as Filtres['vie'] })}
                        >
                            <option value="">Tout le monde</option>
                            <option value="vivant">En vie</option>
                            <option value="mort">Décédés</option>
                        </select>
                    </Rangee>
                    <Rangee nom="Documents">
                        <select
                            className="champ"
                            value={f.documents ?? ''}
                            onChange={(e) => filtrer({ documents: choix(e.target.value) as Filtres['documents'] })}
                        >
                            <option value="">Peu importe</option>
                            <option value="avec">Avec un document</option>
                            <option value="sans">Sans document</option>
                            <option value="photo">Avec une photo</option>
                        </select>
                    </Rangee>
                    <Rangee nom="Il manque">
                        <select
                            className="champ"
                            value={f.manque ?? ''}
                            onChange={(e) => filtrer({ manque: choix(e.target.value) as Filtres['manque'] })}
                        >
                            <option value="">Peu importe</option>
                            {Object.entries(NOMS_MANQUE).map(([v, nom]) => (
                                <option key={v} value={v}>
                                    {nom.charAt(0).toUpperCase() + nom.slice(1)}
                                </option>
                            ))}
                        </select>
                    </Rangee>
                    <Rangee nom="Ajouts">
                        <select
                            className="champ"
                            value={f.ajouts ?? ''}
                            onChange={(e) => filtrer({ ajouts: choix(e.target.value) as Filtres['ajouts'] })}
                        >
                            <option value="">Peu importe</option>
                            <option value="famille">Ajoutés par la famille</option>
                            <option value="mois">Depuis un mois</option>
                        </select>
                    </Rangee>
                    <div className="py-2">
                        <Coche oui={!!f.confirmer} onChange={(v) => filtrer({ confirmer: v || undefined })}>
                            Seulement les liens à confirmer
                        </Coche>
                    </div>
                </div>
            )}
        </Volet>
    );
}

/** Les filtres en cours, chacun avec sa croix. */
export function Puces() {
    const { arbre, filtres: f, filtrer, centre } = useSite();
    const puces: { nom: string; oter: Partial<Filtres> }[] = [];
    for (const b of f.branches)
        puces.push({ nom: arbre.branches.get(b)?.nom ?? '', oter: { branches: f.branches.filter((x) => x !== b) } });
    if (f.lien) puces.push({ nom: `${NOMS_LIEN[f.lien]} (${nomComplet(arbre.p(centre))})`, oter: { lien: undefined } });
    if (f.proche) puces.push({ nom: `À ${f.proche} pas au plus`, oter: { proche: undefined } });
    for (const g of f.generations) puces.push({ nom: nommerGeneration(g), oter: { generations: [] } });
    if (f.de || f.a)
        puces.push({
            nom: f.de && f.a ? `${f.de} à ${f.a}` : f.de ? `Après ${f.de}` : `Avant ${f.a}`,
            oter: { de: undefined, a: undefined },
        });
    if (f.lieu) puces.push({ nom: f.lieu, oter: { lieu: undefined } });
    if (f.metier) puces.push({ nom: f.metier, oter: { metier: undefined } });
    if (f.vie) puces.push({ nom: f.vie === 'vivant' ? 'En vie' : 'Décédés', oter: { vie: undefined } });
    if (f.documents)
        puces.push({
            nom: { avec: 'Avec un document', sans: 'Sans document', photo: 'Avec une photo' }[f.documents],
            oter: { documents: undefined },
        });
    if (f.manque) puces.push({ nom: `Il manque ${NOMS_MANQUE[f.manque]}`, oter: { manque: undefined } });
    if (f.ajouts)
        puces.push({
            nom: f.ajouts === 'famille' ? 'Ajoutés par la famille' : 'Depuis un mois',
            oter: { ajouts: undefined },
        });
    if (f.confirmer) puces.push({ nom: 'À confirmer', oter: { confirmer: undefined } });
    if (!puces.length) return null;
    return (
        <div className="flex flex-wrap gap-1.5">
            {puces.map((p) => (
                <button
                    key={p.nom}
                    type="button"
                    onClick={() => filtrer(p.oter)}
                    aria-label={`Retirer le filtre ${p.nom}`}
                    className="inline-flex items-center gap-1 rounded-full border border-bord bg-fond py-0.5 pr-1.5 pl-2.5 text-[13px] hover:bg-survol max-md:py-1.5"
                >
                    {p.nom} <X size={12} className="text-doux" />
                </button>
            ))}
        </div>
    );
}
