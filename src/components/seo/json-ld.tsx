export type JsonLdData = Record<string, unknown> & { "@type"?: string };

export function JsonLd({ data }: { data: JsonLdData }) {
  // Escape `<` so a value containing "</script>" cannot break out of the tag.
  // JSON.stringify alone does not do this, and the payload includes translated
  // copy, which is exactly the kind of string that changes without review.
  const json = JSON.stringify(data).replace(/</g, "\\u003c");
  return (
    <script
      type="application/ld+json"
      // biome-ignore lint/security/noDangerouslySetInnerHtml: JSON-LD requires inline serialized JSON
      dangerouslySetInnerHTML={{ __html: json }}
    />
  );
}
