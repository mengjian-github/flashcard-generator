"use client";

import { useState, type ReactNode } from "react";
import type { SiteConfig } from "@/lib/site-config";
import { AccountArea } from "@/components/AccountArea";
import SiteEvents from "@/components/SiteEvents";

type LinkRow = { label?: string; title?: string; href?: string };
type FooterGroup = { title?: string; label?: string; links?: LinkRow[]; items?: LinkRow[] };
type LooseConfig = {
  siteName?: string;
  brandName?: string;
  name?: string;
  nav?: LinkRow[];
  footerGroups?: FooterGroup[];
  footerNote?: string;
  brandLogo?: string | null;
  language?: string;
};

function loose(config: SiteConfig): LooseConfig {
  return (config ?? {}) as unknown as LooseConfig;
}

export function SiteHeader({ config, currentPath = "/" }: { config: SiteConfig; currentPath?: string }) {
  const cfg = loose(config);
  const [open, setOpen] = useState(false);
  const nav = cfg.nav ?? [];
  const name = cfg.brandName ?? cfg.siteName ?? cfg.name ?? "Flashcard Generator";
  const logo = cfg.brandLogo || null;

  const isCurrent = (href?: string) => {
    if (!href) return false;
    const clean = (h: string) => (h.length > 1 ? h.replace(/\/+$/, "") : h);
    return clean(href) === clean(currentPath || "/");
  };

  return (
    <header className="fc-stage" data-site-header>
      <div className="fc-bar">
        <a className="fc-brand" href="/">
          {logo ? <img className="fc-brand-logo" src={logo} alt="" width={34} height={34} /> : null}
          <span className="fc-brand-name">{name}</span>
        </a>
        <nav className="fc-nav" aria-label="Main">
          {nav.map((item, i) => (
            <a
              key={i}
              href={item.href ?? "/"}
              aria-current={isCurrent(item.href) ? "page" : undefined}
              className="fc-nav-link"
            >
              {item.label ?? item.title}
            </a>
          ))}
        </nav>
        <div className="fc-bar-end">
          <AccountArea />
          <button
            type="button"
            className="fc-menu-btn"
            aria-expanded={open}
            aria-controls="fc-drawer"
            onClick={() => setOpen((v) => !v)}
          >
            {open ? "Close" : "Menu"}
          </button>
        </div>
      </div>
      {open && (
        <div id="fc-drawer" className="fc-drawer" onClick={() => setOpen(false)}>
          <nav aria-label="Mobile" className="fc-drawer-nav">
            {nav.map((item, i) => (
              <a
                key={i}
                href={item.href ?? "/"}
                aria-current={isCurrent(item.href) ? "page" : undefined}
                className="fc-drawer-link"
              >
                {item.label ?? item.title}
              </a>
            ))}
          </nav>
          <AccountArea layout="list" />
        </div>
      )}
    </header>
  );
}

export function SiteFooter({ config }: { config: SiteConfig }) {
  const cfg = loose(config);
  const groups = cfg.footerGroups ?? [];
  const name = cfg.brandName ?? cfg.siteName ?? cfg.name ?? "Flashcard Generator";
  const logo = cfg.brandLogo || null;
  return (
    <footer className="fc-footer" data-site-footer>
      <div className="fc-wrap fc-footer-inner">
        <div className="fc-footer-brand">
          <a className="fc-brand fc-brand--footer" href="/">
            {logo ? <img className="fc-brand-logo" src={logo} alt="" width={30} height={30} /> : null}
            <span className="fc-brand-name">{name}</span>
          </a>
          {cfg.footerNote ? <p className="fc-footer-note">{cfg.footerNote}</p> : null}
        </div>
        <div className="fc-footer-groups">
          {groups.map((g, gi) => {
            const links = g.links ?? g.items ?? [];
            return (
              <div key={gi} className="fc-footer-group">
                <h2 className="fc-footer-title">{g.title ?? g.label}</h2>
                <ul>
                  {links.map((l, li) => (
                    <li key={li}>
                      <a href={l.href ?? "/"}>{l.label ?? l.title}</a>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      </div>
    </footer>
  );
}

/** Page shell: skip link, header, one <main id="main">, footer and events. */
export function SiteShell({
  config,
  currentPath,
  children,
}: {
  config: SiteConfig;
  currentPath: string;
  children: ReactNode;
}) {
  return (
    <>
      <a className="ss-skip fc-skip" href="#main">Skip to content</a>
      <SiteHeader config={config} currentPath={currentPath} />
      <main id="main">{children}</main>
      <SiteFooter config={config} />
      <SiteEvents />
    </>
  );
}
