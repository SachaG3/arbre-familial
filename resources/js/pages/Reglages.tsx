import { Link, router, useForm, usePage } from '@inertiajs/react';
import { Bot, Copy, Download, Plus } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { Cadre } from '@/components/Cadre';
import { ChampSecret } from '@/components/Compte';
import { Bouton, Champ, Segments } from '@/components/ui';
import { nomComplet } from '@/lib/arbre';
import { type Partage, useSite } from '@/lib/site';
import { ilYA } from '@/lib/temps';

function Bloc({ titre, texte, children }: { titre: string; texte?: ReactNode; children: ReactNode }) {
    return (
        <section className="border-t border-bord py-6">
            <h2 className="text-[15px] font-semibold">{titre}</h2>
            {texte && <p className="mt-0.5 max-w-prose text-sm text-doux">{texte}</p>}
            <div className="mt-3">{children}</div>
        </section>
    );
}

function MotDePasse({ porte, nom, texte }: { porte: 'famille' | 'admin'; nom: string; texte: string }) {
    const { data, setData, put, processing, errors, reset } = useForm({ porte, nouveau: '' });
    const phrase = usePage<Partage>().flash?.phrase as { porte: string; texte: string } | undefined;
    const [choisir, setChoisir] = useState(false);
    const envoyer = () =>
        put('/reglages/mot-de-passe', { preserveScroll: true, onSuccess: () => (reset(), setChoisir(false)) });
    return (
        <Bloc titre={nom} texte={texte}>
            {phrase?.porte === porte && (
                <div className="mb-3 rounded-[9px] border border-encre bg-encre-pale px-4 py-3">
                    <p className="text-[13px] text-doux">
                        Le nouveau mot de passe. Note-le maintenant, il ne sera plus affiché.
                    </p>
                    <p className="mt-1 flex items-center gap-2 text-lg font-semibold break-all select-all">
                        {phrase.texte}
                        <Bouton
                            petit
                            allure="nu"
                            aria-label="Copier"
                            onClick={() => void navigator.clipboard?.writeText(phrase.texte)}
                        >
                            <Copy size={15} />
                        </Bouton>
                    </p>
                </div>
            )}
            {choisir ? (
                <form
                    className="flex max-w-md items-end gap-2"
                    onSubmit={(e) => {
                        e.preventDefault();
                        envoyer();
                    }}
                >
                    <div className="flex-1">
                        <Champ
                            nom="Nouveau mot de passe"
                            erreur={errors.nouveau}
                            aide="Quatre ou cinq mots au hasard, c’est solide et facile à dicter."
                        >
                            {(id) => (
                                <input
                                    id={id}
                                    className="champ"
                                    value={data.nouveau}
                                    onChange={(e) => setData('nouveau', e.target.value)}
                                    autoComplete="new-password"
                                />
                            )}
                        </Champ>
                    </div>
                    <Bouton allure="plein" type="submit" disabled={processing || !data.nouveau.trim()} className="mb-6">
                        Changer
                    </Bouton>
                </form>
            ) : (
                <div className="flex flex-wrap gap-2">
                    <Bouton
                        disabled={processing}
                        onClick={() => {
                            const suite =
                                porte === 'famille'
                                    ? 'Tout le monde devra entrer le nouveau.'
                                    : 'L’ancien ne marchera plus.';
                            if (window.confirm(`Créer un nouveau mot de passe ? ${suite}`)) envoyer();
                        }}
                    >
                        En créer un nouveau
                    </Bouton>
                    <Bouton allure="nu" onClick={() => setChoisir(true)}>
                        Choisir moi-même
                    </Bouton>
                </div>
            )}
        </Bloc>
    );
}

function CompteAdmin({ mail }: { mail: string | null }) {
    const { data, setData, put, processing, errors, reset } = useForm({ mail: mail ?? '', mot_de_passe: '' });
    const [ouvert, setOuvert] = useState(false);
    return (
        <Bloc
            titre="Compte administrateur"
            texte="On entre en mode administrateur avec cette adresse et le mot de passe juste en dessous. Personne d’autre ne la voit, et le site n’envoie pas d’e-mail."
        >
            {ouvert ? (
                <form
                    className="max-w-sm space-y-3"
                    onSubmit={(e) => {
                        e.preventDefault();
                        put('/reglages/mail', {
                            preserveScroll: true,
                            onSuccess: () => (reset('mot_de_passe'), setOuvert(false)),
                        });
                    }}
                >
                    <Champ nom="Nouvelle adresse e-mail" erreur={errors.mail}>
                        {(id) => (
                            <input
                                id={id}
                                type="email"
                                className="champ"
                                autoComplete="username"
                                autoCapitalize="none"
                                value={data.mail}
                                onChange={(e) => setData('mail', e.target.value)}
                            />
                        )}
                    </Champ>
                    <ChampSecret
                        nom="Mot de passe administrateur actuel"
                        valeur={data.mot_de_passe}
                        onChange={(v) => setData('mot_de_passe', v)}
                        erreur={errors.mot_de_passe}
                    />
                    <div className="flex gap-2">
                        <Bouton allure="plein" type="submit" disabled={processing || !data.mail || !data.mot_de_passe}>
                            Enregistrer
                        </Bouton>
                        <Bouton allure="nu" onClick={() => setOuvert(false)}>
                            Laisser
                        </Bouton>
                    </div>
                </form>
            ) : (
                <div className="flex flex-wrap items-center gap-3">
                    <span className="text-sm font-medium break-all">{mail ?? 'Pas encore choisie'}</span>
                    <Bouton onClick={() => setOuvert(true)}>{mail ? 'Changer' : 'Choisir'}</Bouton>
                </div>
            )}
        </Bloc>
    );
}

interface Jeton {
    id: number;
    nom: string;
    debut: string;
    ecrire: boolean;
    creeLe: string;
    expireLe: string | null;
    utiliseLe: string | null;
    expire: boolean;
}

/** Le jeton tout juste créé, avec de quoi le coller dans l'IA. */
function NouveauJeton({ nom, texte }: { nom: string; texte: string }) {
    const [pour, setPour] = useState<'claude' | 'json'>('claude');
    const [copie, setCopie] = useState(false);
    const url = `${window.location.origin}/mcp`;
    const code =
        pour === 'claude'
            ? `claude mcp add --transport http arbre ${url} --header "Authorization: Bearer ${texte}"`
            : JSON.stringify(
                  { mcpServers: { arbre: { type: 'http', url, headers: { Authorization: `Bearer ${texte}` } } } },
                  null,
                  2,
              );
    return (
        <div className="mb-4 rounded-[9px] border border-encre bg-encre-pale px-4 py-3">
            <p className="text-sm">
                Le jeton « {nom} » est prêt. Copie-le maintenant : il ne sera plus affiché. Quiconque l’a peut lire
                l’arbre, alors ne le partage pas.
            </p>
            <div className="mt-3">
                <Segments
                    nom="Où le mettre"
                    valeur={pour}
                    onChange={(v) => (setPour(v), setCopie(false))}
                    choix={[
                        { v: 'claude', nom: 'Claude Code' },
                        { v: 'json', nom: 'Une autre IA' },
                    ]}
                />
            </div>
            <pre className="mt-2 max-h-56 overflow-auto rounded-[7px] border border-bord bg-fond p-3 text-[12.5px] leading-5 break-all whitespace-pre-wrap select-all">
                {code}
            </pre>
            <Bouton
                petit
                className="mt-2"
                onClick={() => void navigator.clipboard?.writeText(code).then(() => setCopie(true))}
            >
                <Copy size={14} /> {copie ? 'Copié' : 'Copier'}
            </Bouton>
        </div>
    );
}

function Ias({ jetons }: { jetons: Jeton[] }) {
    const neuf = usePage<Partage>().flash?.jeton as { nom: string; texte: string } | undefined;
    const { data, setData, post, processing, errors, reset, transform } = useForm({
        nom: '',
        ecrire: 'oui',
        jours: '90',
    });
    const [ouvert, setOuvert] = useState(false);
    transform((d) => ({ nom: d.nom, ecrire: d.ecrire === 'oui', jours: Number(d.jours) }));
    return (
        <Bloc
            titre="Accès pour les IA"
            texte="Un jeton permet à une IA de chercher dans l’arbre et d’ajouter des personnes, par le protocole MCP. Elle ne peut rien supprimer, elle ne voit que le nom des personnes en vie, et tu peux annuler tout ce qu’elle fait dans l’historique."
        >
            {neuf && <NouveauJeton key={neuf.texte} nom={neuf.nom} texte={neuf.texte} />}
            {jetons.length > 0 && (
                <ul className="mb-3 border-t border-bord">
                    {jetons.map((j) => (
                        <li key={j.id} className="flex items-center gap-3 border-b border-bord py-2.5 text-sm">
                            <Bot size={17} className="shrink-0 text-doux" />
                            <div className="min-w-0 flex-1">
                                <p className="truncate font-medium">
                                    {j.nom} <span className="font-normal text-doux">{j.debut}…</span>
                                </p>
                                <p className="text-[13px] text-doux">
                                    {[
                                        j.ecrire ? 'lit et ajoute' : 'lit seulement',
                                        j.utiliseLe ? `utilisé ${ilYA(j.utiliseLe)}` : 'jamais utilisé',
                                        j.expire
                                            ? 'expiré'
                                            : j.expireLe
                                              ? `jusqu’au ${new Date(j.expireLe).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })}`
                                              : 'sans fin',
                                    ].join(', ')}
                                </p>
                            </div>
                            <Bouton
                                petit
                                onClick={() => {
                                    if (
                                        window.confirm(
                                            `Couper le jeton « ${j.nom} » ? L’IA n’aura plus accès à l’arbre.`,
                                        )
                                    )
                                        router.delete(`/jetons/${j.id}`, { preserveScroll: true });
                                }}
                            >
                                Couper
                            </Bouton>
                        </li>
                    ))}
                </ul>
            )}
            {ouvert ? (
                <form
                    className="max-w-md space-y-3"
                    onSubmit={(e) => {
                        e.preventDefault();
                        post('/jetons', { preserveScroll: true, onSuccess: () => (reset(), setOuvert(false)) });
                    }}
                >
                    <Champ nom="Pour quelle IA" erreur={errors.nom} aide="Ce nom s’affichera dans l’historique.">
                        {(id) => (
                            <input
                                id={id}
                                className="champ"
                                autoFocus
                                placeholder="Claude"
                                value={data.nom}
                                onChange={(e) => setData('nom', e.target.value)}
                            />
                        )}
                    </Champ>
                    <div>
                        <p className="mb-1 text-[13px] font-medium">Ce qu’elle peut faire</p>
                        <Segments
                            nom="Ce qu’elle peut faire"
                            valeur={data.ecrire}
                            onChange={(v) => setData('ecrire', v)}
                            choix={[
                                { v: 'oui', nom: 'Lire et ajouter' },
                                { v: 'non', nom: 'Lire seulement' },
                            ]}
                        />
                    </div>
                    <div>
                        <p className="mb-1 text-[13px] font-medium">Pendant combien de temps</p>
                        <Segments
                            nom="Pendant combien de temps"
                            valeur={data.jours}
                            onChange={(v) => setData('jours', v)}
                            choix={[
                                { v: '30', nom: '1 mois' },
                                { v: '90', nom: '3 mois' },
                                { v: '365', nom: '1 an' },
                                { v: '0', nom: 'Sans fin' },
                            ]}
                        />
                    </div>
                    <div className="flex gap-2 pt-1">
                        <Bouton allure="plein" type="submit" disabled={processing || !data.nom.trim()}>
                            Créer le jeton
                        </Bouton>
                        <Bouton allure="nu" onClick={() => setOuvert(false)}>
                            Laisser
                        </Bouton>
                    </div>
                </form>
            ) : (
                <Bouton onClick={() => setOuvert(true)}>
                    <Plus size={15} /> Créer un jeton
                </Bouton>
            )}
        </Bloc>
    );
}

function Theme() {
    const lire = () => {
        try {
            return localStorage.getItem('theme') ?? 'auto';
        } catch {
            return 'auto';
        }
    };
    const [theme, setTheme] = useState(lire);
    const choisir = (t: string) => {
        setTheme(t);
        const sombre = t === 'sombre' || (t === 'auto' && window.matchMedia('(prefers-color-scheme: dark)').matches);
        document.documentElement.classList.toggle('sombre', sombre);
        try {
            if (t === 'auto') localStorage.removeItem('theme');
            else localStorage.setItem('theme', t);
        } catch {
            /* navigation privée */
        }
    };
    return (
        <Segments
            nom="Apparence"
            valeur={theme}
            onChange={choisir}
            choix={[
                { v: 'auto', nom: 'Comme l’appareil' },
                { v: 'clair', nom: 'Clair' },
                { v: 'sombre', nom: 'Sombre' },
            ]}
        />
    );
}

export default function Reglages({ admin, mail, jetons }: { admin: boolean; mail: string | null; jetons: Jeton[] }) {
    const { titre, visiteur } = usePage<Partage>().props;
    const { editer, arbre } = useSite();
    const f = useForm({ titre });
    const moi = visiteur?.moi && arbre.personnes.has(visiteur.moi) ? arbre.p(visiteur.moi) : null;
    const lien =
        'inline-flex h-9 items-center gap-1.5 rounded-[7px] border border-bord px-3 text-sm font-medium hover:bg-survol';
    return (
        <div className="h-full overflow-y-auto">
            <div className="mx-auto max-w-2xl px-4 py-4 md:px-6 md:py-8">
                <h1 className="mb-5 pl-(--retrait) text-xl font-semibold">Réglages</h1>
                <Bloc
                    titre="Toi"
                    texte={
                        moi
                            ? `Tu es ${nomComplet(moi)} dans l’arbre. Les liens de parenté sont écrits pour toi.`
                            : `Tu écris sous le nom de ${visiteur?.nom ?? '?'}.`
                    }
                >
                    <div className="flex flex-wrap gap-2">
                        <Link href="/bienvenue" className={lien}>
                            Changer
                        </Link>
                        <Bouton allure="nu" onClick={() => router.post('/sortie')}>
                            Sortir du site
                        </Bouton>
                    </div>
                </Bloc>
                <Bloc titre="Apparence">
                    <Theme />
                </Bloc>
                <Bloc
                    titre="Emporter l’arbre"
                    texte="Le format GEDCOM s’ouvre dans tous les logiciels de généalogie. Les personnes en vie y gardent seulement leur nom."
                >
                    <div className="flex flex-wrap gap-2">
                        <a href="/export/arbre.ged" className={lien}>
                            <Download size={15} /> GEDCOM
                        </a>
                        <a href="/export/arbre.json" className={lien}>
                            <Download size={15} /> JSON
                        </a>
                    </div>
                </Bloc>
                {admin ? (
                    <>
                        <Bloc titre="Nom du site">
                            <form
                                className="flex max-w-sm gap-2"
                                onSubmit={(e) => {
                                    e.preventDefault();
                                    f.put('/reglages', { preserveScroll: true });
                                }}
                            >
                                <input
                                    className="champ"
                                    aria-label="Nom du site"
                                    value={f.data.titre}
                                    onChange={(e) => f.setData('titre', e.target.value)}
                                />
                                <Bouton
                                    type="submit"
                                    className="h-[38px]"
                                    disabled={f.processing || f.data.titre === titre}
                                >
                                    Enregistrer
                                </Bouton>
                            </form>
                            {f.errors.titre && <p className="mt-1 text-[13px] text-alerte">{f.errors.titre}</p>}
                        </Bloc>
                        <MotDePasse
                            porte="famille"
                            nom="Mot de passe de la famille"
                            texte="C’est lui qu’on partage. Si quelqu’un ne doit plus entrer, crée-en un nouveau : tout le monde sort, et tu donnes le nouveau à qui tu veux."
                        />
                        <CompteAdmin mail={mail} />
                        <MotDePasse
                            porte="admin"
                            nom="Mot de passe administrateur"
                            texte="Il sert à supprimer, à annuler ce que les autres ont fait et à régler le site. Garde-le pour toi."
                        />
                        <Ias jetons={jetons} />
                    </>
                ) : (
                    <Bloc
                        titre="Mots de passe, IA et suppressions"
                        texte="Ces réglages demandent le compte administrateur."
                    >
                        <Bouton onClick={() => editer({ quoi: 'admin' })}>Mode administrateur</Bouton>
                    </Bloc>
                )}
            </div>
        </div>
    );
}

Reglages.layout = (page: ReactNode) => <Cadre>{page}</Cadre>;
