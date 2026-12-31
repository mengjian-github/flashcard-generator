"use client";

import type { NativeRouteProps } from "./registry";
import { SiteShell } from "@/components/site/SiteChrome";
import FlashcardTool from "./FlashcardTool";
import { SectionCard, faqOf, FaqList, inline, sectionsOf } from "./PageParts";
import { uiStringsFor } from "@/lib/ui-strings";

type HomeContent = {
  h1?: string;
  heroText?: string;
  ctas?: { label?: string; href?: string; text?: string }[];
};

export default function HomePage({ route, content, config }: NativeRouteProps) {
  const c = content as unknown as HomeContent;
  const t = uiStringsFor(String((config as unknown as { language?: string })?.language ?? "en"));
  const sections = sectionsOf(content);
  const faq = faqOf(content);
  const ctas = Array.isArray(c.ctas) ? c.ctas : [];

  return (
    <SiteShell config={config} currentPath={route.path}>
      <section className="fc-stage fc-hero-stage">
        <div className="fc-wrap fc-hero">
          <h1 className="fc-h1 fc-h1--hero">{c.h1}</h1>
          <FlashcardTool t={t} />
          {ctas.length > 0 && (
            <div className="fc-hero-ctas">
              {ctas.map((cta, i) => (
                <a key={i} className={i === 0 ? "fc-link-quiet" : "fc-link-quiet"} href={cta.href ?? "/"}>
                  {cta.label ?? cta.text}
                </a>
              ))}
            </div>
          )}
        </div>
      </section>
      <div className="fc-wrap fc-body">
        {c.heroText ? <p className="fc-lede fc-lede--body">{inline(String(c.heroText))}</p> : null}
        {sections.map((s, i) => (
          <SectionCard key={String(s.id ?? i)} section={s} index={i} />
        ))}
        <FaqList faq={faq} />
        <p className="fc-back-top">
          <a href="#tool">Back to the flashcard maker</a>
        </p>
      </div>
    </SiteShell>
  );
}
