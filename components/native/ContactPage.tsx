"use client";

import { useState, type FormEvent } from "react";
import type { NativeRouteProps } from "./registry";
import { SiteShell } from "@/components/site/SiteChrome";
import { FaqList, SectionCard, faqOf, inline, sectionsOf } from "./PageParts";
import { uiStringsFor } from "@/lib/ui-strings";

type LooseContent = { h1?: string; heroText?: string };

export default function ContactPage({ route, content, config }: NativeRouteProps) {
  const c = content as unknown as LooseContent;
  const t = uiStringsFor("en");
  const sections = sectionsOf(content);
  const faq = faqOf(content);
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error" | "empty">("idle");

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    const name = String(fd.get("name") ?? "").trim();
    const email = String(fd.get("email") ?? "").trim();
    const reference = String(fd.get("reference") ?? "").trim();
    const message = String(fd.get("message") ?? "").trim();
    if (!name || !email || !message) {
      setState("empty");
      return;
    }
    setState("sending");
    try {
      const res = await fetch("/api/contact", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name, email, reference, message }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; stored?: boolean };
      if (res.ok && (data.ok || data.stored)) {
        setState("sent");
        form.reset();
      } else {
        setState("error");
      }
    } catch {
      setState("error");
    }
  }

  const statusText =
    state === "sent" ? t.contactSent : state === "error" ? t.contactError : state === "empty" ? t.contactEmpty : state === "sending" ? t.contactSending : "";

  return (
    <SiteShell config={config} currentPath={route.path}>
      <div className="fc-wrap fc-doc-head">
        <h1 className="fc-h1">{c.h1}</h1>
        {c.heroText ? <p className="fc-lede">{inline(String(c.heroText))}</p> : null}
      </div>
      <div className="fc-wrap fc-body fc-contact">
        <section className="fc-card fc-contact-card" id="contact-form">
          <form data-shipsite-contact onSubmit={onSubmit} className="fc-form" noValidate>
            <div className="fc-field">
              <label htmlFor="ct-name">{t.contactName}</label>
              <input id="ct-name" name="name" type="text" autoComplete="name" required />
            </div>
            <div className="fc-field">
              <label htmlFor="ct-email">{t.contactEmail}</label>
              <input id="ct-email" name="email" type="email" autoComplete="email" required />
            </div>
            <div className="fc-field">
              <label htmlFor="ct-ref">{t.contactReference}</label>
              <input id="ct-ref" name="reference" type="text" />
            </div>
            <div className="fc-field">
              <label htmlFor="ct-message">{t.contactMessage}</label>
              <textarea id="ct-message" name="message" rows={6} required />
            </div>
            <button className="fc-btn fc-btn--primary" type="submit" aria-busy={state === "sending"}>
              {state === "sending" ? t.contactSending : t.contactSubmit}
            </button>
            <p className="fc-status" data-shipsite-status role="status" aria-live="polite">
              {statusText}
            </p>
          </form>
        </section>
        <div className="fc-contact-copy">
          {sections.map((s, i) => (
            <SectionCard key={String(s.id ?? i)} section={s} index={i} />
          ))}
          <FaqList faq={faq} />
        </div>
      </div>
    </SiteShell>
  );
}
