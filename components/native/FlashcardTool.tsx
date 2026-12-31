"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { UiStrings } from "@/lib/ui-strings";
import { formatMessage } from "@/lib/ui-strings";
import { LimitCard, OfferCard } from "@/components/Paywall";
import { trackFunnel } from "@/lib/shipsite-events";

// Pricing contract tier limits: what Pro lifts for the two metered inputs.
const PAID_LIMITS = { pages: 200, chars: 250000 };
// Task events are reported by the measurement kit from this tool root's
// data-capability / data-operation / data-state (components/SiteEvents.tsx),
// so the tool never reports them itself.
const trackTaskStart = (..._args: unknown[]) => {};
const trackTaskComplete = (..._args: unknown[]) => {};
const trackTaskError = (..._args: unknown[]) => {};

type Card = { id: string; front: string; back: string; mark: "new" | "mastered" | "again" };

const STORAGE_KEY = "flashcard-generator:deck-v1";
const MAX_PDF_BYTES = 40 * 1024 * 1024;
let cardSeq = 0;
const nextId = () => `c${Date.now().toString(36)}${(cardSeq++).toString(36)}`;

function cleanLine(raw: string): string {
  let line = raw.trim();
  line = line.replace(/^[-*•·]\s+/, "");
  line = line.replace(/^\d+[.)]\s+/, "");
  line = line.replace(/^(?:Q|Question)\s*:\s*/i, "");
  return line.trim();
}

const cap = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

/** Turn pasted notes into front/back cards. */
export function parseNotes(text: string): Card[] {
  const lines = String(text ?? "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const cards: Card[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = cleanLine(lines[i]);
    if (!line) continue;
    // Term: definition  (or Term — definition / Term - definition)
    const colon = /^(.{1,120}?)\s*[:：]\s+(.+)$/.exec(line);
    if (colon && colon[1].trim().length >= 2 && colon[2].trim().length >= 2) {
      cards.push({ id: nextId(), front: colon[1].trim(), back: cap(colon[2].trim()), mark: "new" });
      continue;
    }
    const dash = /^(.{2,120}?)\s+[–—]\s+(.+)$/.exec(line);
    if (dash) {
      cards.push({ id: nextId(), front: dash[1].trim(), back: cap(dash[2].trim()), mark: "new" });
      continue;
    }
    // Question and its answer on the same line.
    const qa = /^(.{2,}\?)\s+(.{2,})$/.exec(line);
    if (qa) {
      cards.push({ id: nextId(), front: qa[1].trim(), back: cap(qa[2].trim()), mark: "new" });
      continue;
    }
    // "X is Y" phrasing: the subject is the front, the predicate the back.
    const isPhrase = /^([^.!?]{2,60}?)\s+is\s+(.{3,})$/i.exec(line);
    if (isPhrase) {
      cards.push({ id: nextId(), front: isPhrase[1].trim(), back: cap(isPhrase[2].trim()), mark: "new" });
      continue;
    }
    // Question line followed by its answer line.
    if (/\?\s*$/.test(line) && i + 1 < lines.length) {
      const answer = cleanLine(lines[i + 1]).replace(/^(?:A|Answer)\s*:\s*/i, "");
      if (answer && !/\?\s*$/.test(answer)) {
        cards.push({ id: nextId(), front: line, back: cap(answer), mark: "new" });
        i++;
        continue;
      }
    }
    // Term followed by "Definition: ..." or "A: ..." on the next line.
    if (i + 1 < lines.length) {
      const next = cleanLine(lines[i + 1]);
      const labelled = /^(?:A|Answer|Definition|Def)\s*[:：]\s*(.+)$/i.exec(next);
      if (labelled) {
        cards.push({ id: nextId(), front: line, back: cap(labelled[1].trim()), mark: "new" });
        i++;
        continue;
      }
    }
  }
  return cards;
}

async function extractPdfText(
  file: File,
  onProgress: (page: number, total: number) => void
): Promise<string> {
  if (!/\.pdf$/i.test(file.name) && file.type !== "application/pdf") {
    throw new Error("unsupported");
  }
  if (file.size > MAX_PDF_BYTES) {
    throw new Error("too_big");
  }
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdfjs/pdf.worker.min.mjs";
  const data = new Uint8Array(await file.arrayBuffer());
  const doc = await pdfjs.getDocument({
    data,
    cMapUrl: "/pdfjs/cmaps/",
    cMapPacked: true,
    standardFontDataUrl: "/pdfjs/standard_fonts/",
    wasmUrl: "/pdfjs/wasm/",
  }).promise;
  const total = doc.numPages;
  const chunks: string[] = [];
  for (let pageNumber = 1; pageNumber <= total; pageNumber++) {
    onProgress(pageNumber, total);
    const page = await doc.getPage(pageNumber);
    const content = await page.getTextContent();
    let line = "";
    for (const item of content.items as Array<{ str?: string; hasEOL?: boolean }>) {
      const str = item.str ?? "";
      line += str;
      if (item.hasEOL) {
        chunks.push(line.trim());
        line = "";
      } else if (str && !/\s$/.test(str)) {
        line += " ";
      }
    }
    if (line.trim()) chunks.push(line.trim());
    chunks.push("");
    if (pageNumber % 4 === 0) await new Promise((r) => setTimeout(r, 0));
  }
  try {
    await (doc as unknown as { destroy?: () => Promise<void> }).destroy?.();
  } catch {
    /* ignore */
  }
  return chunks.join("\n");
}

function csvCell(v: string): string {
  return `"${v.replace(/"/g, '""')}"`;
}

function download(name: string, mime: string, body: string) {
  const blob = new Blob([body], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

type Progress = { stage: "pdf" | "cards"; page?: number; total?: number } | null;

export default function FlashcardTool({
  t,
  deckTitle,
}: {
  t: UiStrings;
  deckTitle?: string;
}) {
  const [notes, setNotes] = useState("");
  const [fileName, setFileName] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<Progress>(null);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [state, setState] = useState<"idle" | "working" | "success" | "error">("idle");
  const [plan, setPlan] = useState("free");
  const [limit, setLimit] = useState<{ kind: "pages" | "chars"; n: number; free: number } | null>(null);
  const [exportOffer, setExportOffer] = useState(false);
  const [cards, setCards] = useState<Card[]>([]);
  const [title, setTitle] = useState(deckTitle || "Untitled deck");
  const [missedOnly, setMissedOnly] = useState(false);
  const [flipped, setFlipped] = useState<Record<string, boolean>>({});
  const [editing, setEditing] = useState<Record<string, boolean>>({});
  const [moreOpen, setMoreOpen] = useState(false);
  const notesRef = useRef<HTMLTextAreaElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const resultRef = useRef<HTMLDivElement | null>(null);
  const restored = useRef(false);

  // Which plan this visitor has (free by default); the Anki TSV gate follows it.
  // Asked once a deck exists, so a page the visitor leaves at once fires no request.
  const planAsked = useRef(false);
  useEffect(() => {
    if (state !== "success" || planAsked.current) return;
    planAsked.current = true;
    let alive = true;
    fetch("/api/pay/plan", { credentials: "same-origin", keepalive: true })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { plan?: string } | null) => {
        if (alive && data && typeof data.plan === "string") setPlan(data.plan);
      })
      .catch(() => {
        /* no Worker behind this preview: the free path is unchanged */
      });
    return () => {
      alive = false;
    };
  }, [state]);

  // Funnel: the offer card is a paywall moment, reported where it appears.
  useEffect(() => {
    if (state !== "success") return;
    trackFunnel("paywall_shown", {
      where: exportOffer ? "export" : "result",
      moment: exportOffer ? "export" : "result",
      offer_id: "pro-intro",
    });
  }, [state, exportOffer]);

  // Restore a saved deck once, after mount.
  useEffect(() => {
    if (restored.current) return;
    restored.current = true;
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw) as { title?: string; cards?: Card[] };
      if (Array.isArray(saved.cards) && saved.cards.length) {
        setCards(saved.cards);
        setTitle(saved.title || deckTitle || "Untitled deck");
        setState("success");
        setStatus(formatMessage(t.deckCount, { n: saved.cards.length }));
      }
    } catch {
      /* storage unavailable: start clean */
    }
  }, [deckTitle, t]);

  // Persist edits and marks.
  useEffect(() => {
    if (!cards.length) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ title, cards }));
    } catch {
      /* ignore quota / private mode */
    }
  }, [cards, title]);

  const ready = notes.trim().length > 0 || file !== null;

  const onPickFile = useCallback(
    (picked: File | null) => {
      if (!picked) return;
      const isPdf = /\.pdf$/i.test(picked.name) || picked.type === "application/pdf";
      if (!isPdf) {
        setFile(null);
        setFileName("");
        setError(t.errorUnsupported);
        setState("error");
        setStatus("");
        void trackTaskError("unsupported");
        return;
      }
      if (picked.size > MAX_PDF_BYTES) {
        setError(formatMessage(t.errorTooBig, { limit: "40 MB" }));
        setState("error");
        void trackTaskError("too_big");
        return;
      }
      setFile(picked);
      setFileName(picked.name);
      setError("");
      if (state === "error") setState(cards.length ? "success" : "idle");
    },
    [t, state, cards.length]
  );

  // Meter the job against the visitor's plan. A missing Worker or a network
  // error never blocks the free path; an over-limit job still returns its deck.
  const claimUsage = useCallback(async (pages: number, characters: number) => {
    try {
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), 5000);
      const res = await fetch("/api/usage/claim", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        signal: ctl.signal,
        body: JSON.stringify({
          kind: "generate",
          pages,
          characters,
          documents: 1,
          idempotency_key: `run-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
        }),
      }).finally(() => clearTimeout(timer));
      if (!res.ok) return;
      const data = (await res.json()) as {
        allowed?: boolean;
        error?: string;
        plan?: string;
        limits?: { pages_per_document?: number; characters_per_deck?: number };
      };
      if (data && typeof data.plan === "string") setPlan(data.plan);
      if (data && data.allowed === false) {
        if (data.error === "limit_pages") {
          setLimit({ kind: "pages", n: pages, free: Number(data.limits?.pages_per_document) || 50 });
        } else if (data.error === "limit_characters") {
          setLimit({ kind: "chars", n: characters, free: Number(data.limits?.characters_per_deck) || 80000 });
        }
      }
    } catch {
      /* offline or static hosting: the free path still works */
    }
  }, []);

  async function run() {
    if (busy) return;
    if (!ready) {
      setError(t.errorEmpty);
      setStatus(t.errorEmpty);
      notesRef.current?.focus();
      return;
    }
    setError("");
    setStatus("");
    setLimit(null);
    setExportOffer(false);
    setBusy(true);
    setState("working");
    void trackTaskStart();
    try {
      let text = notes;
      let pdfPages = 0;
      if (file) {
        setProgress({ stage: "pdf", page: 0, total: 0 });
        try {
          const pdfText = await extractPdfText(file, (page, total) => {
            pdfPages = total;
            setProgress({ stage: "pdf", page, total });
          });
          text = [notes, pdfText].filter(Boolean).join("\n");
        } catch (err) {
          const code = err instanceof Error ? err.message : "";
          if (code === "too_big") {
            setError(formatMessage(t.errorTooBig, { limit: "40 MB" }));
          } else if (code === "unsupported") {
            setError(t.errorUnsupported);
          } else {
            setError(t.errorPdf);
          }
          setState("error");
          setStatus("");
          void trackTaskError(code || "pdf_read");
          return;
        }
      }
      setProgress({ stage: "cards" });
      const parsed = parseNotes(text);
      if (!parsed.length) {
        setError(t.errorNoCards);
        setState("error");
        setStatus(t.errorNoCards);
        void trackTaskError("no_cards");
        return;
      }
      await claimUsage(pdfPages, text.length);
      setCards(parsed);
      setTitle((cur) => (cur && cur !== "Untitled deck" && cur !== deckTitle ? cur : file ? file.name.replace(/\.pdf$/i, "") : deckTitle || "Untitled deck"));
      setFlipped({});
      setEditing({});
      setMissedOnly(false);
      setState("success");
      setStatus(formatMessage(t.deckCount, { n: parsed.length }));
      void trackTaskComplete();
      requestAnimationFrame(() => {
        resultRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
      });
    } catch {
      setError(t.errorPdf);
      setState("error");
      void trackTaskError("unknown");
    } finally {
      setBusy(false);
      setProgress(null);
    }
  }

  function loadSample() {
    setNotes(t.sampleNotes);
    setFile(null);
    setFileName("");
    setError("");
    const parsed = parseNotes(t.sampleNotes);
    if (!parsed.length) {
      setState("idle");
      setStatus("");
      return;
    }
    setCards(parsed);
    setFlipped({});
    setEditing({});
    setMissedOnly(false);
    setState("success");
    setStatus(formatMessage(t.deckCount, { n: parsed.length }));
    requestAnimationFrame(() => {
      resultRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
    });
  }

  function resetAll() {
    setNotes("");
    setFile(null);
    setFileName("");
    setCards([]);
    setFlipped({});
    setEditing({});
    setError("");
    setStatus("");
    setLimit(null);
    setExportOffer(false);
    setMoreOpen(false);
    setState("idle");
    setProgress(null);
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      /* ignore */
    }
  }

  function updateCard(id: string, patch: Partial<Card>) {
    setCards((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  }

  const visible = useMemo(
    () => (missedOnly ? cards.filter((c) => c.mark !== "mastered") : cards),
    [cards, missedOnly]
  );
  const masteredCount = cards.filter((c) => c.mark === "mastered").length;

  function exportCsv() {
    const rows = cards.map((c) => [c.front, c.back].map(csvCell).join(","));
    download(`${safeName(title)}.csv`, "text/csv;charset=utf-8", `"Front","Back"\n${rows.join("\n")}\n`);
  }
  function exportTsv() {
    if (plan !== "pro" && plan !== "studio") {
      setExportOffer(true);
      return;
    }
    const clean = (v: string) => v.replace(/[\t\r\n]+/g, " ").trim();
    const rows = cards.map((c) => `${clean(c.front)}\t${clean(c.back)}`);
    download(`${safeName(title)}-anki.txt`, "text/tab-separated-values;charset=utf-8", `${rows.join("\n")}\n`);
  }

  return (
    <section
      className={`fc-workbench${ready && !busy ? " is-ready" : ""}`}
      data-capability="flashcard-generator"
      data-operation="text-transform"
      data-state={state}
    >
      <div className="fc-wb-grid">
        <div>
          <label className="fc-field-label" htmlFor="fc-notes">
            {t.notesLabel}
          </label>
          <textarea
            id="fc-notes"
            name="notes"
            data-tool-input="notes"
            className="fc-textarea"
            ref={notesRef}
            value={notes}
            placeholder={t.notesPlaceholder}
            onChange={(e) => {
              setNotes(e.target.value);
              if (error && error === t.errorEmpty) setError("");
            }}
          />
        </div>
        <div>
          <span className="fc-field-label" id="fc-pdf-label">
            {t.pdfLabel}
          </span>
          <div
            className={`fc-drop${dragOver ? " is-over" : ""}`}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              const picked = e.dataTransfer?.files?.[0] ?? null;
              onPickFile(picked);
            }}
          >
            <label className="fc-file-btn">
              <span>{t.pdfChoose}</span>
              <input
                ref={fileRef}
                id="fc-pdf"
                name="pdf"
                data-tool-input="pdf"
                type="file"
                accept="application/pdf,.pdf"
                aria-labelledby="fc-pdf-label"
                onChange={(e) => onPickFile(e.target.files?.[0] ?? null)}
              />
            </label>
            {fileName ? (
              <p className="fc-file-name">{fileName}</p>
            ) : (
              <p className="fc-drop-hint">{t.pdfNone}</p>
            )}
          </div>
        </div>
      </div>

      <div className="fc-controls">
        <button
          type="button"
          className="ss-primary fc-primary primary"
          data-jtbd-action
          data-primary-action
          aria-disabled={ready && !busy ? undefined : "true"}
          aria-busy={busy ? "true" : undefined}
          onClick={() => void run()}
        >
          {busy ? t.working : ready ? t.start : t.startNotReady}
        </button>
      </div>
      <div className="fc-sample-row">
        <button
          type="button"
          className="fc-quiet"
          data-shipsite-example
          data-shipsite-sample
          onClick={loadSample}
        >
          {t.sampleButton}
        </button>
        <p className="fc-sample-credit" data-shipsite-example-credit data-shipsite-sample>
          {t.sampleCredit}
        </p>
      </div>

      {limit && (
        <LimitCard
          id="fc-limit"
          limit={{
            free: limit.free,
            paid: limit.kind === "pages" ? PAID_LIMITS.pages : PAID_LIMITS.chars,
            unit: limit.kind === "pages" ? t.limitPagesUnit : t.limitCharsUnit,
          }}
          title={
            limit.kind === "pages"
              ? formatMessage(t.limitPagesTitle, { n: limit.n, free: limit.free })
              : formatMessage(t.limitCharsTitle, { n: limit.n, free: limit.free })
          }
          freeLabel={t.limitFreeLabel}
          paidLabel={t.limitPaidLabel}
          workaround={formatMessage(t.limitWorkaround, { free: limit.free })}
          offer={{
            id: "pro-intro",
            tierId: "pro",
            button: t.offerProButton,
            terms: t.offerProTerms,
            href: "/api/pay/checkout?plan=pro",
          }}
        />
      )}

      {progress && (
        <div className="fc-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progressValue(progress)}>
          <p>
            {progress.stage === "pdf"
              ? formatMessage(t.readingPdf, { page: Math.max(1, progress.page ?? 1), total: progress.total || "…" })
              : t.buildingCards}
          </p>
          <div className="fc-progress-track">
            <div className="fc-progress-fill" style={{ width: `${progressValue(progress)}%` }} />
          </div>
        </div>
      )}

      {error && (
        <p className="fc-msg" role="alert" data-tool-error>
          {error}
        </p>
      )}

      {status && !error && state === "success" && (
        <p className="fc-msg" role="status" data-tool-status>
          {status}
        </p>
      )}

      {state === "success" && cards.length > 0 && (
        <>
        <div className="fc-deck" ref={resultRef} data-tool-output data-state={state}>
          <div className="fc-deck-head">
            <p className="fc-deck-count" aria-live="polite">
              {formatMessage(t.deckCount, { n: cards.length })}
            </p>
            <button type="button" className="fc-secondary fc-download" onClick={exportCsv}>
              {t.exportCsv}
            </button>
          </div>
          <div className="fc-cards">
            {visible.map((c, i) => {
              const isFlipped = !!flipped[c.id];
              const isEditing = !!editing[c.id];
              return (
                <div
                  key={c.id}
                  className="fc-flipcard"
                  role="button"
                  tabIndex={0}
                  data-flipped={isFlipped ? "true" : "false"}
                  data-mark={c.mark}
                  data-card-front={c.front}
                  data-card-back={c.back}
                  aria-label={`${isFlipped ? t.cardBack : t.cardFront}: ${c.front}`}
                  style={{ ["--i" as string]: String(i) }}
                  onClick={() => setFlipped((f) => ({ ...f, [c.id]: !f[c.id] }))}
                  onKeyDown={(e) => {
                    if (e.key === " " || e.key === "Enter") {
                      e.preventDefault();
                      setFlipped((f) => ({ ...f, [c.id]: !f[c.id] }));
                    } else if (e.key.toLowerCase() === "m") {
                      e.preventDefault();
                      updateCard(c.id, { mark: c.mark === "mastered" ? "new" : "mastered" });
                    } else if (e.key.toLowerCase() === "a") {
                      e.preventDefault();
                      updateCard(c.id, { mark: c.mark === "again" ? "new" : "again" });
                    }
                  }}
                >
                  {!isEditing ? (
                    <>
                      <span className="fc-card-side">{isFlipped ? t.cardBack : t.cardFront}</span>
                      <span className={`fc-card-text${isFlipped ? " fc-card-text--back" : ""}`}>
                        {isFlipped ? c.back : c.front}
                      </span>
                    </>
                  ) : (
                    <span className="fc-card-edit" onClick={(e) => e.stopPropagation()}>
                      <span className="fc-card-side">{t.cardFront}</span>
                      <textarea
                        className="fc-textarea"
                        style={{ minHeight: 60 }}
                        aria-label={t.cardFront}
                        value={c.front}
                        onChange={(e) => updateCard(c.id, { front: e.target.value })}
                      />
                      <span className="fc-card-side">{t.cardBack}</span>
                      <textarea
                        className="fc-textarea"
                        style={{ minHeight: 60 }}
                        aria-label={t.cardBack}
                        value={c.back}
                        onChange={(e) => updateCard(c.id, { back: e.target.value })}
                      />
                    </span>
                  )}
                </div>
              );
            })}
          </div>
          <details className="fc-more" onClick={(e) => e.stopPropagation()} onToggle={(e) => setMoreOpen(e.currentTarget.open)}>
            <summary className="fc-more-summary">More options</summary>
          {moreOpen && (
          <div className="fc-deck-tools">
            <label className="fc-field-label" htmlFor="fc-deck-name">
              {t.deckName}
            </label>
            <input
              id="fc-deck-name"
              name="deckName"
              className="fc-deck-name"
              value={title}
              placeholder={t.deckName}
              onChange={(e) => setTitle(e.target.value)}
            />
            <button
              type="button"
              className="fc-secondary"
              onClick={() => {
                const first = visible[0];
                if (!first) return;
                setEditing((ed) => ({ ...ed, [first.id]: !ed[first.id] }));
              }}
            >
              {t.editCard}
            </button>
            <button
              type="button"
              className="fc-secondary"
              onClick={() => {
                const all = visible.length > 0;
                const next: Record<string, boolean> = {};
                const toggled = !(visible.length > 0 && visible.every((c) => c.mark === "mastered"));
                if (all && toggled) visible.forEach((c) => (next[c.id] = true));
                setCards((prev) => prev.map((c) => (visible.some((v) => v.id === c.id) ? { ...c, mark: toggled ? "mastered" : "new" } : c)));
              }}
            >
              {t.mastered} ({masteredCount}/{cards.length})
            </button>
            <button
              type="button"
              className="fc-secondary"
              onClick={() => {
                const first = visible[0];
                if (!first) return;
                updateCard(first.id, { mark: first.mark === "again" ? "new" : "again" });
              }}
            >
              {t.practiceAgain}
            </button>
            <label className="fc-check">
              <input
                type="checkbox"
                checked={missedOnly}
                onChange={(e) => setMissedOnly(e.target.checked)}
              />
              {t.missedOnly}
            </label>
            <button type="button" className="fc-secondary" onClick={exportTsv}>
              {plan === "pro" || plan === "studio" ? t.exportTsv : t.unlockTsv}
            </button>
            <button type="button" className="fc-quiet" onClick={resetAll}>
              {t.resetDeck}
            </button>
          </div>
          )}
          </details>
        </div>
          <p className="fc-price-note" style={{ marginTop: 10 }}>
            {t.cardsSavedNote}
          </p>
          {exportOffer ? (
            <OfferCard
              moment="export"
              offer={{
                id: "pro-intro",
                tierId: "pro",
                button: t.offerProButton,
                terms: t.offerProTerms,
                href: "/api/pay/checkout?plan=pro",
              }}
              title={t.offerTsvTitle}
              bullets={[t.offerProBullet1, t.offerProBullet2]}
              workaround={t.offerWorkaround}
            />
          ) : (
            <OfferCard
              moment="result"
              offer={{
                id: "pro-intro",
                tierId: "pro",
                button: t.offerProButton,
                terms: t.offerProTerms,
                href: "/api/pay/checkout?plan=pro",
              }}
              title={t.offerProTitle}
              bullets={[t.offerProBullet1, t.offerProBullet2]}
              workaround={t.offerWorkaround}
            />
          )}
        </>
      )}
    </section>
  );
}

function progressValue(p: Progress): number {
  if (!p) return 0;
  if (p.stage === "cards") return 100;
  if (!p.total) return 5;
  return Math.min(99, Math.round((p.page ?? 0) / p.total * 100));
}

function safeName(name: string): string {
  return (name || "deck").replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "-").toLowerCase() || "deck";
}
