import type { ComponentType } from "react";
import type { Route, SiteConfig } from "../../lib/site-config";
import type { PageContent } from "../../lib/content";
import QuizletAlternativePage from "./QuizletAlternativePage";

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
  "/quizlet-alternative/": QuizletAlternativePage,
};
