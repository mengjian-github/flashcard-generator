"use client";

import type { NativeRouteProps } from "./registry";
import { SiteShell } from "@/components/site/SiteChrome";
import { SectionCard, faqOf, FaqList, inline, sectionsOf } from "./PageParts";

type LooseContent = { h1?: string; heroText?: string };

export default function CookiesPage({ route, content, config }: NativeRouteProps) {
  const c = content as unknown as LooseContent;
  const sections = sectionsOf(content);
  const faq = faqOf(content);
  return (
    <SiteShell config={config} currentPath={route.path}>
      <div className="fc-wrap fc-doc-head">
        <h1 className="fc-h1">{c.h1}</h1>
        {c.heroText ? <p className="fc-lede">{inline(String(c.heroText))}</p> : null}
      </div>
      <div className="fc-wrap fc-body fc-doc">
        {sections.map((s, i) => (
          <SectionCard key={String(s.id ?? i)} section={s} index={i} />
        ))}
        <FaqList faq={faq} />
      </div>
    </SiteShell>
  );
}
