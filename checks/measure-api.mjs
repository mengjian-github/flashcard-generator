// Measurements of the site's Worker API against the pricing contract and the
// backend contract. Runs from the site root with SHIPSITE_URL set (verify_live).
// Each line is `MEASURE {...}`; exit 0 only when every one is within bounds.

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

async function getJson(path, init) {
  const res = await fetch(base + path, init);
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* not JSON */
  }
  return { res, json, text };
}

function claim(body) {
  return getJson("/api/usage/claim", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

// 1. /api/pay/plan: the free tier's real limits and the plans catalog.
try {
  const { res, json } = await getJson("/api/pay/plan");
  const free = json && json.limits;
  const ok =
    res.status === 200 &&
    json &&
    typeof json.plan === "string" &&
    free &&
    free.pages_per_document === 50 &&
    free.characters_per_deck === 80000 &&
    free.export_anki_tsv === false;
  record(
    "pay/plan free limits",
    ok,
    free ? `${free.pages_per_document} pages / ${free.characters_per_deck} chars` : res.status,
    "limits",
    "50 pages, 80000 characters, anki tsv false",
  );
  const plans = json && json.plans;
  const hasPro =
    plans &&
    (Array.isArray(plans)
      ? plans.some((p) => p && (p.id === "pro" || p.tier === "pro" || p.tier_id === "pro"))
      : Boolean(plans.pro));
  record("pay/plan lists pro", Boolean(hasPro), hasPro ? "present" : "missing", "plans", "pro tier in plan catalog");
} catch (err) {
  record("pay/plan free limits", false, String(err), "error", "GET /api/pay/plan");
}

// 2. Over the free page allowance: allowed false with limit_pages.
try {
  const { res, json } = await claim({ kind: "generate", pages: 60, characters: 4000, documents: 1 });
  const ok = res.status === 200 && json && json.allowed === false && json.error === "limit_pages";
  record("claim 60 pages over free limit", Boolean(ok), json ? String(json.error) : res.status, "reason", "limit_pages");
} catch (err) {
  record("claim 60 pages over free limit", false, String(err), "error", "POST /api/usage/claim");
}

// 3. Over the free character allowance: allowed false with limit_characters.
try {
  const { res, json } = await claim({ kind: "generate", pages: 0, characters: 90000, documents: 1 });
  const ok = res.status === 200 && json && json.allowed === false && json.error === "limit_characters";
  record(
    "claim 90000 chars over free limit",
    Boolean(ok),
    json ? String(json.error) : res.status,
    "reason",
    "limit_characters",
  );
} catch (err) {
  record("claim 90000 chars over free limit", false, String(err), "error", "POST /api/usage/claim");
}

// 4. Within the free allowance: allowed true.
try {
  const { res, json } = await claim({ kind: "generate", pages: 3, characters: 500, documents: 1 });
  const ok = res.status === 200 && json && json.allowed === true;
  record("claim within free allowance", Boolean(ok), json ? String(json.allowed) : res.status, "allowed", "allowed true");
} catch (err) {
  record("claim within free allowance", false, String(err), "error", "POST /api/usage/claim");
}

// 5. /api/pay/status answers mode and keysBound.
try {
  const { res, json } = await getJson("/api/pay/status");
  const ok = res.status === 200 && json && typeof json.keysBound === "boolean" && typeof json.mode === "string";
  record(
    "pay/status shape",
    Boolean(ok),
    json ? `${json.keysBound}/${json.mode}` : res.status,
    "status",
    "keysBound boolean, mode string",
  );
} catch (err) {
  record("pay/status shape", false, String(err), "error", "GET /api/pay/status");
}

// 6. /api/pay/checkout never answers a bare 5xx or a non-JSON 200: with keys it
// redirects to the provider, without keys it says so in JSON.
try {
  const res = await fetch(base + "/api/pay/checkout?plan=pro", { redirect: "manual" });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* not JSON: fine for a redirect body */
  }
  const redirected = res.status >= 300 && res.status < 400 && Boolean(res.headers.get("location"));
  const cleanError = res.status >= 400 && res.status < 500 && json && typeof json.error === "string";
  // A 503 with a JSON `api_key_missing` code is the honest not-connected state.
  const notConnected = res.status === 503 && json && typeof json.error === "string";
  const ok = redirected || cleanError || notConnected;
  record(
    "pay/checkout answers a person",
    Boolean(ok),
    redirected ? `redirect ${res.status}` : `${res.status} ${json && json.error ? json.error : "non-json"}`,
    "status",
    "3xx to provider, or 4xx/503 JSON error — never 5xx HTML",
  );
} catch (err) {
  record("pay/checkout answers a person", false, String(err), "error", "GET /api/pay/checkout");
}

// 7. Contact form storage: POST /api/_site/contact stores the message.
try {
  const { res, json } = await getJson("/api/_site/contact", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: "Measure Check",
      email: "measure@example.com",
      message: "Automated measurement of the contact form storage path.",
    }),
  });
  const ok = res.status >= 200 && res.status < 300 && json && (json.ok === true || json.stored === true);
  record(
    "contact form stores a message",
    Boolean(ok),
    json ? JSON.stringify(json).slice(0, 80) : res.status,
    "status",
    "2xx with ok true",
  );
} catch (err) {
  record("contact form stores a message", false, String(err), "error", "POST /api/_site/contact");
}

process.exit(failed === 0 ? 0 : 1);
