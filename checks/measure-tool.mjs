// Measurements of the flashcard tool's real output on the deployed site:
// a sample run produces cards, the CSV download parses to those cards with two
// columns per row, and the Anki TSV export is gated for a free visitor with
// the entry offer at the control. Exit 0 only when every line passes.

import { chromium } from "playwright";

const base = (process.env.SHIPSITE_URL || "").replace(/\/+$/, "");
if (!base) {
  console.error("SHIPSITE_URL is required");
  process.exit(1);
}

let failed = 0;
function record(name, ok, value, unit, detail) {
  if (!ok) failed += 1;
  console.log("MEASURE " + JSON.stringify({ name, ok, value, unit, detail }));
}

function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  const src = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          quoted = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (ch !== "\r") {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim().length > 0));
}

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
const pageErrors = [];
page.on("pageerror", (e) => pageErrors.push(String(e)));

try {
  await page.goto(base + "/", { waitUntil: "networkidle", timeout: 60000 });

  // Load the site's own sample.
  const sample = page.locator("button.fc-quiet", { hasText: /sample/i }).first();
  await sample.click({ timeout: 15000 });
  await page.waitForTimeout(300);

  // Run it.
  await page.locator("button.fc-primary").first().click({ timeout: 15000 });
  await page.waitForSelector("[data-tool-output]", { timeout: 60000 });
  await page.waitForTimeout(400);

  const countText = (await page.locator(".fc-deck-count").first().textContent().catch(() => "")) || "";
  const shownCount = Number((countText.match(/\d+/) || ["0"])[0]);
  record(
    "sample run produces cards",
    shownCount > 0,
    shownCount,
    "cards",
    "deck count shown after a sample run",
  );

  // CSV download: two columns per row, at least as many rows as cards shown.
  const csvButton = page.locator("button", { hasText: /csv/i }).first();
  const [download] = await Promise.all([
    page.waitForEvent("download", { timeout: 20000 }),
    csvButton.click(),
  ]);
  const path = await download.path();
  const csvBuffer = path ? await (await import("node:fs/promises")).readFile(path) : Buffer.alloc(0);
  const csvText = csvBuffer.toString("utf8");
  const rows = parseCsv(csvText);
  const dataRows = rows.filter((r) => !/^front$/i.test((r[0] || "").trim()));
  const wellFormed = dataRows.length > 0 && dataRows.every((r) => r.length === 2 && r[0].trim() && r[1].trim());
  record(
    "CSV export parses to the deck",
    csvBuffer.byteLength > 0 && wellFormed && dataRows.length >= shownCount,
    dataRows.length,
    "rows",
    `front/back per row, bytes ${csvBuffer.byteLength}, cards shown ${shownCount}`,
  );

  // Anki TSV on a free visitor: no download, the offer appears at the control.
  const tsvButton = page.locator("button", { hasText: /anki|tsv/i }).first();
  let tsvDownloaded = false;
  const onDownload = () => {
    tsvDownloaded = true;
  };
  page.on("download", onDownload);
  await tsvButton.click({ timeout: 10000 });
  await page.waitForTimeout(800);
  page.off("download", onDownload);
  const offerVisible = await page
    .locator("[data-shipsite-paywall] a[data-shipsite-checkout]")
    .first()
    .isVisible()
    .catch(() => false);
  const offerHref = offerVisible
    ? await page.locator("[data-shipsite-paywall] a[data-shipsite-checkout]").first().getAttribute("href")
    : null;
  record(
    "Anki TSV gated for a free visitor",
    !tsvDownloaded && offerVisible && Boolean(offerHref && offerHref.includes("/api/pay/checkout") && offerHref.includes("plan=pro")),
    tsvDownloaded ? "downloaded" : offerVisible ? String(offerHref) : "no offer",
    "gate",
    "no download; OfferCard with checkout to plan=pro",
  );

  record("sample run has no page errors", pageErrors.length === 0, pageErrors.length, "errors", pageErrors.join(" | ").slice(0, 200));
} catch (err) {
  record("tool measurement completed", false, String(err).slice(0, 200), "error", "measure-tool aborted");
} finally {
  await browser.close();
}

process.exit(failed === 0 ? 0 : 1);
