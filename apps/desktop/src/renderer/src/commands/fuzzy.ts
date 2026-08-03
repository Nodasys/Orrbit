/** Lightweight fuzzy score: subsequence match with word-boundary bonus. */

function normalize(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "");
}

export function fuzzyScore(query: string, ...fields: string[]): number {
  const q = normalize(query).trim();
  if (!q) return 1;
  const hay = normalize(fields.filter(Boolean).join(" "));
  if (!hay) return 0;
  if (hay.includes(q)) return 100 + (hay.startsWith(q) ? 20 : 0) - Math.min(hay.length, 40);

  let qi = 0;
  let score = 0;
  let consecutive = 0;
  for (let i = 0; i < hay.length && qi < q.length; i += 1) {
    if (hay[i] === q[qi]) {
      qi += 1;
      consecutive += 1;
      score += 2 + consecutive;
    } else {
      consecutive = 0;
    }
  }
  return qi === q.length ? score : 0;
}
