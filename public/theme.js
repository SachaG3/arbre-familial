// Avant le premier affichage, pour ne pas voir un éclair blanc la nuit.
try {
    var t = localStorage.getItem('theme');
    if (t === 'sombre' || (!t && matchMedia('(prefers-color-scheme: dark)').matches))
        document.documentElement.classList.add('sombre');
} catch (e) {}
