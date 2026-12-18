// Contrôle un fichier de contenu avant de l'envoyer sur GitHub.
// Usage : node valider-pack.mjs mon-fichier.json
import { readFileSync } from "node:fs";
const f = process.argv[2];
if (!f) { console.log("Usage : node valider-pack.mjs fichier.json"); process.exit(1); }
let j; try { j = JSON.parse(readFileSync(f, "utf8")); } catch (e) { console.log("ERREUR : fichier JSON invalide —", e.message); process.exit(1); }
const err = [], warn = [];
const E = (m) => err.push(m), W = (m) => warn.push(m);
if (!Array.isArray(j.fiches) || !j.fiches.length) E("« fiches » doit contenir au moins une fiche");
if (!Array.isArray(j.qs) || !j.qs.length) E("« qs » doit contenir au moins une question");
const ids = new Set();
(j.fiches || []).forEach((x, i) => {
  const w = `fiche ${i + 1} (${x && x.t})`;
  if (!x || !x.id || !x.m || !x.t) E(`${w} : id, m (matière) et t (titre) obligatoires`);
  if (x && ids.has(x.id)) E(`${w} : id déjà utilisé`); if (x) ids.add(x.id);
  if (!Array.isArray(x && x.p) || !x.p.length) E(`${w} : p (points à retenir) obligatoire`);
  if (x && !x.me) W(`${w} : pas de méthode (me)`);
});
const seen = new Set(), cats = {};
(j.qs || []).forEach((q, i) => {
  const w = `question ${i + 1}`;
  if (!q || typeof q.q !== "string" || !q.q.trim()) return E(`${w} : texte manquant`);
  if (!Array.isArray(q.o) || q.o.length !== 4) E(`${w} : il faut exactement 4 réponses (la bonne en premier)`);
  else if (new Set(q.o.map((x) => String(x).trim())).size !== 4) E(`${w} : deux réponses identiques`);
  if (!q.e || String(q.e).length < 10) E(`${w} : explication trop courte ou absente`);
  if (!q.c) E(`${w} : matière (c) manquante`);
  const key = (q.s || "") + q.q; if (seen.has(key)) E(`${w} : question en double`); seen.add(key);
  cats[q.c] = (cats[q.c] || 0) + 1;
});
for (const [c, n] of Object.entries(cats)) if (n < 15) W(`matière « ${c} » : ${n} question(s) seulement (minimum conseillé : 15 pour un quiz complet)`);
const fm = new Set((j.fiches || []).map((x) => x.m));
for (const c of Object.keys(cats)) if (!fm.has(c)) W(`matière « ${c} » a des questions mais aucune fiche`);
console.log(`${(j.fiches || []).length} fiche(s), ${(j.qs || []).length} question(s), ${(j.ann || []).length} annale(s), matières : ${Object.keys(cats).join(", ")}`);
warn.forEach((m) => console.log("Attention :", m));
err.forEach((m) => console.log("ERREUR :", m));
console.log(err.length ? `\n${err.length} erreur(s) : à corriger avant l'envoi.` : "\nFichier valide.");
process.exit(err.length ? 1 : 0);
