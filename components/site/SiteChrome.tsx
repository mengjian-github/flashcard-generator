"use client";

import { useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import type { SiteConfig } from "@/lib/site-config";
import { AccountArea } from "@/components/AccountArea";
import { SiteEvents } from "@/components/SiteEvents";

function cleanPath(h: string) {
  return h.length > 1 ? h.replace(/\/+$/, "") : h;
}

export function SiteHeader({
  config,
  currentPath,
}: {
  config: SiteConfig;
  currentPath?: string;
}) {
  const pathname = usePathname();
  const here = currentPath || pathname || "/";
  const [open, setOpen] = useState(false);
  const nav = config.nav ?? [];
  const name = config.brandName || config.siteName || "Flashcard Generator";
  const logo = config.brandLogo || null;

  const isCurrent = (href?: string) => {
    if (!href) return false;
    return cleanPath(href) === cleanPath(here);
  };

  return (
    <header className="fc-stage" data-site-header>
      <div className="fc-bar">
        <a className="fc-brand" href="/">
          {logo ? (
            <img className="brand-logo fc-brand-logo" src={logo} alt="" width={34} height={34} />
          ) : null}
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
              {item.label}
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
                {item.label}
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
  const groups = config.footerGroups ?? [];
  const name = config.brandName || config.siteName || "Flashcard Generator";
  const logo = config.brandLogo || null;
  return (
    <footer className="fc-footer" data-site-footer>
      <div className="fc-wrap fc-footer-inner">
        <div className="fc-footer-brand">
          <a className="fc-brand fc-brand--footer" href="/">
            {logo ? (
              <img className="brand-logo fc-brand-logo" src={logo} alt="" width={30} height={30} />
            ) : null}
            <span className="fc-brand-name">{name}</span>
          </a>
          {config.footerNote ? <p className="fc-footer-note">{config.footerNote}</p> : null}
        </div>
        <div className="fc-footer-groups">
          {groups.map((g, gi) => (
            <div key={gi} className="fc-footer-group">
              <h2 className="fc-footer-title">{g.title}</h2>
              <ul>
                {(g.links ?? []).map((l, li) => (
                  <li key={li}>
                    <a href={l.href ?? "/"}>{l.label}</a>
                  </li>
                ))}
              </ul>
            </div>
          ))}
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
      <a className="ss-skip fc-skip" href="#main">
        Skip to content
      </a>
      <SiteHeader config={config} currentPath={currentPath} />
      <main id="main">{children}</main>
      <SiteFooter config={config} />
      <SiteEvents />
    </>
  );
}
