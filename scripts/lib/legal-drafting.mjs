/**
 * Prompt 70 P0-2: internal drafting notes ("the operator must confirm …")
 * must never reach a public legal page again. The English phrases cover every
 * `prepkit.legal` string. Translations do not contain the English words, so
 * each locale also has the markers its removed notes used, and every key that
 * once carried a note must keep the English sentence count: a note that comes
 * back as an extra sentence in one locale breaks the count.
 */
export const DRAFTING_EN =
  /operator must|\bcounsel\b|without that review|requires? operator|operator confirmation|proposed lawful bases|must approve|must be confirmed by|await(?:s|ing)? operator|needs operator|require confirmed|requires? human review|to be confirmed/i;
export const DRAFTING_MARKERS = {
  es: /El operador debe|el operador debe|requieren confirmación|requieren información confirmada|revisión del operador|y asesoría/,
  fr: /L’opérateur doit|l’opérateur doit|doivent être confirmé|doit être confirmé par l’opérateur|restent à confirmer|revue de l’opérateur|opérateur\/juriste/,
  de: /Betreiber muss|Betreiber müssen|benötigen Bestätigung|noch zu bestätigen|Betreiberprüfung|Betreiber- und Rechtsprüfung|benötigen bestätigte Angaben/,
  ar: /يجب أن يؤكد المشغّل|على المشغّل اعتماد|تحتاج تأكيد|تحتاج إلى تأكيد|مراجعة المشغّل|بواسطة المشغّل|معلومات مؤكدة/,
  ru: /[Оо]ператор должен|требуют подтверждения|требуют оператора|проверки оператора/,
  zh: /运营者须|运营方确认|须经确认|期限待确认|运营者审查|法律顾问确认|未经审查/,
  ja: /運営者による確認|運営者確認|運営者と法務の確認|運営者による合理的期間|期間は未確認|確認前に/,
};
/** Keys whose drafting notes were removed; [slug, section]. */
export const DRAFTING_WATCHED = [
  ["terms", 2],
  ["privacy", 0],
  ["privacy", 1],
  ["privacy", 3],
  ["privacy", 4],
  ["contact", 0],
  ["contact", 1],
  ["security", 0],
  ["security", 1],
  ["open-source", 0],
  ["about", 1],
  ["sub-processors", 1],
  ["takedown", 1],
];
export function sentenceCount(text) {
  const plain = text
    .replaceAll("/.well-known/security.txt", "X")
    .replace(/\d+\.\d+/g, "N");
  return (plain.match(/[.!?؟](?=\s|$)|。/g) ?? []).length;
}
/** Drafting-note findings for one locale's `prepkit.legal` catalog. */
export function draftingProblems(locale, legal, english) {
  const problems = [];
  const walk = (node, path) => {
    if (typeof node === "string") {
      if (DRAFTING_EN.test(node))
        problems.push(`${path}: English drafting note`);
      const marker = DRAFTING_MARKERS[locale];
      if (
        marker &&
        path.startsWith("pages.") &&
        !path.startsWith("pages.changelog.") &&
        marker.test(node)
      )
        problems.push(`${path}: drafting note`);
      return;
    }
    if (node && typeof node === "object")
      for (const [key, value] of Object.entries(node))
        walk(value, path ? `${path}.${key}` : key);
  };
  walk(legal, "");
  for (const [slug, index] of DRAFTING_WATCHED) {
    const body = legal.pages?.[slug]?.sections?.[index]?.body ?? "";
    const want = sentenceCount(english.pages[slug].sections[index].body);
    if (sentenceCount(body) !== want)
      problems.push(
        `pages.${slug}.sections.${index}.body: ${sentenceCount(body)} sentences, expected ${want}`,
      );
  }
  return problems;
}
