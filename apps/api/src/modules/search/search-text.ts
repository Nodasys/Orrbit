/** Lowercased, accent-free form, so "defilement" finds "Défilement". */
export function foldForSearch(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
}

/** A window of the text around the first match, with ellipses where it was cut. */
export function excerpt(text: string, query: string, max = 140): string {
  const index = foldForSearch(text).indexOf(foldForSearch(query));
  if (index === -1) return text.slice(0, max);
  const start = Math.max(0, index - 40);
  return `${start > 0 ? "…" : ""}${text.slice(start, start + max)}${text.length > start + max ? "…" : ""}`;
}
