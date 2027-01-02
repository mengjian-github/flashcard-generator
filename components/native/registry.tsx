import type { ComponentType } from "react";
import type { Route, SiteConfig } from "../../lib/site-config";
import type { PageContent } from "../../lib/content";
import QuizletAlternativePage from "./QuizletAlternativePage";
import HomePage from "./HomePage";
import AiFlashcardMakerAnkiPage from "./AiFlashcardMakerAnkiPage";
import PricingPage from "./PricingPage";
import ContactPage from "./ContactPage";
import PrivacyPage from "./PrivacyPage";
import TermsPage from "./TermsPage";
import CookiesPage from "./CookiesPage";
import RefundPage from "./RefundPage";

// Props every native route component receives from PageRenderer. Kept here so
// page components and the platform renderer share one contract.
export type NativeRouteProps = {
  route: Route;
  content: PageContent;
  config: SiteConfig;
};

// Static map of natively authored page components by route path. PageRenderer
// reads this map only; a route without an entry here falls back to the
// platform's native_route_missing error at render time.
export const nativeRoutes: Record<string, ComponentType<NativeRouteProps>> = {
  "/": HomePage,
  "/ai-flashcard-maker-anki/": AiFlashcardMakerAnkiPage,
  "/quizlet-alternative/": QuizletAlternativePage,
  "/pricing/": PricingPage,
  "/contact/": ContactPage,
  "/privacy/": PrivacyPage,
  "/terms/": TermsPage,
  "/cookies/": CookiesPage,
  "/refund/": RefundPage,
};
