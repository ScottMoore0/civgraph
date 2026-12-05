// The page scope the STV viewer's classic scripts share (packages/map/stv-viewer/, its own project:
// tsconfig.project.stv-viewer.json; w41-r7-stv, 5 Dec 2026). They are loaded by URL, one after
// another, into the map app's page and import nothing: what the host page and the jQuery shim
// (packages/map/src/jquery-shim.js) give them, and what they give each other, are globals, declared
// here. stages2.js is a plain script, so its top-level functions are globals to the checker as they
// are in the page; the other three are wrapped, and set one global each. Types only.

// ---- An election file (data/elections-source/data/elections/<body>/<date>/<constituency>.json) ----

/** A field as the files have it: a JSON string or number (empty, or absent, in older files). */
type FileValue = string | number | null | undefined;

/** One row of a count group: one candidate at one count. */
interface CountRow {
  Candidate_Id: FileValue;
  Count_Number: FileValue;
  candidateName?: FileValue;
  Firstname?: FileValue;
  Surname?: FileValue;
  Party_Name?: FileValue;
  Party_Colour?: FileValue;
  Candidate_First_Pref_Votes?: FileValue;
  Total_Votes?: FileValue;
  Transfers?: FileValue;
  Status?: FileValue;
  Occurred_On_Count?: FileValue;
  [field: string]: unknown;
}

/** A contest's header: its quota, poll and seats. */
interface CountInfo {
  Constituency_Name?: FileValue;
  Number_Of_Seats?: FileValue;
  Quota?: FileValue;
  Total_Electorate?: FileValue;
  Total_Poll?: FileValue;
  Valid_Poll?: FileValue;
  Spoiled?: FileValue;
  [field: string]: unknown;
}

/** An election file, as the viewer reads it. */
interface ElectionPayload {
  Constituency: { countGroup: CountRow[]; countInfo: CountInfo; is_forum_election?: boolean; forum?: NonNullable<ForumSource['forum']>; [field: string]: unknown };
}

/** The elections index (elections_index.json). */
interface ElectionsIndex {
  bodies: Array<{ name: string; dates: Array<{ date: string; constituencies: string[] }> }>;
}

// ---- election_viewer.js ----

/** What election_viewer.js sets as the global ElectionViewer. */
interface ElectionViewerApi {
  init: (options?: { dataBasePath?: string } | null) => Promise<ElectionsIndex>;
  show: (body: string, date: string, constituency: string, container: ViewerResultsContainer) => Promise<ElectionPayload>;
  showNIResults: (body: string, date: string, container: HTMLElement) => Promise<void>;
  getIndex: () => Promise<ElectionsIndex>;
  buildSelector: (container: HTMLElement, onSelect: (body: string, date: string, constituency: string) => void) => void;
  buildResultsTable: (payload: ElectionPayload) => string;
  buildPreviewCard: (payload: ElectionPayload, containerId: string | null) => string | undefined;
  loadElection: (body: string, date: string, constituency: string) => Promise<ElectionPayload>;
  slugify: (text: unknown) => string;
}
/** The element ElectionViewer.show draws into, with the election it drew. */
type ViewerResultsContainer = HTMLElement & { _electionPayload?: ElectionPayload };

// ---- animation_preview_manager.js ----

/** What the preview manager keeps for a count's toggle while its animation starts. */
interface ToggleState { index: number; startedNotified: boolean; stopQueued: boolean }
/** What the preview manager keeps on a preview's container. */
interface PreviewData {
  clones: Node[] | null;
  triggerCleanup: Array<() => void>;
  stopCleanup: (() => void) | null;
  toggleState: ToggleState | null;
  isActive: boolean;
  restore: PreviewRestoreRun;
}
type PreviewContainer = HTMLElement & { __animationPreviewData?: PreviewData };
/** Starts the animation in the container: false (or a promise of false) when it could not. */
type StartAnimation = (container: PreviewContainer, election: unknown, index: number) => unknown;
interface ManagerOptions {
  startAnimation?: StartAnimation;
  resolveElection?: (index: number) => unknown;
  updateToggle?: (index: number, active: boolean) => void;
  onError?: (err: unknown) => void;
}
interface PreviewManager {
  initialize: (root?: ParentNode | null) => void;
  startFromToggle: (container: PreviewContainer, index: number, election?: unknown) => Promise<boolean>;
  handleStopped: (container: PreviewContainer) => void;
  restorePreview: (container: PreviewContainer) => void;
  startFromPreview: (container: PreviewContainer, index: number) => Promise<boolean>;
}

// ---- What the host page hands the scripts (packages/map/app/election-manager.js) ----

/** The shared formatter's number writer (packages/core/src/format.js), as globalThis.civgraphFormat. */
interface ViewerFormat { siteNumber: (value: number) => string }
/**
 * The viewer's colours, as globalThis.civgraphViewerColours: the colours registry's `viewer` palette
 * (data/registries/colours.json) by role, and the parties registry's `viewer` table as [label, colour]
 * rows (packages/map/src/views/colours.mjs VIEWER_COLOURS).
 */
interface ViewerColours {
  parties?: ReadonlyArray<readonly [string, string]>;
  voteInk?: string; voteInkShadow?: string; unknownParty?: string; partyFallback?: string;
  nonTransferable?: string; noVoteBar?: string; noVoteLabel?: string; spoiledLabel?: string;
  [role: string]: unknown;
}

// ---- The global scope ----

interface Window {
  computeRecipientSliceGeometry?: typeof computeRecipientSliceGeometry;
  /** Set while the count animation is paused mid-frame: the jQuery shim holds its tweens. */
  __evAnimationPaused?: boolean;
  ElectionAnimationPreview?: { init: (root?: ParentNode | null, results?: unknown) => void };
  ElectionViewer?: ElectionViewerApi;
  // Hooks the scripts look for and use when a page provides them; none does today.
  VIEWER_STATE?: { results?: unknown };
  formatNumberWithDash?: (value: unknown) => string;
  buildElectionAnimationData?: (election: unknown) => PreviewDataSet | null;
  renderAnimationPreview?: (container: HTMLElement, payload: ElectionPayload) => void;
}

/** The global object as the UMD wrappers see it (self, or the script's this): what they set on it. */
type StvViewerRoot = typeof globalThis & {
  ElectionAnimationPreviewManager?: { createManager: (options?: ManagerOptions | null) => PreviewManager };
  ElectionViewer?: ElectionViewerApi;
};

declare var civgraphFormat: ViewerFormat | undefined;
declare var civgraphViewerColours: ViewerColours | undefined;
/** The viewer's state machines (state-machines.mjs), handed over by the host like the two above. */
type ViewerMachines = typeof import('./state-machines.mjs').VIEWER_MACHINES;
declare var civgraphViewerMachines: ViewerMachines | undefined;
/** A forum count's playback (FORUM_PLAYBACK): stopped, playing or frozen. */
type ForumPlaybackRun = ReturnType<ViewerMachines['forumPlayback']['start']>;
/** A preview card's restore (PREVIEW_RESTORE): idle, restoring, restored or empty. */
type PreviewRestoreRun = ReturnType<ViewerMachines['previewRestore']['start']>;

// ---- animation_preview.js ----

/** A count preview's data (what a page's buildElectionAnimationData gives). */
interface PreviewDataSet {
  candidates: Array<{ name?: unknown; party?: unknown; colour?: string; votes?: unknown[] }>;
  maxVote?: number;
  meta?: { quota?: unknown };
}
/** An election as a page's results list gives it to the preview: the fields it labels the button with. */
interface PreviewElection { heading?: unknown; date_full?: string; date?: string; constituency_value?: string; constituency?: string }

// ---- The jQuery shim (packages/map/src/jquery-shim.js), as stages2.js calls it ----

/** An element the shim wraps. */
type ShimEl = HTMLElement;
type ShimCallback = (this: ShimEl) => void;
type ShimHandler = (this: ShimEl, event: Event) => void;
interface ShimAnimateOptions { duration?: number; start?: ShimCallback; complete?: ShimCallback }
/** A set of elements, as the shim's $Set class answers (only the methods stages2.js calls). */
interface ShimSet {
  readonly length: number;
  readonly [index: number]: ShimEl | undefined;
  text(): string;
  text(value: string | number): this;
  html(): string;
  html(value: string): this;
  css(prop: string): string | undefined;
  css(prop: string, value: string | number): this;
  css(props: Record<string, string | number>): this;
  width(): number;
  width(value: number | string): this;
  height(): number;
  height(value: number | string): this;
  show(): this;
  hide(): this;
  addClass(names: string): this;
  removeClass(names: string): this;
  hasClass(name: string): boolean;
  toggleClass(name: string, force?: boolean): this;
  on(event: string, handler: ShimHandler): this;
  off(event?: string): this;
  click(handler?: ShimHandler): this;
  append(content: string | ShimSet | Node): this;
  empty(): this;
  remove(): this;
  appendTo(target: string | ShimSet | ShimEl): this;
  data(key: string): unknown;
  data(key: string, value: unknown): this;
  removeData(key: string): this;
  attr(name: string): string | null | undefined;
  attr(name: string, value: string | number): this;
  find(selector: string): ShimSet;
  filter(selectorOrFn?: string | ((this: ShimEl, i: number, el: ShimEl) => unknown)): ShimSet;
  stop(clearQueue?: boolean, jumpToEnd?: boolean): this;
  delay(ms?: number): this;
  animate(props: Record<string, string | number>, durationOrOpts?: number | ShimAnimateOptions | null,
    easingOrCallback?: string | ShimCallback, callback?: ShimCallback): this;
  each(fn: (this: ShimEl, i: number, el: ShimEl) => void): this;
}
interface ShimStatic {
  (selectorOrHtml?: string | Node | ShimSet | null): ShimSet;
  /** One synchronous request (the election the host preloaded, or a fetch): fail runs at once if it failed. */
  ajax(opts: { url?: string; success?: (data: unknown) => void; [option: string]: unknown }):
    { fail: (fn: ((xhr: { status: number; statusText: string }) => void) | undefined) => unknown };
  preloadElectionData(data: unknown): void;
  clearPreloadedData(): void;
}
declare var $: ShimStatic;

// ---- stages2.js: a list (D'Hondt) count, as the forum files have it ----

interface ForumListCandidate { rank?: unknown; name?: string }
interface ForumRow { party?: string; votes?: unknown; vote_share?: unknown; party_colour?: string; list_candidates?: ForumListCandidate[] }
interface ForumSequenceItem { party?: string; round?: unknown; seat_number?: unknown; candidate_rank?: unknown; candidate_name?: string; quotient?: unknown }
interface ForumSource { forum?: { rows?: ForumRow[]; sequence?: ForumSequenceItem[]; totals?: { is_regional_listing?: boolean; seat_total?: unknown; valid_total?: unknown } } }
/** A party of a list count, with what it shows at each count. */
interface ForumParty {
  name: string;
  token: string;
  baseVotes: number;
  voteShare: number | null;
  colour: string;
  listCandidates: ForumListCandidate[];
  displayTimeline: number[];
  shareTimeline: Array<number | null>;
  seatBeforeTimeline: number[];
  seatAfterTimeline: number[];
  seatTimeline: number[];
  candidateTimeline: string[];
  winnersTimeline: string[][];
  winners: string[];
  labelEl?: ShimSet;
  statusEl?: ShimSet | null;
  barEl?: ShimSet;
}
/** One seat of a list count: which party took it, at which round, for which candidate. */
interface ForumAllocation {
  round: number;
  party: string;
  token: string;
  seat_number: number | null;
  candidate_rank: number | null;
  candidate_name: string;
  quotient: number | null | undefined;
}
interface ForumDataset { counts: number[]; parties: ForumParty[]; maxVote: number; seatTotal: number; sequence: ForumAllocation[] }

// ---- stages2.js: an STV count ----

/** Where a transfer's slice sits on its recipient's bar (computeRecipientSliceGeometry). */
interface SliceGeometry { previousWidth: number; sliceWidth: number; finalWidth: number; animationWidth: number; targetBarWidth: number; sliceLeft: number }
/** A candidate at one count (countDict[count][candidate]). */
interface CountEntry {
  total: number;
  status: string;
  order: number;
  transfers: boolean;
  displayStatus?: string;
  finalStatus?: string;
  [field: string]: unknown;
}

/** Where a recipient's bar is headed at one count (prepareRecipientBar). */
interface RecipientProgress { previousTotal: number; finalTotal: number; statusText: string; finalStatus: string; textValue: string; targetOrder: number; startOrder: number; geometry: SliceGeometry }
/** A candidate who receives transfers at one count. */
interface TransferRecipient { id: string; amount: number }
/** A candidate being placed in the order at one count (adjustOrder). The orders may be null,
 *  which the sort's arithmetic reads as 0 (isFinite(null) is true). */
interface OrderEntry {
  key: string;
  statusLabel: string;
  statusCategory: string;
  round: number;
  total: number;
  previousOrder: number | null;
  storedOrder: number | null | undefined;
  baseOrder: number | null | undefined;
  frozenOrder: number | null | undefined;
  displayStatus: string;
}
/** What the map app hands animateStages: the contest, and how to fit its pane. */
interface StvSelection {
  date: string;
  electedBody: string;
  constituency: string;
  maxWidth?: number;
  /** Read as `scale > 0`, which is false when it is missing. */
  scale: number;
  fit?: unknown;
  compact?: unknown;
}
/** A candidate, as the count first meets them (candidates[] and candidatesDict[id]). */
interface CandidateMeta {
  name: string;
  id: string;
  status: string;
  displayStatus: string;
  finalStatus: string;
  party: string;
  colour: FileValue;
  fixedPosition: boolean;
  electedRound?: number | null;
  excludedRound?: number | null;
  order?: number | null;
  baseOrder?: number | null;
}
/** An election status held back until its transfer has been shown (deferredElectionStatuses[round][id]). */
interface DeferredStatus { status: string; revealed: boolean }

// ---- The data-* attributes the scripts read and write ----

interface DOMStringMap {
  animationFor?: string;
  animationIndex?: string;
  previewInit?: string;
  previewAction?: string;
  previewLabel?: string;
}

// ---- Number.isFinite as the checker should read it: true only for a number ----

interface NumberConstructor {
  isFinite(value: unknown): value is number;
}

// ---- The browser's coercing built-ins, as the scripts call them (on file values) ----

declare function parseFloat(value: FileValue | unknown): number;
declare function parseInt(value: FileValue | unknown, radix?: number): number;
declare function isNaN(value: FileValue | unknown): boolean;
declare function isFinite(value: FileValue | unknown): boolean;

interface Element {
  /** The browser writes the value as a string. */
  setAttribute(qualifiedName: string, value: string | number): void;
}
