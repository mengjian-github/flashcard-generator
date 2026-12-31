import fs from "node:fs";
import path from "node:path";
import { chromium, webkit } from "playwright";

const BASE = (process.env.SHIPSITE_URL || "").replace(/\/$/, "");
const BROWSER = (process.env.SHIPSITE_BROWSER || "chromium").toLowerCase();
if (!BASE) {
  console.error("SHIPSITE_URL is not set");
  process.exit(2);
}

const results = {
  controls: [],
  downloads: [],
  realInput: [],
  overflow: [],
  consoleErrors: [],
  failedRequests: [],
};
let failed = false;

function record(name, ok, detail) {
  results.controls.push({ name, ok: !!ok, detail: String(detail ?? "").slice(0, 160) });
  if (!ok) failed = true;
}
function noteOverflow(where, sw, vw) {
  if (sw > vw + 1) {
    results.overflow.push({ where, sw, vw });
    failed = true;
  }
}
function isCspNotice(text) {
  return /\[Report Only\]|delivered in report-only mode/i.test(text);
}
function attach(page, errors, failedReqs) {
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    const t = m.text();
    if (isCspNotice(t)) return;
    errors.push(t.slice(0, 240));
  });
  page.on("pageerror", (e) => errors.push(String(e.message).slice(0, 240)));
  page.on("response", (r) => {
    try {
      const u = new URL(r.url());
      if (u.origin === new URL(BASE).origin && r.status() >= 400) failedReqs.push(`${r.status()} ${u.pathname}`);
    } catch {
      /* ignore */
    }
  });
  page.on("requestfailed", (r) => {
    try {
      const u = new URL(r.url());
      if (u.origin === new URL(BASE).origin) failedReqs.push(`failed ${u.pathname}`);
    } catch {
      /* ignore */
    }
  });
}
async function waitIdle(page) {
  await page.waitForLoadState("networkidle").catch(() => {});
}

async function downloadBytes(page, locator, name) {
  const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 15000 }), locator.click()]);
  const p = await dl.path();
  const buf = fs.readFileSync(p);
  results.downloads.push({ name, ok: buf.length > 0, type: buf.toString("utf8", 0, 1) === '"' ? "CSV" : "text", bytes: buf.length, file: dl.suggestedFilename() });
  return buf;
}

const NOTES = [
  "Mitochondria: the organelle that makes ATP for the cell",
  "Osmosis: the movement of water across a semipermeable membrane",
  "Photosynthesis: the process plants use to turn light into glucose",
].join("\n");

async function toolFlow(page, label) {
  await page.evaluate(() => {
    try {
      localStorage.clear();
    } catch {
      /* ignore */
    }
  });
  await page.reload({ waitUntil: "load" }).catch(() => {});
  await waitIdle(page);

  const root = page.locator('[data-capability="flashcard-generator"]').first();
  const primary = root.locator("[data-primary-action]").first();
  const notes = root.locator("#fc-notes");
  await notes.waitFor({ state: "visible", timeout: 20000 });

  const notReady = await primary.getAttribute("aria-disabled");
  record(`${label} not-ready primary`, notReady === "true", `aria-disabled=${notReady}`);

  await notes.fill(NOTES);
  await primary.click();
  await root.locator("[data-tool-output]").waitFor({ state: "visible", timeout: 30000 });
  const count = await root.locator(".fc-flipcard").count();
  const firstFront = await root.locator(".fc-flipcard").first().getAttribute("data-card-front");
  record(`${label} generate cards`, count === 3 && /Mitochondria/.test(firstFront || ""), `cards=${count} first=${firstFront}`);

  // flip
  const card = root.locator(".fc-flipcard").first();
  await card.click();
  const flipped = await card.getAttribute("data-flipped");
  const backText = await card.innerText();
  await card.click();
  const unflipped = await card.getAttribute("data-flipped");
  record(`${label} flip card`, flipped === "true" && unflipped === "false" && /ATP/.test(backText), `flipped=${flipped}->${unflipped}`);

  // edit first card
  const tools = root.locator(".fc-deck-tools");
  await tools.locator("button").nth(0).click();
  const editArea = card.locator("textarea").first();
  await editArea.waitFor({ state: "visible", timeout: 5000 });
  await editArea.fill("Mitochondria (edited): makes ATP");
  const editedFront = await card.getAttribute("data-card-front");
  record(`${label} edit card`, /edited/.test(editedFront || ""), `front=${editedFront}`);

  // downloads
  const csv = await downloadBytes(page, tools.locator("button").nth(3), `${label}-csv`);
  const csvText = csv.toString("utf8");
  const csvLines = csvText.trim().split(/\r?\n/);
  record(`${label} csv download`, csvText.startsWith('"Front","Back"') && csvLines.length === 4 && /edited/.test(csvText), `lines=${csvLines.length} bytes=${csv.length}`);

  // Anki TSV is the paid export: the free click shows the export offer with the entry checkout link.
  let tsvDownloaded = false;
  const onDl = () => { tsvDownloaded = true; };
  page.on("download", onDl);
  await tools.locator("button").nth(4).click();
  const exportOffer = root.locator('[data-shipsite-paywall][data-shipsite-moment="export"]');
  await exportOffer.waitFor({ state: "visible", timeout: 5000 }).catch(() => {});
  const offerLink = exportOffer.locator("a[data-shipsite-checkout]").first();
  const offerHref = (await offerLink.count()) ? await offerLink.getAttribute("href") : "";
  const offerProduct = (await offerLink.count()) ? await offerLink.getAttribute("data-product") : "";
  await page.waitForTimeout(600);
  page.off("download", onDl);
  record(
    `${label} tsv export offer`,
    !tsvDownloaded && /^\/api\/pay\/checkout\?plan=pro/.test(offerHref || "") && offerProduct === "pro",
    `href=${offerHref} product=${offerProduct} downloaded=${tsvDownloaded}`
  );

  // reset
  await tools.locator("button").last().click();
  await root.locator("[data-tool-output]").waitFor({ state: "hidden", timeout: 5000 }).catch(() => {});
  const afterReset = await root.locator("[data-tool-output]").count();
  const notesAfterReset = await notes.inputValue();
  record(`${label} reset`, afterReset === 0 && notesAfterReset === "", `output=${afterReset} notes="${notesAfterReset.slice(0, 20)}"`);

  // invalid input -> error beside the control
  await notes.fill("just some words without any pair");
  await primary.click();
  const err = root.locator("[data-tool-error]");
  await err.waitFor({ state: "visible", timeout: 10000 }).catch(() => {});
  const errText = (await err.count()) ? await err.first().innerText() : "";
  record(`${label} invalid input error`, errText.length > 0, errText.slice(0, 80));

  // sample button (marked example + visible credit)
  const credit = root.locator("[data-shipsite-example-credit]").first();
  record(`${label} sample credit`, (await credit.count()) > 0 && (await credit.innerText()).trim().length > 10, `credit="${((await credit.count()) ? await credit.innerText() : "").slice(0, 60)}"`);
  await root.locator("[data-shipsite-example]").first().click();
  const sampleVal = await notes.inputValue();
  await primary.click();
  await root.locator("[data-tool-output]").waitFor({ state: "visible", timeout: 20000 });
  const sampleCards = await root.locator(".fc-flipcard").count();
  record(`${label} sample`, sampleVal.length > 0 && sampleCards > 0, `cards=${sampleCards}`);
  return sampleCards;
}

async function run() {
  const engine = BROWSER === "webkit" ? webkit : chromium;
  const browser = await engine.launch();
  const errors = [];
  const failedReqs = [];

  // ---------- Desktop ----------
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  attach(page, errors, failedReqs);

  await page.goto(BASE + "/", { waitUntil: "load" });
  await waitIdle(page);

  // all routes: h1, overflow, links
  const routes = ["/", "/pricing/", "/contact/", "/privacy/", "/terms/", "/cookies/", "/refund/"];
  for (const r of routes) {
    await page.goto(BASE + r, { waitUntil: "load" });
    await waitIdle(page);
    const h1 = await page.locator("h1").first().innerText().catch(() => "");
    const dims = await page.evaluate(() => ({
      sw: document.documentElement.scrollWidth,
      vw: window.innerWidth,
      main: !!document.querySelector("main#main"),
      chrome: !!document.querySelector("header") && !!document.querySelector("footer"),
    }));
    noteOverflow(`desktop ${r}`, dims.sw, dims.vw);
    record(`desktop ${r} page`, h1.trim().length > 0 && dims.main && dims.chrome, `h1="${h1.slice(0, 60)}" main=${dims.main} chrome=${dims.chrome}`);
  }

  // footer links to every route
  await page.goto(BASE + "/", { waitUntil: "load" });
  const footerHrefs = await page.locator("footer a").evaluateAll((els) => els.map((e) => e.getAttribute("href") || ""));
  const missing = routes.filter((r) => r !== "/" && !footerHrefs.some((h) => h.replace(/\/$/, "") === r.replace(/\/$/, "")));
  record("footer links", missing.length === 0, missing.length ? `missing ${missing.join(",")}` : `${footerHrefs.length} links`);

  // tool flow desktop
  await toolFlow(page, "desktop");

  // first-screen geometry after a run
  await page.evaluate(() => window.scrollTo(0, 0));
  const geo = await page.evaluate(() => {
    const sel = [
      "#fc-notes",
      "#fc-pdf",
      "[data-primary-action]",
      "[data-tool-output]",
      ".fc-deck-tools",
    ];
    const vh = window.innerHeight;
    const out = {};
    for (const s of sel) {
      const el = document.querySelector(s);
      out[s] = el ? Math.round(el.getBoundingClientRect().bottom) : null;
    }
    return { vh, out };
  });
  const inScreen = Object.values(geo.out).every((v) => v !== null && v <= geo.vh + 2);
  record("desktop first screen after run", inScreen, JSON.stringify(geo.out) + " vh=" + geo.vh);

  // pricing toggle + checkout links
  await page.goto(BASE + "/pricing/", { waitUntil: "load" });
  await waitIdle(page);
  const before = await page.locator('a[data-shipsite-checkout]').evaluateAll((els) => els.map((e) => e.getAttribute("data-product")));
  const monthlyVisible = await page.locator('.fc-plan[data-billing="monthly"]:visible').count();
  await page.locator(".fc-billing-btn", { hasText: /yearly/i }).first().click();
  const yearlyVisible = await page.locator('.fc-plan[data-billing="yearly"]:visible').count();
  const yearlyText = await page.locator('.fc-plan[data-billing="yearly"]:visible').first().innerText().catch(() => "");
  const yearlyHidden = await page.locator('.fc-plan[data-billing="monthly"]:visible').count();
  const after = await page.locator('a[data-shipsite-checkout]').evaluateAll((els) => els.map((e) => e.getAttribute("data-product")));
  const allProducts = Array.from(new Set(after));
  const toggleOk =
    monthlyVisible > 0 &&
    yearlyVisible > 0 &&
    yearlyHidden === 0 &&
    /79\.90/.test(yearlyText) &&
    ["pro", "pro-annual", "studio", "studio-annual"].every((p) => allProducts.includes(p));
  record("pricing billing toggle", toggleOk, `monthly=${monthlyVisible} yearly=${yearlyVisible} afterToggleMonthly=${yearlyHidden} products=${allProducts.join(",")}`);
  const hrefsOk = await page.locator('a[data-shipsite-checkout]').evaluateAll((els) =>
    els.every((e) => {
      const h = e.getAttribute("href") || "";
      const p = e.getAttribute("data-product") || "";
      try {
        const u = new URL(h, "http://local.test");
        return u.pathname === "/api/pay/checkout" && u.searchParams.get("plan") === p;
      } catch {
        return false;
      }
    })
  );
  record("pricing checkout hrefs", hrefsOk && before.length >= 4, `links=${before.length}`);

  // contact form
  await page.goto(BASE + "/contact/", { waitUntil: "load" });
  await waitIdle(page);
  await page.fill("#ct-name", "Verifier");
  await page.fill("#ct-email", "verifier@example.com");
  await page.fill("#ct-message", "Automated check of the contact form storage path.");
  const [resp] = await Promise.all([
    page.waitForResponse((r) => r.url().includes("/api/contact"), { timeout: 20000 }).catch(() => null),
    page.locator('form[data-shipsite-contact] button[type="submit"]').click(),
  ]);
  await page.waitForTimeout(800);
  const statusText = (await page.locator('[data-shipsite-status]').first().innerText().catch(() => "")).trim();
  let respOk = false;
  if (resp) {
    const body = await resp.json().catch(() => ({}));
    respOk = resp.status() === 200 && (body.stored === true || body.ok === true);
  }
  record("contact form", respOk && statusText.length > 0, `status=${resp ? resp.status() : "no-response"} text="${statusText.slice(0, 60)}"`);

  await ctx.close();

  // ---------- Real fixture (Chromium only) ----------
  if (BROWSER === "chromium" && process.env.SHIPSITE_FIXTURES) {
    try {
      const manifest = JSON.parse(fs.readFileSync(process.env.SHIPSITE_FIXTURES, "utf8"));
      const assign = (manifest.assignments || []).filter((a) => a.tool === "flashcard-generator");
      for (const a of assign) {
        const fx = manifest.fixtures[a.fixture];
        if (!fx) continue;
        const file = path.join(process.cwd(), manifest.dir, fx.file);
        const c2 = await browser.newContext({ viewport: { width: 1440, height: 900 } });
        const p2 = await c2.newPage();
        const e2 = [];
        const f2 = [];
        attach(p2, e2, f2);
        await p2.goto(BASE + "/", { waitUntil: "load" });
        await waitIdle(p2);
        await p2.evaluate(() => {
          try {
            localStorage.clear();
          } catch {
            /* ignore */
          }
        });
        await p2.reload({ waitUntil: "load" });
        const t0 = Date.now();
        await p2.setInputFiles("#fc-pdf", file);
        await p2.locator("[data-primary-action]").click();
        const out = p2.locator("[data-tool-output]");
        const errLoc = p2.locator("[data-tool-error]");
        let finished = false;
        let errored = "";
        const deadline = Date.now() + 8 * 60 * 1000;
        while (Date.now() < deadline) {
          if (await out.count()) {
            finished = true;
            break;
          }
          if (await errLoc.count()) {
            errored = await errLoc.first().innerText();
            break;
          }
          await p2.waitForTimeout(1000);
        }
        const secs = Math.round((Date.now() - t0) / 1000);
        let ok = finished;
        let detail = "";
        if (finished) {
          const cards = await p2.locator(".fc-flipcard").count();
          const [dl] = await Promise.all([
            p2.waitForEvent("download", { timeout: 15000 }),
            p2.locator(".fc-deck-tools button").nth(3).click(),
          ]);
          const buf = fs.readFileSync(await dl.path());
          const text = buf.toString("utf8");
          const lines = text.trim().split(/\r?\n/).length;
          ok = cards > 0 && text.startsWith('"Front","Back"') && lines > 1;
          results.downloads.push({ name: "real-pdf-csv", ok, type: "CSV", bytes: buf.length, file: dl.suggestedFilename() });
          detail = `${cards} cards, csv ${lines - 1} rows ${buf.length} bytes, ${secs}s`;
        } else {
          detail = errored ? `error: ${errored.slice(0, 100)} (${secs}s)` : `no result after ${secs}s`;
        }
        if (e2.length) detail += ` console=${e2[0].slice(0, 60)}`;
        if (f2.length) detail += ` req=${f2[0]}`;
        results.realInput.push({ tool: "flashcard-generator", fixtures: [a.fixture], ok, finished, seconds: secs, detail });
        if (!ok) failed = true;
        await c2.close();
      }
    } catch (e) {
      results.realInput.push({ tool: "flashcard-generator", fixtures: [], ok: false, finished: false, seconds: 0, detail: String(e).slice(0, 160) });
      failed = true;
    }
  }

  // ---------- Phone ----------
  if (BROWSER === "chromium") {
    const pctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    await pctx.addInitScript(() => {
      try {
        // @ts-ignore
        delete Navigator.prototype.gpu;
      } catch {
        /* ignore */
      }
    });
    const pp = await pctx.newPage();
    attach(pp, errors, failedReqs);
    await pp.goto(BASE + "/", { waitUntil: "load" });
    await waitIdle(pp);
    const phoneDims = await pp.evaluate(() => ({ sw: document.documentElement.scrollWidth, vw: window.innerWidth }));
    noteOverflow("phone /", phoneDims.sw, phoneDims.vw);
    const phoneGeo = await pp.evaluate(() => {
      const b = document.querySelector("[data-primary-action]");
      const n = document.querySelector("#fc-notes");
      return {
        primaryBottom: b ? Math.round(b.getBoundingClientRect().bottom) : null,
        notesTop: n ? Math.round(n.getBoundingClientRect().top) : null,
        vh: window.innerHeight,
      };
    });
    record("phone tool on first screen", phoneGeo.notesTop !== null && phoneGeo.primaryBottom !== null && phoneGeo.primaryBottom <= phoneGeo.vh, JSON.stringify(phoneGeo));
    await toolFlow(pp, "phone");
    for (const r of ["/pricing/", "/contact/", "/privacy/", "/terms/", "/cookies/", "/refund/"]) {
      await pp.goto(BASE + r, { waitUntil: "load" });
      await waitIdle(pp);
      const d = await pp.evaluate(() => ({ sw: document.documentElement.scrollWidth, vw: window.innerWidth }));
      noteOverflow(`phone ${r}`, d.sw, d.vw);
    }
    await pctx.close();
  }

  await browser.close();

  results.consoleErrors = errors.slice(0, 10);
  results.failedRequests = failedReqs.slice(0, 10);
  if (errors.length || failedReqs.length) failed = true;

  console.log("VERIFY_LIVE " + JSON.stringify(results));
  process.exit(failed ? 1 : 0);
}

run().catch((e) => {
  console.error("VERIFY_LIVE_FATAL", e);
  process.exit(1);
});
