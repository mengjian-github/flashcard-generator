"use client";

// Loads the owner's analytics tags once per page from lib/site-config.json
// (analyticsTags), in the production build only. Renders nothing.
import { useEffect } from "react";
import { siteConfig } from "@/lib/site-config";

type AnalyticsTags = {
  ga4?: string;
  clarity?: string;
  gtm?: string;
  cloudflare?: string;
  plausible?: { src?: string; domain?: string };
};

export function AnalyticsTags() {
  useEffect(() => {
    if (process.env.NEXT_PUBLIC_BUILD_ENV !== "production") return;
    const tags = (siteConfig as unknown as { analyticsTags?: AnalyticsTags }).analyticsTags;
    if (!tags) return;
    const w = window as unknown as Record<string, any>;

    function appendScript(key: string, attrs: Record<string, string>) {
      if (document.head.querySelector(`script[data-shipsite-analytics="${key}"]`)) return;
      const script = document.createElement("script");
      script.setAttribute("data-shipsite-analytics", key);
      for (const [name, value] of Object.entries(attrs)) script.setAttribute(name, value);
      document.head.appendChild(script);
    }

    if (tags.ga4) {
      w.dataLayer = w.dataLayer || [];
      w.gtag = function () {
        w.dataLayer.push(arguments);
      };
      w.gtag("js", new Date());
      w.gtag("config", tags.ga4);
      appendScript("ga4", {
        async: "",
        src: `https://www.googletagmanager.com/gtag/js?id=${tags.ga4}`,
      });
    }

    if (tags.clarity) {
      w.clarity = w.clarity || function () {
        (w.clarity.q = w.clarity.q || []).push(arguments);
      };
      appendScript("clarity", {
        async: "",
        src: `https://www.clarity.ms/tag/${tags.clarity}`,
      });
    }

    if (tags.gtm) {
      w.dataLayer = w.dataLayer || [];
      w.dataLayer.push({ "gtm.start": Date.now(), event: "gtm.js" });
      appendScript("gtm", {
        async: "",
        src: `https://www.googletagmanager.com/gtm.js?id=${tags.gtm}`,
      });
    }

    if (tags.cloudflare) {
      appendScript("cloudflare", {
        async: "",
        src: "https://static.cloudflareinsights.com/beacon.min.js",
        "data-cf-beacon": JSON.stringify({ token: tags.cloudflare }),
      });
    }

    const plausibleSrc = tags.plausible?.src;
    if (typeof plausibleSrc === "string" && plausibleSrc) {
      try {
        if (new URL(plausibleSrc).protocol === "https:") {
          appendScript("plausible", {
            defer: "",
            src: plausibleSrc,
            "data-domain": tags.plausible?.domain ?? "",
          });
        }
      } catch {
        // Skip an invalid Plausible address.
      }
    }
  }, []);

  return null;
}
