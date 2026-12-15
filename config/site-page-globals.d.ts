/**
 * The page globals of the site's classic scripts, so tsconfig.ui.json can check them: the Home and
 * About pages' scripts (site/assets/pages/js/, loaded by <script src> into one page scope) and the
 * shared header's script (site/assets/site/site-chrome.js). Declarations only: nothing here exists at
 * run time, and nothing here is served (it sits outside site/).
 *
 * GSAP and its ScrollTrigger plugin are the vendored 01-gsap-3.15.0.min.js and
 * 02-scrolltrigger-3.15.0.min.js. They are typed only as far as these scripts call them. They are
 * there only when those files loaded, so every script tests window.gsap (and window.ScrollTrigger)
 * before it uses them.
 */

/** What a GSAP call animates: an element, a list of them, or nothing found (GSAP ignores it). */
type GsapTarget = Element | ArrayLike<Element> | null;
/** A GSAP vars object: the properties to animate and the options (duration, ease, scrollTrigger, ...). */
type GsapVars = { [name: string]: unknown };
/** Where a tween sits on a timeline: seconds, or a relative position such as '-=.42'. */
type GsapPosition = number | string;

interface GsapTimeline {
  from(target: GsapTarget, vars: GsapVars, position?: GsapPosition): GsapTimeline;
  to(target: GsapTarget, vars: GsapVars, position?: GsapPosition): GsapTimeline;
  fromTo(target: GsapTarget, fromVars: GsapVars, toVars: GsapVars, position?: GsapPosition): GsapTimeline;
  call(callback: () => void): GsapTimeline;
}

interface GsapMatchMedia {
  add(query: string, setup: () => void): GsapMatchMedia;
}

interface GsapStatic {
  registerPlugin(...plugins: unknown[]): void;
  config(options: { nullTargetWarn?: boolean }): void;
  set(target: GsapTarget, vars: GsapVars): unknown;
  to(target: GsapTarget, vars: GsapVars): unknown;
  fromTo(target: GsapTarget, fromVars: GsapVars, toVars: GsapVars): unknown;
  timeline(vars?: GsapVars): GsapTimeline;
  matchMedia(): GsapMatchMedia;
  killTweensOf(target: GsapTarget): void;
}

interface ScrollTriggerStatic {
  create(vars: GsapVars): unknown;
  refresh(): void;
}

declare var gsap: GsapStatic;
declare var ScrollTrigger: ScrollTriggerStatic;

interface Window {
  /**
   * Staggers the collapsed menu's items in as it opens: set by 09-animations.js on Home and About,
   * called by site-chrome.js when it is there.
   */
  civgraphAnimateMenu?: (open: boolean, nav: Element) => void;
}
