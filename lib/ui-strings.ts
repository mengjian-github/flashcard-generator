// The words the site's own code writes, in every language the site serves.
// Page copy lives in content/*.json; tool labels, states, errors and chrome
// words live here. A client component never imports lib/site-config.json.

/** Every string the site's code uses, in the primary language. */
const primary = {
  brandName: "Flashcard Generator",
  menuOpen: "Menu",
  menuClose: "Close",
  skipToContent: "Skip to content",
  freePlanNote: "Free · runs in your browser",

  // Home tool
  toolTitle: "Make flashcards from your notes",
  notesLabel: "Paste your notes",
  notesPlaceholder: "One card per line, like:\nMitosis: a cell division",
  pdfLabel: "Or choose a text PDF",
  pdfChoose: "Choose a PDF",
  pdfNone: "No file chosen",
  sampleButton: "Try a sample",
  sampleCredit: "Sample: six biology terms written for this site and released as CC0 (public domain). It fills the notes box and can be edited or cleared.",
  start: "Make cards",
  startNotReady: "Add notes or a PDF first",
  working: "Building your deck…",
  readingPdf: "Reading page {page} of {total}…",
  buildingCards: "Writing your cards…",
  errorEmpty: "Put your notes or a PDF in first.",
  errorNoCards:
    "No cards found. Write one card per line as Term: definition, or a question ending in ? followed by its answer.",
  errorPdf: "That PDF could not be read. Check it opens in your PDF reader, or paste the text instead.",
  errorUnsupported: "Unsupported file. Choose a PDF, or paste your notes as text.",
  errorTooBig: "This file is over {limit}. Split it or paste part of the notes instead.",
  deckName: "Deck title",
  deckCount: "{n} cards",
  flipCard: "Flip card",
  cardFront: "Front",
  cardBack: "Back",
  editCard: "Edit card",
  saveCard: "Save",
  mastered: "Mastered",
  practiceAgain: "Practice again",
  missedOnly: "Missed only",
  exportCsv: "Download CSV",
  exportTsv: "Download TSV",
  unlockTsv: "Unlock Anki TSV",
  resetDeck: "Start over",
  cardsSavedNote: "Edits and marks stay in this browser.",
  sampleDeckName: "Cell division sample",
  sampleNotes:
    "Mitosis: a division that makes identical cells\nMeiosis: a division that makes four cells with half the chromosomes\nWhen does crossing over happen? During prophase I of meiosis\nOsmosis is the movement of water across a membrane\nPhotosynthesis: the process plants use to turn light into chemical energy\nDiffusion is the movement of particles from crowded to empty space",

  // Pricing
  billingMonthly: "Monthly",
  billingYearly: "Annual",
  perMonth: "/mo",
  billedYearly: "Billed {price} a year",
  savePerYear: "Save {price} a year",
  planFree: "Free",
  planPro: "Pro",
  planStudio: "Studio",
  recommended: "Most popular",
  buyPlan: "Get {plan}",
  currentPlan: "Start free",

  // Contact
  contactName: "Your name",
  contactEmail: "Reply email",
  contactReference: "Your order or the deck you mean",
  contactMessage: "What happened",
  contactSubmit: "Send message",
  contactSending: "Sending…",
  contactSent: "Message sent. We reply to the email you gave.",
  contactError: "The message could not be sent. Check the email address and try again.",
  contactEmpty: "Add a name, a reply email and a short description so we can look into it.",

  // Paywall cards
  offerProTitle: "Keep this deck — export it straight to Anki",
  offerProBullet1: "Anki-ready TSV export",
  offerProBullet2: "PDFs up to 200 pages and notes up to 250,000 characters",
  offerProButton: "Unlock Pro — $7.99/month",
  offerProTerms: "$7.99/month, billed monthly. Cancel anytime.",
  offerWorkaround: "CSV export still works free.",
  offerTsvTitle: "Anki TSV export is part of Pro",
  limitPagesTitle: "This PDF has {n} pages. Free reads up to {free}.",
  limitCharsTitle: "These notes run to {n} characters. Free reads up to {free}.",
  limitFreeLabel: "Free",
  limitPaidLabel: "Pro",
  limitPagesUnit: "pages",
  limitCharsUnit: "characters",
  limitWorkaround: "Trim it under {free} and keep going free.",

  // Footer
  footerRights: "Flashcard Generator",
} satisfies Record<string, string>;

export type UiStringKey = keyof typeof primary;
export type UiStrings = Record<UiStringKey, string>;

const translations: Record<string, Partial<UiStrings>> = {};

/** The strings of one language, the primary text filling any key it lacks. */
export function uiStringsFor(language: string): UiStrings {
  const code = (language || "").trim().toLowerCase();
  const own = translations[code] ?? translations[code.split("-")[0]] ?? {};
  return { ...primary, ...own } as UiStrings;
}

/** Fill "{name}" slots: formatMessage(t.errorTooBig, { limit: "40 MB" }). */
export function formatMessage(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (slot, name: string) => (name in values ? String(values[name]) : slot));
}

/** A number as this language writes it (1,234.5 or 1.234,5). */
export function formatNumber(value: number, language: string, options?: Intl.NumberFormatOptions): string {
  return new Intl.NumberFormat(language || "en", options).format(value);
}

/** A price in its own currency, as this language writes it (R$ 29,90, 9,99 €). */
export function formatPrice(amount: number, currency: string, language: string): string {
  return new Intl.NumberFormat(language || "en", { style: "currency", currency }).format(amount);
}
