const TEXTES: Record<number, [string, string]> = {
    403: [
        'Cette action est réservée',
        'Il faut le mot de passe administrateur, ou la page est restée ouverte trop longtemps. Recharge-la et réessaie.',
    ],
    404: ['Cette page n’existe pas', 'La personne a peut-être été retirée de l’arbre.'],
    413: ['Le fichier est trop lourd', 'Chaque fichier doit faire moins de 25 Mo.'],
    429: ['Trop d’essais d’affilée', 'Attends une minute, puis recommence.'],
};

export default function Erreur({ error }: { error: { status: number; message: string } }) {
    const [titre, texte] = TEXTES[error.status] ?? [
        'Quelque chose n’a pas marché',
        'Recharge la page. Si ça continue, préviens la personne qui gère le site.',
    ];
    return (
        <main className="grid min-h-dvh place-items-center px-6 text-center">
            <div className="max-w-sm">
                <h1 className="text-xl font-semibold">{titre}</h1>
                <p className="mt-1.5 text-sm text-doux">{texte}</p>
                <a href="/" className="mt-4 inline-block text-sm text-encre hover:underline">
                    Revenir à l’arbre
                </a>
            </div>
        </main>
    );
}
