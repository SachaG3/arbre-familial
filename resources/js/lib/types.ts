export interface Quand {
    texte?: string | null;
    date?: string | null;
    annee?: number | null;
    precision?: 'exacte' | 'vers' | 'avant' | 'apres' | 'entre' | null;
    lieu?: string | null;
}

export interface Personne {
    id: number;
    prenoms: string;
    usuel: string;
    nom?: string;
    nomUsage?: string;
    autreNom?: string;
    distinction?: string;
    sexe?: 'M' | 'F';
    branche?: number;
    vie: 'vivant' | 'mort' | 'inconnu';
    naissance?: Quand;
    mort?: Quand;
    metier?: string;
    /** En vie : ses détails sont gardés par le serveur. */
    masque?: boolean;
    photo?: number;
    docs?: number;
    souvenirs?: number;
    ajoutePar?: string;
    ajouteLe?: string;
    /** Sa place sur l'arbre papier : colonne et hauteur. */
    papier?: [number, number];
}

export interface Union {
    id: number;
    a: number;
    b: number;
    type: 'mariage' | 'couple';
    texte?: string;
    annee?: number;
    date?: string;
    lieu?: string;
    fin?: string;
    finType?: 'divorce' | 'separation';
}

export interface Filiation {
    id: number;
    parent: number;
    enfant: number;
    doute?: boolean;
    adoption?: boolean;
    note?: string;
}

export interface Fratrie {
    id: number;
    a: number;
    b: number;
    doute?: boolean;
}

export interface Branche {
    id: number;
    cle: string;
    nom: string;
    description: string;
}

export interface Donnees {
    version: number;
    branches: Branche[];
    personnes: Personne[];
    unions: Union[];
    filiations: Filiation[];
    fratries: Fratrie[];
}

export interface Fichier {
    id: number;
    nom: string;
    mime: string;
    taille: number;
    largeur?: number;
    hauteur?: number;
    legende?: string;
}

export interface Document {
    id: number;
    numero?: number;
    titre: string;
    sousTitre?: string;
    type: string;
    description?: string;
    source?: string;
    url?: string;
    noteImage?: string;
    branche?: number;
    prive?: boolean;
    ajoutePar?: string;
    creeLe: string;
    personnes: number[];
    fichiers: Fichier[];
}

export interface Souvenir {
    id: number;
    texte: string;
    auteur: string;
    creeLe: string;
    aMoi: boolean;
}

export interface Fiche {
    id: number;
    notes: string;
    detailsVisibles: boolean;
    ajoutePar: string;
    creeLe: string;
    documents: Document[];
    souvenirs: Souvenir[];
    operations: { id: number; auteur: string; resume: string; creeLe: string; annulee: boolean }[];
}
