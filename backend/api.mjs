// Flashcard Generator — site API (Cloudflare Worker module).
// Routes: /api/pay/plan, /api/pay/status, /api/pay/checkout, /api/pay/return,
// /api/pay/webhook, /api/pay/portal, /api/usage/claim, /api/_site/contact,
// /api/_site/events, /api/auth/me, /api/auth/logout.
// No note, PDF or card text is ever sent to or stored by this Worker.

const JSON_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
};

export const TIER_LIMITS = {
  free: {
    pages_per_document: 50,
    characters_per_deck: 80000,
    documents_per_merge: 1,
    decks: 3,
    templates: 0,
    export_csv: true,
    export_anki_tsv: false,
  },
  pro: {
    pages_per_document: 200,
    characters_per_deck: 250000,
    documents_per_merge: 5,
    decks: 50,
    templates: 0,
    export_csv: true,
    export_anki_tsv: true,
  },
  studio: {
    pages_per_document: 500,
    characters_per_deck: 600000,
    documents_per_merge: 15,
    decks: 200,
    templates: 10,
    export_csv: true,
    export_anki_tsv: true,
  },
};

export const TIER_PRICES = {
  free: { monthly: 0, annual: 0 },
  pro: { monthly: 799, annual: 7990 },
  studio: { monthly: 1499, annual: 14990 },
};

const TIER_PERKS = {
  free: [
    'Up to 3 decks a month',
    '50 pages and 80,000 characters per deck',
    'CSV export',
  ],
  pro: [
    'Up to 50 decks a month',
    '200 pages and 250,000 characters per deck',
    'Merge up to 5 documents into one deck',
    'Anki-ready TSV export',
  ],
  studio: [
    'Up to 200 decks a month',
    '500 pages and 600,000 characters per deck',
    'Merge up to 15 documents into one deck',
    '10 card templates',
    'Anki-ready TSV export',
  ],
};

const COOKIE = 'fc_vid';
const COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...JSON_HEADERS, ...extraHeaders },
  });
}

function notFound() {
  return json({ ok: false, error: 'not_found' }, 404);
}

function badRequest(error, status = 400) {
  return json({ ok: false, error }, status);
}

function isHttps(url) {
  return url.protocol === 'https:';
}

function parseCookies(request) {
  const out = {};
  const raw = request.headers.get('cookie') || '';
  for (const part of raw.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    const v = part.slice(i + 1).trim();
    if (k) out[k] = decodeURIComponent(v);
  }
  return out;
}

function randomId(prefix = '') {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let hex = '';
  for (const b of bytes) hex += b.toString(16).padStart(2, '0');
  return prefix + hex;
}

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  let hex = '';
  for (const b of new Uint8Array(digest)) hex += b.toString(16).padStart(2, '0');
  return hex;
}

function hexEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function hmacHex(secret, payload) {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload));
  let hex = '';
  for (const b of new Uint8Array(sig)) hex += b.toString(16).padStart(2, '0');
  return hex;
}

// ---------- visitor identity ----------

async function ensureVisitor(request, env, url) {
  const cookies = parseCookies(request);
  let vid = cookies[COOKIE];
  let setCookie = null;
  if (!vid || !/^[a-f0-9]{32}$/.test(vid)) {
    vid = randomId();
    const secure = isHttps(url) ? '; Secure' : '';
    setCookie = `${COOKIE}=${vid}; Path=/; Max-Age=${COOKIE_MAX_AGE}; HttpOnly; SameSite=Lax${secure}`;
    try {
      await env.DB.prepare(
        'INSERT OR IGNORE INTO fc_visitors (id, created_at, tier) VALUES (?, ?, ?)',
      )
        .bind(vid, new Date().toISOString(), 'free')
        .run();
    } catch {
      /* DB unavailable: identity still works for this response */
    }
  }
  return { vid, setCookie };
}

function periodStart(now = new Date()) {
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}-01`;
}

async function activeSubscription(env, vid) {
  if (!env.DB || !vid) return null;
  try {
    const nowIso = new Date().toISOString();
    const row = await env.DB.prepare(
      `SELECT * FROM fc_subscriptions
        WHERE visitor_id = ? AND status IN ('active', 'trialing')
          AND (current_period_end IS NULL OR current_period_end > ?)
        ORDER BY updated_at DESC LIMIT 1`,
    )
      .bind(vid, nowIso)
      .first();
    return row || null;
  } catch {
    return null;
  }
}

async function resolveTier(env, vid) {
  const sub = await activeSubscription(env, vid);
  if (sub && (sub.tier === 'pro' || sub.tier === 'studio')) return sub.tier;
  return 'free';
}

async function usageFor(env, vid) {
  const ps = periodStart();
  if (!env.DB || !vid) return { period_start: ps, usage_count: 0, decks_used: 0, characters_used: 0 };
  try {
    const row = await env.DB.prepare(
      'SELECT * FROM usage_limits WHERE visitor_id = ? AND period_start = ?',
    )
      .bind(vid, ps)
      .first();
    return {
      period_start: ps,
      usage_count: row ? row.usage_count || 0 : 0,
      decks_used: row ? row.decks_count || 0 : 0,
      characters_used: row ? row.chars_count || 0 : 0,
    };
  } catch {
    return { period_start: ps, usage_count: 0, decks_used: 0, characters_used: 0 };
  }
}

function planCatalog() {
  const plans = {};
  for (const tier of ['free', 'pro', 'studio']) {
    plans[tier] = {
      id: tier,
      name: tier === 'free' ? 'Free' : tier === 'pro' ? 'Pro' : 'Studio',
      price: { ...TIER_PRICES[tier], currency: 'USD' },
      limits: { ...TIER_LIMITS[tier] },
      perks: [...TIER_PERKS[tier]],
    };
  }
  return plans;
}

// ---------- payment environment ----------

function paymentEnv(env) {
  const production = env.SHIPSITE_ENVIRONMENT === 'production';
  const mode = production ? 'live' : 'test';
  const key = production
    ? env.PAYMENT_SECRET_KEY || ''
    : env.PAYMENT_TEST_SECRET_KEY || env.PAYMENT_SECRET_KEY || '';
  const webhookSecret = production
    ? env.STRIPE_WEBHOOK_SECRET || env.PAYMENT_WEBHOOK_SECRET || ''
    : env.PAYMENT_TEST_WEBHOOK_SECRET || env.PAYMENT_TEST_STRIPE_WEBHOOK_SECRET || env.STRIPE_WEBHOOK_SECRET || env.PAYMENT_WEBHOOK_SECRET || '';
  return { production, mode, key, webhookSecret, project: env.SHIPSITE_PROJECT_ID || '' };
}

async function stripe(env, mode, method, path, params) {
  const pay = paymentEnv(env);
  const key = pay.key;
  if (!key) return { ok: false, error: 'payments_not_configured', status: 503 };
  const init = {
    method,
    headers: {
      Authorization: `Bearer ${key}`,
      'Stripe-Version': '2024-06-20',
    },
  };
  let url = `https://api.stripe.com/v1/${path}`;
  if (method === 'GET' && params) {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) qs.append(k, String(v));
    url += `?${qs.toString()}`;
  } else if (params) {
    init.headers['Content-Type'] = 'application/x-www-form-urlencoded';
    init.body = new URLSearchParams(params).toString();
  }
  try {
    const res = await fetch(url, init);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { ok: false, error: data?.error?.message || `stripe_http_${res.status}`, status: 502, data };
    }
    return { ok: true, data };
  } catch (e) {
    return { ok: false, error: 'stripe_unreachable', status: 502 };
  }
}

function splitPlanParam(planParam, periodParam) {
  const raw = String(planParam || '').toLowerCase().trim();
  let tier = raw;
  let period = String(periodParam || '').toLowerCase().trim();
  if (tier.endsWith('_yearly') || tier.endsWith('_annual')) {
    tier = tier.replace(/_(yearly|annual)$/, '');
    period = 'annual';
  } else if (tier.endsWith('_monthly')) {
    tier = tier.replace(/_monthly$/, '');
    period = 'monthly';
  }
  if (period === 'year' || period === 'yearly') period = 'annual';
  if (period === 'month' || period === 'month') period = 'monthly';
  if (period !== 'annual') period = 'monthly';
  if (tier !== 'pro' && tier !== 'studio') return null;
  return { tier, period };
}

async function resolvePriceId(env, tier) {
  const pay = paymentEnv(env);
  if (!pay.project) return { ok: false, error: 'project_id_missing' };
  const query = `metadata['shipsite_project_id']:'${pay.project}' AND metadata['shipsite_tier_id']:'${tier}'`;
  const found = await stripe(env, pay.mode, 'GET', 'products/search', { query, limit: 10 });
  if (!found.ok) return { ok: false, error: found.error };
  const products = Array.isArray(found.data?.data) ? found.data.data : [];
  const product = products.find(
    (p) => p && p.metadata && p.metadata.shipsite_project_id === pay.project && p.metadata.shipsite_tier_id === tier,
  );
  if (!product) return { ok: false, error: 'product_not_found' };
  const prices = await stripe(env, pay.mode, 'GET', 'prices', {
    product: product.id,
    active: 'true',
    limit: 20,
  });
  if (!prices.ok) return { ok: false, error: prices.error };
  return { ok: true, product, prices: Array.isArray(prices.data?.data) ? prices.data.data : [] };
}

function pickPrice(prices, tier, period) {
  const wantInterval = period === 'annual' ? 'year' : 'month';
  const wantAmount = TIER_PRICES[tier][period];
  const match = prices.find(
    (p) =>
      p &&
      p.active !== false &&
      p.type === 'recurring' &&
      p.recurring?.interval === wantInterval &&
      p.unit_amount === wantAmount &&
      p.currency?.toLowerCase() === 'usd',
  );
  return match || null;
}

// ---------- order / grant (atomic, idempotent) ----------

async function upsertWebhookEvent(env, id, provider, mode, kind) {
  try {
    const res = await env.DB.prepare(
      'INSERT OR IGNORE INTO fc_webhook_events (id, provider, mode, kind, created_at) VALUES (?, ?, ?, ?, ?)',
    )
      .bind(id, provider, mode, kind, new Date().toISOString())
      .run();
    return res.meta ? res.meta.changes !== 0 : true;
  } catch {
    return false;
  }
}

async function grantOrder(env, order, details = {}) {
  const now = new Date().toISOString();
  if (!env.DB || !order) return false;
  try {
    await env.DB.prepare(
      `UPDATE fc_orders
          SET status = ?, updated_at = ?, provider_subscription_id = COALESCE(?, provider_subscription_id),
              provider_customer_id = COALESCE(?, provider_customer_id), email = COALESCE(?, email)
        WHERE id = ?`,
    )
      .bind(
        details.status || 'paid',
        now,
        details.subscriptionId || null,
        details.customerId || null,
        details.email || null,
        order.id,
      )
      .run();
    if (order.visitor_id) {
      await env.DB.prepare(
        'UPDATE fc_visitors SET tier = ?, stripe_customer_id = COALESCE(?, stripe_customer_id), email = COALESCE(?, email) WHERE id = ?',
      )
        .bind(order.tier, details.customerId || null, details.email || null, order.visitor_id)
        .run();
    }
    if (details.subscriptionId) {
      const existing = await env.DB.prepare(
        'SELECT id FROM fc_subscriptions WHERE provider = ? AND mode = ? AND provider_subscription_id = ?',
      )
        .bind('stripe', order.mode, details.subscriptionId)
        .first();
      if (existing) {
        await env.DB.prepare(
          `UPDATE fc_subscriptions
              SET status = ?, current_period_end = COALESCE(?, current_period_end), tier = ?,
                  provider_customer_id = COALESCE(?, provider_customer_id), email = COALESCE(?, email),
                  updated_at = ?
            WHERE id = ?`,
        )
          .bind(
            details.subscriptionStatus || 'active',
            details.currentPeriodEnd || null,
            order.tier,
            details.customerId || null,
            details.email || null,
            now,
            existing.id,
          )
          .run();
      } else {
        await env.DB.prepare(
          `INSERT INTO fc_subscriptions
             (id, visitor_id, email, provider, mode, provider_subscription_id, provider_customer_id,
              tier, status, current_period_end, updated_at)
           VALUES (?, ?, ?, 'stripe', ?, ?, ?, ?, ?, ?, ?)`,
        )
          .bind(
            randomId('sub_'),
            order.visitor_id || null,
            details.email || null,
            order.mode,
            details.subscriptionId,
            details.customerId || null,
            order.tier,
            details.subscriptionStatus || 'active',
            details.currentPeriodEnd || null,
            now,
          )
          .run();
      }
    }
    return true;
  } catch {
    return false;
  }
}

function orderIdFor(project, mode, sessionId) {
  return `ord_${(project || 'fc')}_${mode}_${String(sessionId || '').slice(-24)}`;
}

async function fulfillStripeEvent(event, env) {
  const pay = paymentEnv(env);
  if (!event || typeof event !== 'object') return { ok: false };
  const type = event.type || '';
  const obj = event.data?.object || {};
  const eventId = event.id || randomId('evt_');

  // Only events tagged with this project are ours; acknowledge the rest without side effects.
  const projectTag =
    obj.metadata?.shipsite_project_id ||
    obj.subscription_details?.metadata?.shipsite_project_id ||
    null;
  if (projectTag && pay.project && projectTag !== pay.project) {
    return { ok: true, ignored: true };
  }

  const fresh = await upsertWebhookEvent(env, eventId, 'stripe', pay.mode, type);
  if (!fresh) return { ok: true, duplicate: true };

  if (type === 'checkout.session.completed' || type === 'checkout.session.async_payment_succeeded') {
    const sessionId = obj.id;
    if (!sessionId) return { ok: true };
    const row = await env.DB.prepare(
      'SELECT * FROM fc_orders WHERE provider = ? AND mode = ? AND provider_session_id = ?',
    )
      .bind('stripe', pay.mode, sessionId)
      .first();
    if (!row) return { ok: true, unknown_order: true };
    if (pay.project && row.project && row.project !== pay.project) return { ok: true, ignored: true };
    if (obj.metadata?.order_id && obj.metadata.order_id !== row.id) return { ok: true, mismatch: true };
    const paid =
      obj.payment_status === 'paid' ||
      obj.payment_status === 'no_payment_required' ||
      obj.status === 'complete';
    if (!paid) return { ok: true, pending: true };
    let currentPeriodEnd = null;
    if (obj.subscription) {
      const sub = await stripe(env, pay.mode, 'GET', `subscriptions/${obj.subscription}`);
      if (sub.ok && sub.data) {
        const end = sub.data.current_period_end;
        currentPeriodEnd = end ? new Date(end * 1000).toISOString() : null;
      }
    }
    await grantOrder(env, row, {
      status: 'paid',
      subscriptionId: typeof obj.subscription === 'string' ? obj.subscription : obj.subscription?.id || null,
      customerId: typeof obj.customer === 'string' ? obj.customer : obj.customer?.id || null,
      email: obj.customer_details?.email || obj.customer_email || null,
      currentPeriodEnd,
    });
    return { ok: true };
  }

  if (type === 'customer.subscription.updated' || type === 'customer.subscription.deleted') {
    const subId = obj.id;
    if (!subId) return { ok: true };
    const mapping = { active: 'active', trialing: 'trialing', past_due: 'past_due', canceled: 'canceled', unpaid: 'unpaid', incomplete_expired: 'canceled' };
    const status = type === 'customer.subscription.deleted' ? 'canceled' : mapping[obj.status] || obj.status || 'active';
    const end = obj.current_period_end ? new Date(obj.current_period_end * 1000).toISOString() : null;
    const subRow = await env.DB.prepare(
      'SELECT * FROM fc_subscriptions WHERE provider = ? AND mode = ? AND provider_subscription_id = ?',
    )
      .bind('stripe', pay.mode, subId)
      .first();
    if (subRow) {
      await env.DB.prepare(
        'UPDATE fc_subscriptions SET status = ?, current_period_end = COALESCE(?, current_period_end), updated_at = ? WHERE id = ?',
      )
        .bind(status, end, new Date().toISOString(), subRow.id)
        .run();
    } else if (obj.metadata?.shipsite_project_id === pay.project) {
      await env.DB.prepare(
        `INSERT OR IGNORE INTO fc_subscriptions
           (id, visitor_id, email, provider, mode, provider_subscription_id, provider_customer_id, tier, status, current_period_end, updated_at)
         VALUES (?, NULL, NULL, 'stripe', ?, ?, ?, ?, ?, ?, ?)`,
      )
        .bind(
          randomId('sub_'),
          pay.mode,
          subId,
          typeof obj.customer === 'string' ? obj.customer : obj.customer?.id || null,
          obj.metadata?.shipsite_tier_id || 'pro',
          status,
          end,
          new Date().toISOString(),
        )
        .run();
    }
    return { ok: true };
  }

  if (type === 'charge.refunded' || type === 'refund.created') {
    const customerId = typeof obj.customer === 'string' ? obj.customer : obj.customer?.id || null;
    if (customerId) {
      await env.DB.prepare(
        "UPDATE fc_subscriptions SET status = 'refunded', updated_at = ? WHERE provider = 'stripe' AND mode = ? AND provider_customer_id = ?",
      )
        .bind(new Date().toISOString(), pay.mode, customerId)
        .run();
    }
    return { ok: true };
  }

  return { ok: true, ignored: true };
}

export { fulfillStripeEvent };

// ---------- route handlers ----------

async function handlePlan(request, env, url) {
  const { vid, setCookie } = await ensureVisitor(request, env, url);
  const tier = await resolveTier(env, vid);
  const usage = await usageFor(env, vid);
  const pay = paymentEnv(env);
  return json(
    {
      ok: true,
      plan: tier,
      tier,
      salesOpen: Boolean(pay.key),
      limits: { ...TIER_LIMITS[tier] },
      usage,
      plans: planCatalog(),
    },
    200,
    setCookie ? { 'Set-Cookie': setCookie } : {},
  );
}

async function handleStatus(env) {
  const pay = paymentEnv(env);
  const products = {};
  if (pay.key && pay.project) {
    for (const tier of ['pro', 'studio']) {
      const resolved = await resolvePriceId(env, tier);
      if (resolved.ok) {
        products[tier] = {
          product: resolved.product.id,
          monthly: pickPrice(resolved.prices, tier, 'monthly')?.id || null,
          annual: pickPrice(resolved.prices, tier, 'annual')?.id || null,
        };
      } else {
        products[tier] = { product: null, monthly: null, annual: null };
      }
    }
  }
  return json({
    ok: true,
    keysBound: Boolean(pay.key),
    mode: pay.key ? pay.mode : 'setup',
    ready: Boolean(pay.key),
    project: pay.project || null,
    products,
  });
}

async function handleUsageClaim(request, env, url) {
  if (request.method !== 'POST') return badRequest('method_not_allowed', 405);
  const { vid, setCookie } = await ensureVisitor(request, env, url);
  let body = {};
  try {
    body = await request.json();
  } catch {
    return badRequest('invalid_json');
  }
  const kind = String(body.kind || 'generate').slice(0, 40);
  const pages = Math.max(0, Math.floor(Number(body.pages) || 0));
  const characters = Math.max(0, Math.floor(Number(body.characters) || 0));
  const documents = Math.max(1, Math.floor(Number(body.documents) || 1));
  const idemKey = body.idempotency_key ? String(body.idempotency_key).slice(0, 120) : null;

  const tier = await resolveTier(env, vid);
  const limits = TIER_LIMITS[tier];
  const usage = await usageFor(env, vid);

  if (idemKey && env.DB) {
    try {
      const prior = await env.DB.prepare(
        'SELECT idem_key FROM fc_claims WHERE visitor_id = ? AND idem_key = ?',
      )
        .bind(vid, idemKey)
        .first();
      if (prior) {
        return json(
          { ok: true, allowed: true, duplicate: true, plan: tier, limits, usage },
          200,
          setCookie ? { 'Set-Cookie': setCookie } : {},
        );
      }
    } catch {
      /* table missing: continue */
    }
  }

  let reason = null;
  if (pages > limits.pages_per_document) reason = 'limit_pages';
  else if (characters > limits.characters_per_deck) reason = 'limit_characters';
  else if (documents > limits.documents_per_merge) reason = 'limit_documents';
  else if ((usage.decks_used || 0) >= limits.decks && limits.decks > 0) reason = 'limit_decks';

  const headers = setCookie ? { 'Set-Cookie': setCookie } : {};
  if (reason) {
    return json(
      {
        ok: false,
        allowed: false,
        error: reason,
        reason,
        plan: tier,
        limits,
        usage,
        needed: {
          pages: pages > limits.pages_per_document ? pages : 0,
          characters: characters > limits.characters_per_deck ? characters : 0,
        },
      },
      200,
      headers,
    );
  }

  try {
    const now = new Date().toISOString();
    const ps = periodStart();
    await env.DB.prepare(
      `INSERT INTO usage_limits (visitor_id, period_start, usage_count, decks_count, chars_count, updated_at)
       VALUES (?, ?, 1, ?, ?, ?)
       ON CONFLICT(visitor_id, period_start) DO UPDATE SET
         usage_count = usage_count + 1,
         decks_count = decks_count + excluded.decks_count,
         chars_count = chars_count + excluded.chars_count,
         updated_at = excluded.updated_at`,
    )
      .bind(vid, ps, kind === 'generate' ? 1 : 0, characters, now)
      .run();
    await env.DB.prepare(
      'INSERT OR IGNORE INTO fc_claims (visitor_id, idem_key, created_at) VALUES (?, ?, ?)',
    )
      .bind(vid, idemKey || randomId('claim_'), now)
      .run();
    await env.DB.prepare(
      'INSERT INTO fc_usage (visitor_id, created_at, kind, pages, characters) VALUES (?, ?, ?, ?, ?)',
    )
      .bind(vid, now, kind, pages, characters)
      .run();
  } catch {
    /* metering table unavailable: still allow the browser job */
  }

  const after = await usageFor(env, vid);
  return json({ ok: true, allowed: true, plan: tier, limits, usage: after }, 200, headers);
}

function originOf(request, env) {
  const url = new URL(request.url);
  return url.origin;
}

async function handleCheckout(request, env, url) {
  const pay = paymentEnv(env);
  if (!pay.key) return badRequest('payments_not_configured', 503);
  const parsed = splitPlanParam(url.searchParams.get('plan'), url.searchParams.get('period'));
  if (!parsed) return badRequest('unknown_plan');
  const { tier, period } = parsed;
  const { vid, setCookie } = await ensureVisitor(request, env, url);
  const headers = setCookie ? { 'Set-Cookie': setCookie } : {};

  const resolved = await resolvePriceId(env, tier);
  if (!resolved.ok) return json({ ok: false, error: resolved.error === 'product_not_found' ? 'product_not_found' : 'payments_unavailable' }, 503, headers);
  const price = pickPrice(resolved.prices, tier, period);
  if (!price) return json({ ok: false, error: 'price_not_found' }, 503, headers);

  const orderId = randomId('ord_');
  const now = new Date().toISOString();
  const amount = TIER_PRICES[tier][period] / 100;
  try {
    await env.DB.prepare(
      `INSERT INTO fc_orders
        (id, created_at, updated_at, visitor_id, project, tier, period, amount_usd, currency, provider, mode, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'usd', 'stripe', ?, 'pending')`,
    )
      .bind(orderId, now, now, vid, pay.project, tier, period, amount, pay.mode)
      .run();
  } catch {
    return json({ ok: false, error: 'storage_unavailable' }, 503, headers);
  }

  const origin = originOf(request, env);
  const params = {
    mode: 'subscription',
    'line_items[0][price]': price.id,
    'line_items[0][quantity]': 1,
    client_reference_id: orderId,
    'metadata[shipsite_project_id]': pay.project,
    'metadata[shipsite_tier_id]': tier,
    'metadata[order_id]': orderId,
    'metadata[period]': period,
    'subscription_data[metadata][shipsite_project_id]': pay.project,
    'subscription_data[metadata][shipsite_tier_id]': tier,
    'subscription_data[metadata][order_id]': orderId,
    success_url: `${origin}/api/pay/return?session_id={CHECKOUT_SESSION_ID}&order_id=${orderId}`,
    cancel_url: `${origin}/pricing/?checkout=cancelled`,
  };
  const session = await stripe(env, pay.mode, 'POST', 'checkout/sessions', params);
  if (!session.ok) return json({ ok: false, error: 'checkout_failed' }, 502, headers);
  const s = session.data;
  try {
    await env.DB.prepare(
      'UPDATE fc_orders SET provider_session_id = ?, updated_at = ? WHERE id = ?',
    )
      .bind(s.id, new Date().toISOString(), orderId)
      .run();
  } catch {
    /* keep going: return path verifies order id */
  }
  if (!s.url) return json({ ok: false, error: 'checkout_failed' }, 502, headers);
  return new Response(null, { status: 302, headers: { ...headers, Location: s.url, 'Cache-Control': 'no-store' } });
}

async function handleReturn(request, env, url) {
  const sessionId = url.searchParams.get('session_id');
  const orderId = url.searchParams.get('order_id');
  const origin = originOf(request, env);
  if (!sessionId) return Response.redirect(`${origin}/pricing/?checkout=failed`, 302);
  const pay = paymentEnv(env);
  const fail = (q) => Response.redirect(`${origin}/pricing/?checkout=${q}`, 302);
  if (!pay.key) return fail('unavailable');

  let order = null;
  try {
    order = await env.DB.prepare(
      'SELECT * FROM fc_orders WHERE provider = ? AND mode = ? AND provider_session_id = ?',
    )
      .bind('stripe', pay.mode, sessionId)
      .first();
    if (!order && orderId) {
      order = await env.DB.prepare('SELECT * FROM fc_orders WHERE id = ? AND mode = ?')
        .bind(orderId, pay.mode)
        .first();
    }
  } catch {
    return fail('error');
  }
  if (!order) return fail('pending');

  const session = await stripe(env, pay.mode, 'GET', `checkout/sessions/${sessionId}`);
  if (!session.ok) return fail('pending');
  const s = session.data;
  if (pay.project && s.metadata?.shipsite_project_id && s.metadata.shipsite_project_id !== pay.project) {
    return fail('pending');
  }
  if (s.metadata?.order_id && s.metadata.order_id !== order.id) return fail('pending');
  if (s.client_reference_id && s.client_reference_id !== order.id) return fail('pending');

  const settled =
    s.payment_status === 'paid' ||
    s.payment_status === 'no_payment_required' ||
    s.status === 'complete';
  if (!settled) return fail('pending');

  let currentPeriodEnd = null;
  if (s.subscription) {
    const sub = await stripe(env, pay.mode, 'GET', `subscriptions/${typeof s.subscription === 'string' ? s.subscription : s.subscription.id}`);
    if (sub.ok && sub.data?.current_period_end) {
      currentPeriodEnd = new Date(sub.data.current_period_end * 1000).toISOString();
    }
  }
  await grantOrder(env, order, {
    status: 'paid',
    subscriptionId: typeof s.subscription === 'string' ? s.subscription : s.subscription?.id || null,
    customerId: typeof s.customer === 'string' ? s.customer : s.customer?.id || null,
    email: s.customer_details?.email || s.customer_email || null,
    currentPeriodEnd,
  });
  const redirect = Response.redirect(`${origin}/?checkout=success`, 302);
  const res = new Response(null, { status: 302, headers: { Location: `${origin}/?checkout=success`, 'Cache-Control': 'no-store' } });
  return res;
}

async function verifyStripeSignature(secret, header, payload) {
  if (!header || !secret) return false;
  const parts = header.split(',').reduce((acc, p) => {
    const [k, v] = p.split('=');
    if (k && v) {
      if (k === 'v1') acc.v1.push(v);
      else acc[k] = v;
    }
    return acc;
  }, { v1: [] });
  if (!parts.t || !parts.v1.length) return false;
  const ts = Number(parts.t);
  if (!Number.isFinite(ts) || Math.abs(Date.now() / 1000 - ts) > 300) return false;
  const expected = await hmacHex(secret, `${parts.t}.${payload}`);
  return parts.v1.some((sig) => hexEqual(expected, sig));
}

async function handleWebhook(request, env) {
  if (request.method !== 'POST') return badRequest('method_not_allowed', 405);
  const pay = paymentEnv(env);
  const raw = await request.text();
  const signature = request.headers.get('stripe-signature') || '';
  const secret = pay.webhookSecret;
  // Verify the signature on the original request before reading the event,
  // touching storage or acknowledging anything. With no signing secret the
  // delivery cannot be verified, so it is refused the same way.
  if (!secret) return json({ ok: false, error: 'invalid_signature' }, 400);
  const valid = await verifyStripeSignature(secret, signature, raw);
  if (!valid) return json({ ok: false, error: 'invalid_signature' }, 400);
  let event;
  try {
    event = JSON.parse(raw);
  } catch {
    return badRequest('invalid_json');
  }
  if (!event || typeof event !== 'object' || Array.isArray(event)) return badRequest('invalid_event');
  if (!pay.key) return json({ ok: false, error: 'payments_not_configured' }, 503);
  try {
    const result = await fulfillStripeEvent(event, env);
    return json({ ok: true, received: true, id: event?.id || null, ...result });
  } catch {
    return json({ ok: false, error: 'fulfillment_failed' }, 503);
  }
}

async function handlePortal(request, env, url) {
  const pay = paymentEnv(env);
  if (!pay.key) return badRequest('payments_not_configured', 503);
  const { vid, setCookie } = await ensureVisitor(request, env, url);
  const headers = setCookie ? { 'Set-Cookie': setCookie } : {};
  let customerId = null;
  try {
    const row = await env.DB.prepare('SELECT stripe_customer_id FROM fc_visitors WHERE id = ?')
      .bind(vid)
      .first();
    customerId = row?.stripe_customer_id || null;
    if (!customerId) {
      const sub = await env.DB.prepare(
        "SELECT provider_customer_id FROM fc_subscriptions WHERE visitor_id = ? AND provider_customer_id IS NOT NULL ORDER BY updated_at DESC LIMIT 1",
      )
        .bind(vid)
        .first();
      customerId = sub?.provider_customer_id || null;
    }
  } catch {
    /* ignore */
  }
  if (!customerId) return json({ ok: false, error: 'no_subscription' }, 400, headers);
  const origin = originOf(request, env);
  const portal = await stripe(env, pay.mode, 'POST', 'billing_portal/sessions', {
    customer: customerId,
    return_url: `${origin}/pricing/`,
  });
  if (!portal.ok || !portal.data?.url) return json({ ok: false, error: 'portal_failed' }, 502, headers);
  return new Response(null, { status: 302, headers: { ...headers, Location: portal.data.url, 'Cache-Control': 'no-store' } });
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

async function handleContact(request, env, url) {
  if (request.method !== 'POST') return badRequest('method_not_allowed', 405);
  let data = {};
  const ctype = request.headers.get('content-type') || '';
  try {
    if (ctype.includes('application/json')) {
      data = await request.json();
    } else {
      const form = await request.formData();
      data = Object.fromEntries(form.entries());
    }
  } catch {
    return badRequest('invalid_body');
  }
  const email = String(data.email || '').trim().slice(0, 254);
  const message = String(data.message || '').trim();
  const name = data.name ? String(data.name).trim().slice(0, 120) : null;
  const path = data.path ? String(data.path).slice(0, 200) : null;
  if (!email || !EMAIL_RE.test(email)) return json({ ok: false, error: 'invalid_email' }, 400);
  if (message.length < 2) return json({ ok: false, error: 'message_required' }, 400);
  if (new TextEncoder().encode(message).length > 8000) return json({ ok: false, error: 'message_too_long' }, 413);

  try {
    const recent = await env.DB.prepare(
      'SELECT COUNT(*) AS n FROM shipsite_contact_messages WHERE email = ? AND created_at > ?',
    )
      .bind(email.toLowerCase(), new Date(Date.now() - 10 * 60 * 1000).toISOString())
      .first();
    if (recent && recent.n >= 5) return json({ ok: false, error: 'rate_limited' }, 429);
  } catch {
    /* table missing: proceed */
  }

  const id = randomId('msg_');
  try {
    await env.DB.prepare(
      'INSERT INTO shipsite_contact_messages (id, created_at, email, name, message, path, user_agent) VALUES (?, ?, ?, ?, ?, ?, ?)',
    )
      .bind(
        id,
        new Date().toISOString(),
        email.toLowerCase(),
        name,
        message,
        path,
        (request.headers.get('user-agent') || '').slice(0, 300),
      )
      .run();
  } catch {
    return json({ ok: false, error: 'storage_unavailable' }, 503);
  }
  return json({ ok: true, id, stored: true });
}

async function handleEvents(request, env) {
  if (request.method !== 'POST') return badRequest('method_not_allowed', 405);
  let body;
  try {
    body = await request.json();
  } catch {
    return badRequest('invalid_json');
  }
  const events = Array.isArray(body) ? body : [body];
  let stored = 0;
  for (const ev of events.slice(0, 20)) {
    if (!ev || typeof ev !== 'object') continue;
    const name = String(ev.name || '').slice(0, 80);
    if (!name) continue;
    const sid = ev.sid ? String(ev.sid).slice(0, 120) : null;
    let props = ev.props && typeof ev.props === 'object' ? ev.props : {};
    try {
      props = JSON.parse(JSON.stringify(props));
    } catch {
      props = {};
    }
    // Aggregate events carry no identifiers.
    const aggregate = !sid || props.mode === 'aggregate';
    if (aggregate) {
      delete props.sid;
      delete props.attempt_id;
      delete props.checkout_ref;
      delete props.checkout_ref_digest;
    }
    const attemptId = aggregate ? null : ev.attempt_id || props.attempt_id || null;
    const propsText = JSON.stringify(props).slice(0, 4000);
    try {
      await env.DB.prepare(
        'INSERT INTO shipsite_events (created_at, name, path, sid, attempt_id, props) VALUES (?, ?, ?, ?, ?, ?)',
      )
        .bind(
          new Date().toISOString(),
          name,
          ev.path ? String(ev.path).slice(0, 300) : null,
          aggregate ? null : sid,
          attemptId,
          propsText,
        )
        .run();
      stored += 1;
    } catch {
      return json({ ok: false, error: 'storage_unavailable' }, 503);
    }
  }
  return json({ ok: true, stored });
}

function clearCookieHeader(name, url) {
  const secure = isHttps(url) ? '; Secure' : '';
  return `${name}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${secure}`;
}

async function handleAuthFallback(request, env, url) {
  const pathname = url.pathname.replace(/\/+$/, '');
  if (pathname === '/api/auth/me' || pathname === '/api/session') {
    const { vid, setCookie } = await ensureVisitor(request, env, url);
    const tier = await resolveTier(env, vid);
    return json(
      { ok: true, signedIn: false, user: null, plan: tier, signInReady: false },
      200,
      setCookie ? { 'Set-Cookie': setCookie } : {},
    );
  }
  if (pathname === '/api/auth/logout') {
    return json({ ok: true }, 200, { 'Set-Cookie': clearCookieHeader(COOKIE, url) });
  }
  if (pathname === '/api/auth/config') {
    return json({ ok: true, signInReady: false });
  }
  return null;
}

export async function handleApi(request, env, ctx) {
  const url = new URL(request.url);
  if (!url.pathname.startsWith('/api/')) return null;
  const pathname = url.pathname.replace(/\/+$/, '');
  const method = request.method.toUpperCase();

  try {
    if (pathname === '/api/pay/plan') {
      if (method !== 'GET' && method !== 'HEAD') return badRequest('method_not_allowed', 405);
      return await handlePlan(request, env, url);
    }
    if (pathname === '/api/pay/status') return await handleStatus(env);
    if (pathname === '/api/usage/claim') return await handleUsageClaim(request, env, url);
    if (pathname === '/api/pay/checkout') return await handleCheckout(request, env, url);
    if (pathname === '/api/pay/return') return await handleReturn(request, env, url);
    if (pathname === '/api/pay/webhook') return await handleWebhook(request, env);
    if (pathname === '/api/pay/portal') return await handlePortal(request, env, url);
    if (pathname === '/api/_site/contact' || pathname === '/api/contact') return await handleContact(request, env, url);
    if (pathname === '/api/_site/events') return await handleEvents(request, env);
    const auth = await handleAuthFallback(request, env, url);
    if (auth) return auth;
    return notFound();
  } catch (e) {
    return json({ ok: false, error: 'server_error' }, 500);
  }
}
