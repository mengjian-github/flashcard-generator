"use client";

import type { NativeRouteProps } from "./registry";
import { SiteShell } from "@/components/site/SiteChrome";
import FlashcardTool from "./FlashcardTool";
import { SectionCard, SectionInner, faqOf, FaqList, inline, sectionsOf } from "./PageParts";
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
  const toolSection = sections.find((s) => String(s.id) === "tool");
  const rest = sections.filter((s) => String(s.id) !== "tool");
  const hasFaqSection = rest.some((s) => String(s.id) === "faq");

  return (
    <SiteShell config={config} currentPath={route.path}>
      <section id="tool" className="fc-tool" data-section="tool">
        <div className="fc-stage fc-hero-stage">
          <div className="fc-wrap fc-hero">
            <h1 className="fc-h1 fc-h1--hero">{c.h1}</h1>
            <FlashcardTool t={t} />
            {ctas.length > 0 && (
              <div className="fc-hero-ctas">
                {ctas.map((cta, i) => (
                  <a key={i} className="fc-link-quiet" href={cta.href ?? "/"}>
                    {cta.label ?? cta.text}
                  </a>
                ))}
              </div>
            )}
          </div>
        </div>
        <div className="fc-wrap fc-body">
          {toolSection ? (
            <div className="fc-section" data-section="tool-copy">
              <SectionInner section={toolSection} />
            </div>
          ) : null}
          {c.heroText ? <p className="fc-lede fc-lede--body">{inline(String(c.heroText))}</p> : null}
          {rest.map((s, i) => {
            const sid = String(s.id ?? i);
            if (sid === "faq") {
              return (
                <SectionCard key={sid} section={s} index={i}>
                  <FaqList faq={faq} bare />
                </SectionCard>
              );
            }
            return <SectionCard key={sid} section={s} index={i} />;
          })}
          {!hasFaqSection ? <FaqList faq={faq} /> : null}
          <p className="fc-back-top">
            <a href="#tool">Back to the flashcard maker</a>
          </p>
          <p className="fc-back-top">
            <a href="/ai-flashcard-maker-anki/">ai flashcard maker anki</a>
          </p>
        </div>
      </section>
    </SiteShell>
  );
}
