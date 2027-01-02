"use client";

import { useState } from "react";
import type { NativeRouteProps } from "./registry";
import { SiteShell } from "@/components/site/SiteChrome";
import { SectionCard, faqOf, FaqList, inline, sectionsOf, TableBlock } from "./PageParts";
import { uiStringsFor } from "@/lib/ui-strings";

type Cta = { label?: string; href?: string; text?: string; product?: string };
type PricingContent = { h1?: string; heroText?: string; ctas?: Cta[] };

type Tier = {
  id: string;
  name: string;
  monthlyId: string;
  yearlyId: string;
  monthly: string;
  yearly: string;
  yearlyNote: string;
  features: string[];
  note: string;
  recommended?: boolean;
};

const TIERS: Tier[] = [
  {
    id: "free",
    name: "Free",
    monthlyId: "",
    yearlyId: "",
    monthly: "$0",
    yearly: "$0",
    yearlyNote: "No sign-up and no payment",
    features: [
      "Edit, study and re-drill missed cards",
      "Basic CSV export",
      "One short document, short notes",
    ],
    note: "One short document · short notes · basic CSV",
  },
  {
    id: "pro",
    name: "Pro",
    monthlyId: "pro",
    yearlyId: "pro-annual",
    monthly: "$7.99",
    yearly: "$79.90",
    yearlyNote: "$6.66 a month, billed $79.90 a year",
    features: [
      "Up to 200 pages per document",
      "250,000 characters per deck",
      "5 documents per deck, merged",
      "50 saved decks",
      "Custom card templates",
      "Anki-importable TSV export",
    ],
    note: "200 pages · 250,000 characters · 5 documents · 50 decks",
    recommended: true,
  },
  {
    id: "studio",
    name: "Studio",
    monthlyId: "studio",
    yearlyId: "studio-annual",
    monthly: "$14.99",
    yearly: "$149.90",
    yearlyNote: "$12.49 a month, billed $149.90 a year",
    features: [
      "Up to 500 pages per document",
      "600,000 characters per deck",
      "15 documents per deck",
      "200 saved decks",
      "Everything in Pro",
    ],
    note: "500 pages · 600,000 characters · 15 documents · 200 decks",
  },
];

export default function PricingPage({ route, content, config }: NativeRouteProps) {
  const c = content as unknown as PricingContent;
  const sections = sectionsOf(content);
  const faq = faqOf(content);
  const t = uiStringsFor(String((config as unknown as { language?: string })?.language ?? "en"));
  const [billing, setBilling] = useState<"monthly" | "yearly">("monthly");

  const comparison = sections.find((s) => s.id === "comparison");
  const otherSections = sections.filter((s) => s.id !== "comparison" && s.id !== "plans" && s.id !== "faq");
  const plansSection = sections.find((s) => s.id === "plans");
  const faqIntro = sections.find((s) => s.id === "faq");

  return (
    <SiteShell config={config} currentPath={route.path}>
      <div className="fc-wrap fc-price-head">
        <h1 className="fc-h1">{c.h1}</h1>
        {c.heroText ? <p className="fc-lede">{inline(String(c.heroText))}</p> : null}
      </div>

      <div className="fc-wrap fc-price-wrap">
        <div className="fc-billing" role="group" aria-label="Billing period">
          <button
            type="button"
            className="fc-billing-btn"
            aria-pressed={billing === "monthly"}
            onClick={() => setBilling("monthly")}
          >
            Monthly
          </button>
          <button
            type="button"
            className="fc-billing-btn"
            aria-pressed={billing === "yearly"}
            onClick={() => setBilling("yearly")}
          >
            Yearly
          </button>
        </div>

        <div className="fc-plans">
          {TIERS.map((tier) => {
            if (tier.id === "free") {
              return (
                <div key="free" className="fc-plan" data-plan="free">
                  <div className="fc-plan-top">
                    <h2 className="fc-plan-name">{tier.name}</h2>
                  </div>
                  <p className="fc-plan-price">
                    <span className="fc-plan-amount">{tier.monthly}</span>
                  </p>
                  <p className="fc-plan-terms">Free forever</p>
                  <ul className="fc-plan-list">
                    {tier.features.map((f, i) => (
                      <li key={i}>{f}</li>
                    ))}
                  </ul>
                  <a className="fc-btn fc-btn--ghost fc-plan-cta" href="/#tool">
                    Generate a free deck
                  </a>
                  <p className="fc-plan-note">{tier.note}</p>
                </div>
              );
            }
            return (["monthly", "yearly"] as const).map((mode) => {
              const price = mode === "monthly" ? tier.monthly : tier.yearly;
              const productId = mode === "monthly" ? tier.monthlyId : tier.yearlyId;
              const active = billing === mode;
              return (
                <div
                  key={`${tier.id}-${mode}`}
                  className={`fc-plan${tier.recommended ? " fc-plan--rec" : ""}`}
                  data-plan={tier.id}
                  data-billing={mode}
                  style={active ? undefined : { display: "none" }}
                >
                  <div className="fc-plan-top">
                    <h2 className="fc-plan-name">{tier.name}</h2>
                    {tier.recommended ? <span className="fc-plan-badge">{t.recommended}</span> : null}
                  </div>
                  <p className="fc-plan-price">
                    <span className="fc-plan-amount">{price}</span>
                    <span className="fc-plan-period">{mode === "monthly" ? "/mo" : "/yr"}</span>
                  </p>
                  <p className="fc-plan-terms">
                    {mode === "monthly" ? `Billed ${price} each month · cancel anytime` : tier.yearlyNote}
                  </p>
                  <ul className="fc-plan-list">
                    {tier.features.map((f, i) => (
                      <li key={i}>{f}</li>
                    ))}
                  </ul>
                  <a
                    className="fc-btn fc-btn--primary fc-plan-cta"
                    href={`/api/pay/checkout?plan=${productId}`}
                    data-shipsite-checkout
                    data-product={productId}
                    data-shipsite-cta
                    data-shipsite-moment="page"
                    data-shipsite-offer={productId}
                  >
                    {`Get ${tier.name} ${mode === "monthly" ? "monthly" : "yearly"}`}
                  </a>
                  <p className="fc-plan-note">{tier.note}</p>
                </div>
              );
            });
          })}
        </div>

        {plansSection ? (
          <section className="fc-section fc-price-section" data-section="plans">
            <h2 className="fc-h2">{plansSection.title}</h2>
            <p>{inline(String(plansSection.body ?? ""))}</p>
          </section>
        ) : null}

        {comparison ? (
          <section id="comparison" className="fc-section fc-price-section" data-section="comparison">
            <h2 className="fc-h2">{comparison.title}</h2>
            <p>{inline(String(comparison.body ?? ""))}</p>
            {comparison.table ? <TableBlock table={comparison.table} /> : null}
          </section>
        ) : null}

        {otherSections.map((s, i) => (
          <SectionCard key={String(s.id ?? i)} section={s} index={i} />
        ))}

        {faqIntro ? (
          <section id="faq" className="fc-section fc-price-section" data-section="faq">
            <h2 className="fc-h2">{inline(String(faqIntro.title ?? ""))}</h2>
            <p>{inline(String(faqIntro.body ?? ""))}</p>
            <FaqList faq={faq} bare />
          </section>
        ) : (
          <div className="fc-wrap fc-price-faq">
            <FaqList faq={faq} />
          </div>
        )}
        <p className="fc-back-top">
          <a href="/#tool">Make a free deck now</a>
        </p>
        <p className="fc-back-top">
          <a href="/ai-flashcard-maker-anki/">ai flashcard maker anki</a>
        </p>
      </div>
    </SiteShell>
  );
}
