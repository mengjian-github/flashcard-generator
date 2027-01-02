"use client";

import type { NativeRouteProps } from "./registry";
import { SiteShell } from "@/components/site/SiteChrome";
import { SectionCard, faqOf, FaqList, inline, sectionsOf } from "./PageParts";

type CompareContent = {
  h1?: string;
  heroText?: string;
  ctas?: { label?: string; href?: string; text?: string; primary?: boolean }[];
};

export default function QuizletAlternativePage({ route, content, config }: NativeRouteProps) {
  const c = content as unknown as CompareContent;
  const sections = sectionsOf(content);
  const faq = faqOf(content);
  const ctas = Array.isArray(c.ctas) ? c.ctas : [];
  const hasFaqSection = sections.some((s) => String(s.id) === "faq");

  return (
    <SiteShell config={config} currentPath={route.path}>
      <section id="compare" className="fc-tool" data-section="compare">
        <div className="fc-stage fc-hero-stage">
          <div className="fc-wrap fc-hero">
            <h1 className="fc-h1 fc-h1--hero">{c.h1}</h1>
            {ctas.length > 0 && (
              <div className="fc-hero-ctas">
                {ctas.map((cta, i) => (
                  <a
                    key={i}
                    className={cta.primary ? "ss-primary" : "fc-link-quiet"}
                    href={cta.href ?? "/"}
                  >
                    {cta.label ?? cta.text}
                  </a>
                ))}
              </div>
            )}
          </div>
        </div>
        <div className="fc-wrap fc-body">
          {c.heroText ? <p className="fc-lede fc-lede--body">{inline(String(c.heroText))}</p> : null}
          {sections.map((s, i) => {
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
            <a href="/">Back to Flashcard Generator</a>
          </p>
          <p className="fc-back-top">
            <a href="/ai-flashcard-maker-anki/">AI flashcard maker for Anki</a>
          </p>
        </div>
      </section>
    </SiteShell>
  );
}
