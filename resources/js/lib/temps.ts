export function ilYA(iso: string): string {
    const d = new Date(iso);
    const s = (Date.now() - d.getTime()) / 1000;
    if (s < 60) return 'à l’instant';
    if (s < 3600) return `il y a ${Math.floor(s / 60)} min`;
    if (s < 86400 && new Date().getDate() === d.getDate())
        return `aujourd’hui à ${d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`;
    const memeAn = d.getFullYear() === new Date().getFullYear();
    return `le ${d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', ...(memeAn ? {} : { year: 'numeric' }) })}`;
}

const heure = (d: Date) => d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });

/** « aujourd’hui de 10:02 à 10:31 », « le 28 décembre à 21:15 » */
export function periode(debut: string, fin: string): string {
    const [a, b] = [new Date(debut), new Date(fin)];
    const jour = (d: Date) => {
        const ecart = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(d).setHours(0, 0, 0, 0)) / 86_400_000);
        if (ecart === 0) return 'aujourd’hui';
        if (ecart === 1) return 'hier';
        const memeAn = d.getFullYear() === new Date().getFullYear();
        return `le ${d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', ...(memeAn ? {} : { year: 'numeric' }) })}`;
    };
    if (heure(a) === heure(b) && jour(a) === jour(b)) return `${jour(a)} à ${heure(a)}`;
    if (jour(a) === jour(b)) return `${jour(a)} de ${heure(a)} à ${heure(b)}`;
    return `de ${jour(a)} ${heure(a)} à ${jour(b)} ${heure(b)}`;
}

export function poids(octets: number): string {
    return octets > 1048576
        ? `${(octets / 1048576).toFixed(1).replace('.', ',')} Mo`
        : `${Math.max(1, Math.round(octets / 1024))} Ko`;
}
