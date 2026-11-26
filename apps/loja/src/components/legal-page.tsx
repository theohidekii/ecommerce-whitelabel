import { buildLegalPage, type LegalKind } from "@skale/core";
import { getStoreConfig } from "@/lib/store-config";

export async function LegalPage({ kind }: { kind: LegalKind }) {
  const page = buildLegalPage(kind, await getStoreConfig());
  return (
    <article className="max-w-prose space-y-6">
      <h1 className="text-3xl font-semibold text-balance">{page.title}</h1>
      {page.sections.map((section, index) => (
        <section key={index} className="space-y-3">
          {section.heading && <h2 className="text-xl font-semibold">{section.heading}</h2>}
          {section.paragraphs.map((paragraph, position) => (
            // Texto puro: nada do banco é interpretado como HTML.
            <p key={position} className="whitespace-pre-line">
              {paragraph}
            </p>
          ))}
        </section>
      ))}
    </article>
  );
}
