var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// public/season.mjs
var seasons = {
  evergreen: { label: "Texas roots. Straightforward driving safety.", line: "Good people. Safer roads." },
  october: { label: "A little less fright. A lot more peace of mind.", line: "No tricks. Just $25." },
  november: { label: "For the roads that bring us together.", line: "Thankful for safer journeys." },
  december: { label: "A little more peace of mind this Christmas.", line: "Bring the good cheer. Drive with care." }
};
function seasonFor(date = /* @__PURE__ */ new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Chicago",
    year: "numeric",
    month: "numeric"
  }).formatToParts(date);
  const year = Number(parts.find((p) => p.type === "year").value);
  const month = Number(parts.find((p) => p.type === "month").value);
  return year === 2026 ? { 10: "october", 11: "november", 12: "december" }[month] || "evergreen" : "evergreen";
}
__name(seasonFor, "seasonFor");

// attribution.mjs
function acquisition(request) {
  const url = new URL(request.url);
  const clean = /* @__PURE__ */ __name((value) => (value || "").replace(/[^a-zA-Z0-9 _.:/-]/g, "").slice(0, 100), "clean");
  const source = clean(url.searchParams.get("utm_source")).toLowerCase();
  const medium = clean(url.searchParams.get("utm_medium")).toLowerCase();
  const type = ["gclid", "wbraid", "gbraid"].find((k) => /^[A-Za-z0-9_-]{5,256}$/.test(url.searchParams.get(k) || ""));
  let ref = "";
  try {
    ref = new URL(request.headers.get("Referer")).hostname.toLowerCase();
  } catch {
  }
  const internal = ref === "texdds.com" || ref.endsWith(".texdds.com");
  const search = /^(www\.)?google\.[a-z.]+$/.test(ref) || /^(www\.)?(bing\.com|duckduckgo\.com|search\.yahoo\.com|search\.brave\.com)$/.test(ref);
  let channel = "direct_unknown";
  if (type || ["cpc", "ppc", "paidsearch"].includes(medium)) channel = "paid_search";
  else if (search) channel = "organic_search";
  else if (source || ref && !internal) channel = "other_referral";
  else if (url.hostname === "go.texdds.com" && !internal) channel = "campaign_unattributed";
  return {
    channel,
    source: source || (type ? "google" : search ? ref : ref && !internal ? ref : "direct"),
    medium: medium || (type ? "cpc" : search ? "organic" : ref && !internal ? "referral" : "unknown"),
    campaign: clean(url.searchParams.get("utm_campaign")) || "unattributed",
    content: clean(url.searchParams.get("utm_content")),
    clickType: type || null,
    clickId: type ? url.searchParams.get(type) : null,
    explicit: !!type || ["cpc", "ppc", "paidsearch"].includes(medium) || search || !!ref && !internal
  };
}
__name(acquisition, "acquisition");

// google-ads.mjs
async function googleAdsMetrics(env, date) {
  const required = ["ADS_CUSTOMER_ID", "ADS_CAMPAIGN_IDS", "ADS_DEVELOPER_TOKEN", "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "GOOGLE_REFRESH_TOKEN"];
  if (required.some((k) => !env[k])) return { status: "not_connected" };
  const customer = env.ADS_CUSTOMER_ID.replace(/-/g, "");
  const campaigns = env.ADS_CAMPAIGN_IDS.split(",").map((s) => s.trim());
  if (!/^\d{10}$/.test(customer) || !campaigns.every((s) => /^\d+$/.test(s))) return { status: "invalid_configuration" };
  const tokenResult = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    signal: AbortSignal.timeout(1e4),
    body: new URLSearchParams({ client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, refresh_token: env.GOOGLE_REFRESH_TOKEN, grant_type: "refresh_token" })
  });
  if (!tokenResult.ok) return { status: "authorization_failed" };
  const token = await tokenResult.json();
  const headers2 = { "Authorization": `Bearer ${token.access_token}`, "developer-token": env.ADS_DEVELOPER_TOKEN, "Content-Type": "application/json" };
  if (env.ADS_MANAGER_ID) headers2["login-customer-id"] = env.ADS_MANAGER_ID.replace(/-/g, "");
  const result = await fetch(`https://googleads.googleapis.com/v25/customers/${customer}/googleAds:searchStream`, {
    method: "POST",
    headers: headers2,
    signal: AbortSignal.timeout(15e3),
    body: JSON.stringify({ query: `SELECT customer.currency_code, customer.time_zone, metrics.clicks, metrics.impressions, metrics.cost_micros FROM campaign WHERE segments.date = '${date}' AND campaign.id IN (${campaigns.join(",")})` })
  });
  if (!result.ok) return { status: "query_failed" };
  const chunks = await result.json();
  const rows = chunks.flatMap((c) => c.results || []);
  if (!rows.length) return { status: "no_rows" };
  const metrics = { status: "connected", clicks: 0, impressions: 0, costMicros: 0, currency: rows[0].customer.currencyCode, timeZone: rows[0].customer.timeZone };
  for (const row of rows) {
    metrics.clicks += Number(row.metrics.clicks || 0);
    metrics.impressions += Number(row.metrics.impressions || 0);
    metrics.costMicros += Number(row.metrics.costMicros || 0);
  }
  return metrics;
}
__name(googleAdsMetrics, "googleAdsMetrics");

// payment-estimate.mjs
var DAY = 864e5;
var HOSTS = ["go.texdds.com", "www.texdds.com", "texdds.com"];
var PAYMENT_HOSTS = ["stg.texdds.com", "school.texdds.com"];
var MEASUREMENT_VERSION = "dual-host-daily-ip-v2";
var QUERY = `query PaymentTraffic($zone:String!,$filter:ZoneHttpRequestsAdaptiveFilter_InputObject!){
  viewer{zones(filter:{zoneTag:$zone}){httpRequestsAdaptive(limit:1000,filter:$filter,orderBy:[datetime_ASC]){
    clientIP datetime clientRequestHTTPHost clientRequestPath clientRequestHTTPMethodName
    edgeResponseStatus edgeResponseContentTypeName userAgent verifiedBotCategory
  }}}
}`;
var timestamp = /* @__PURE__ */ __name((row) => Date.parse(row.datetime), "timestamp");
function humanDocument(row) {
  if (!row.clientIP || !Number.isFinite(timestamp(row)) || row.clientRequestHTTPMethodName !== "GET") return false;
  if (row.edgeResponseStatus < 200 || row.edgeResponseStatus >= 400) return false;
  if (/bot|crawler|spider|headless|preview|TexDDS-release-validation/i.test(row.userAgent || "")) return false;
  if (row.verifiedBotCategory && !["unknown", "none", "not a bot"].includes(row.verifiedBotCategory.toLowerCase())) return false;
  if (/\.(?:css|js|mjs|map|png|jpe?g|svg|webp|ico|woff2?|gif|mp4|pdf|json|xml|txt)$/i.test(row.clientRequestPath)) return false;
  const mime = (row.edgeResponseContentTypeName || "").toLowerCase();
  return row.edgeResponseStatus >= 300 || !mime || ["unknown", "empty"].includes(mime) || mime.includes("html");
}
__name(humanDocument, "humanDocument");
function entryGroup(row) {
  if (row.clientRequestHTTPHost === "go.texdds.com") return "ppc_page";
  if (!["www.texdds.com", "texdds.com"].includes(row.clientRequestHTTPHost)) return null;
  const path = row.clientRequestPath.toLowerCase();
  if (path === "/" || path === "/index.html") return "homepage";
  if (/^\/texas\/[^/]+(?:\/|$)/.test(path)) return "locality";
  return "other_main_site";
}
__name(entryGroup, "entryGroup");
function searchReferrer(row) {
  return /^(?:(?:www\.)?google\.[a-z.]+|(?:www\.)?(?:bing\.com|duckduckgo\.com|search\.yahoo\.com|search\.brave\.com))$/.test(row.clientRefererHost || "");
}
__name(searchReferrer, "searchReferrer");
function summarizePaymentTraffic(rows, { start, end }) {
  const documents = rows.filter(humanDocument).sort((a, b) => timestamp(a) - timestamp(b));
  const payments = /* @__PURE__ */ new Map();
  let paymentRequests = 0;
  for (const row of documents) {
    if (!PAYMENT_HOSTS.includes(row.clientRequestHTTPHost) || row.clientRequestPath !== "/checkout/pay" || row.edgeResponseStatus >= 300 || timestamp(row) < start || timestamp(row) >= end) continue;
    paymentRequests++;
    if (!payments.has(row.clientIP)) payments.set(row.clientIP, row);
  }
  const origins = { ppc_page: 0, homepage: 0, locality: 0, other_main_site: 0, ambiguous: 0, unknown: 0 };
  let mixedPpcAndMainSite = 0, searchReferredMainSite = 0;
  for (const [ip, payment] of payments) {
    const time = timestamp(payment);
    const earlier = documents.filter((r) => r.clientIP === ip && timestamp(r) >= time - DAY && timestamp(r) <= time && entryGroup(r));
    if (!earlier.length) {
      origins.unknown++;
      continue;
    }
    const first = timestamp(earlier[0]);
    const tied = new Set(earlier.filter((r) => timestamp(r) === first).map(entryGroup));
    const origin = tied.size === 1 ? entryGroup(earlier[0]) : "ambiguous";
    origins[origin]++;
    const groups = new Set(earlier.map(entryGroup));
    if (groups.has("ppc_page") && [...groups].some((g) => g !== "ppc_page")) mixedPpcAndMainSite++;
    if (origin !== "ppc_page" && origin !== "ambiguous" && searchReferrer(earlier[0])) searchReferredMainSite++;
  }
  return {
    status: "available",
    measurementVersion: MEASUREMENT_VERSION,
    paymentHosts: PAYMENT_HOSTS,
    paymentPath: "/checkout/pay",
    paymentRequests,
    uniquePaymentIPs: payments.size,
    origins,
    mixedPpcAndMainSite,
    searchReferredMainSite,
    referrerAvailable: documents.some((r) => Object.hasOwn(r, "clientRefererHost")),
    lookbackHours: 24,
    sampling: "Cloudflare adaptive sample; observed IP counts are not extrapolated",
    metric: "Payment-page reach estimate, not verified new accounts or paid orders",
    method: "First observed public-site page within 24 hours before each IP\u2019s first payment-page visit that day"
  };
}
__name(summarizePaymentTraffic, "summarizePaymentTraffic");
async function collectPaymentEstimate(env, window) {
  if (!env.CF_ANALYTICS_TOKEN || !env.CF_ANALYTICS_ZONE_ID) return { status: "not_connected" };
  let calls = 0;
  let diagnostic;
  async function range(start, end, filter) {
    if (++calls > 35) throw new Error("query_limit");
    const response2 = await fetch("https://api.cloudflare.com/client/v4/graphql", {
      method: "POST",
      signal: AbortSignal.timeout(12e3),
      headers: { Authorization: `Bearer ${env.CF_ANALYTICS_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({ query: QUERY, variables: { zone: env.CF_ANALYTICS_ZONE_ID, filter: { datetime_geq: new Date(start).toISOString(), datetime_lt: new Date(end).toISOString(), requestSource: "eyeball", ...filter } } })
    });
    const data = await response2.json();
    if (!response2.ok || data.errors?.length) {
      const message = JSON.stringify(data.errors || []);
      diagnostic = {
        httpStatus: response2.status,
        code: data.errors?.[0]?.extensions?.code || data.errors?.[0]?.code || null,
        message: String(data.errors?.[0]?.message || "Unsuccessful analytics response").replaceAll(env.CF_ANALYTICS_TOKEN, "[redacted]").replace(/[a-f0-9]{32,}/gi, "[resource-id]").replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, "[ip]").replace(/(?:[a-f0-9]{0,4}:){2,}[a-f0-9]{0,4}/gi, "[ip]").slice(0, 300)
      };
      throw new Error(response2.status === 401 ? "authentication_failed" : /does not have access to the field|not available|not allowed|upgrade|plan|entitle/i.test(message) ? "plan_restricted" : /analytics\.read|permission|authz|unauthorized/i.test(message) ? "permission_denied" : "query_failed");
    }
    const rows = data.data?.viewer?.zones?.[0]?.httpRequestsAdaptive;
    if (!Array.isArray(rows)) {
      diagnostic = { message: "Analytics response did not contain the expected request dataset" };
      throw new Error("query_failed");
    }
    if (rows.length < 1e3) return rows;
    if (end - start <= 6e4) throw new Error("query_limit");
    const middle = Math.floor((start + end) / 2);
    return [...await range(start, middle, filter), ...await range(middle, end, filter)];
  }
  __name(range, "range");
  async function chunks(start, end, filter) {
    const all = [];
    for (let at = start; at < end; at += DAY) all.push(...await range(at, Math.min(at + DAY, end), filter));
    return all;
  }
  __name(chunks, "chunks");
  try {
    const paymentRows = await chunks(window.start, window.end, { clientRequestHTTPHost_in: PAYMENT_HOSTS, clientRequestPath: "/checkout/pay", clientRequestHTTPMethodName: "GET", edgeResponseStatus_geq: 200, edgeResponseStatus_lt: 300 });
    const ips = [...new Set(paymentRows.filter(humanDocument).map((r) => r.clientIP))];
    if (ips.length > 500) throw new Error("query_limit");
    const rows = [...paymentRows];
    for (let i = 0; i < ips.length; i += 50) rows.push(...await chunks(window.start - DAY, window.end, { clientIP_in: ips.slice(i, i + 50), clientRequestHTTPHost_in: HOSTS, clientRequestHTTPMethodName: "GET", edgeResponseStatus_geq: 200, edgeResponseStatus_lt: 400 }));
    return { ...summarizePaymentTraffic(rows, window), collectedAt: Date.now() };
  } catch (error) {
    return { status: ["authentication_failed", "permission_denied", "plan_restricted", "query_limit", "query_failed"].includes(error.message) ? error.message : "temporarily_unavailable", ...diagnostic ? { diagnostic } : {} };
  }
}
__name(collectPaymentEstimate, "collectPaymentEstimate");

// reporting.mjs
var TZ = "America/Chicago";
var recipient = "dekker@osbornventures.com";
function localParts(date) {
  return Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" }).formatToParts(date).filter((p) => p.type !== "literal").map((p) => [p.type, p.value]));
}
__name(localParts, "localParts");
function yesterday(now = /* @__PURE__ */ new Date()) {
  const p = localParts(now);
  return new Date(Date.UTC(+p.year, +p.month - 1, +p.day) - 864e5).toISOString().slice(0, 10);
}
__name(yesterday, "yesterday");
function validDate(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value || "") && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
}
__name(validDate, "validDate");
function dayWindow(date) {
  function midnight(day) {
    const target = (/* @__PURE__ */ new Date(day + "T00:00:00Z")).getTime();
    let guess = target + 6 * 36e5;
    for (let i = 0; i < 3; i++) {
      const p = localParts(new Date(guess));
      guess += target - Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour);
    }
    return guess;
  }
  __name(midnight, "midnight");
  const next = new Date(Date.parse(date) + 864e5).toISOString().slice(0, 10);
  return { start: midnight(date), end: midnight(next) };
}
__name(dayWindow, "dayWindow");
async function storeAdMetrics(env, date, data, provenance) {
  await env.DB.prepare(`INSERT INTO ad_metrics VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(report_date) DO UPDATE SET clicks=excluded.clicks,impressions=excluded.impressions,cost_micros=excluded.cost_micros,currency=excluded.currency,time_zone=excluded.time_zone,provenance=excluded.provenance,updated_at=excluded.updated_at`).bind(date, data.clicks, data.impressions, data.costMicros, data.currency, data.timeZone, provenance, Date.now()).run();
}
__name(storeAdMetrics, "storeAdMetrics");
async function buildReport(env, date) {
  const { start, end } = dayWindow(date);
  const cachedEstimate = await env.DB.prepare("SELECT payload,collected_at FROM payment_estimates WHERE report_date=?").bind(date).first();
  const saved = cachedEstimate ? JSON.parse(cachedEstimate.payload) : null;
  // Keep completed corrected snapshots stable. Older snapshots watched only stg;
  // a successful fresh collection corrects that cache while retaining its source.
  const complete = cachedEstimate && cachedEstimate.collected_at >= end;
  let estimate = complete && saved.measurementVersion === MEASUREMENT_VERSION
    ? saved : await collectPaymentEstimate(env, { start, end });
  if (saved && saved.measurementVersion !== MEASUREMENT_VERSION) {
    if (estimate.status === "available") estimate.supersededEstimate = saved;
    else estimate = {status: "historical_incomplete", reason: estimate.status,
      measurementVersion: MEASUREMENT_VERSION};
  }
  if (estimate.status === "available" && (!cachedEstimate || estimate.collectedAt !== cachedEstimate.collected_at)) {
    await env.DB.prepare("INSERT INTO payment_estimates VALUES (?,?,?) ON CONFLICT(report_date) DO UPDATE SET collected_at=excluded.collected_at,payload=excluded.payload").bind(date, estimate.collectedAt, JSON.stringify(estimate)).run();
  }
  let adsStatus = "not_connected";
  try {
    const google = await googleAdsMetrics(env, date);
    adsStatus = google.status;
    if (google.status === "connected") await storeAdMetrics(env, date, google, "Google Ads API: configured campaigns");
  } catch {
    adsStatus = "temporarily_unavailable";
  }
  const ads = await env.DB.prepare("SELECT * FROM ad_metrics WHERE report_date=?").bind(date).first();
  const sales = await env.DB.prepare("SELECT * FROM reported_sales WHERE report_date=?").bind(date).first();
  const counts = await env.DB.prepare(`SELECT j.channel,
    COUNT(DISTINCT CASE WHEN e.name='landing_view' THEN j.id END) AS landings,
    COUNT(DISTINCT CASE WHEN e.name='enrollment_click' THEN j.id END) AS enrollment_clicks,
    COUNT(DISTINCT CASE WHEN e.name='stg_step' AND e.detail='cart' THEN j.id END) AS cart_visits,
    COUNT(DISTINCT CASE WHEN e.name='stg_step' AND e.detail='checkout' THEN j.id END) AS checkout_visits,
    COUNT(DISTINCT CASE WHEN e.name='stg_step' AND e.detail='completion_page_seen' THEN j.id END) AS completion_page_visits
    FROM events e JOIN journeys j ON j.id=e.journey_id WHERE e.created_at>=? AND e.created_at<? GROUP BY j.channel`).bind(start, end).all();
  const started = Number(env.TRACKING_STARTED_AT || 0);
  const coverage = !started || started >= end ? "not_started" : started > start ? "partial_day" : "full_day";
  return {
    date,
    timeZone: TZ,
    coverage,
    measurementStartedAt: started,
    channels: counts.results,
    reportedSales: sales || null,
    paymentEstimate: estimate,
    observation: { mainSite: false, stg: false },
    ads: ads || null,
    adsStatus: ads ? "available" : adsStatus,
    purchaseTracking: "not_verified",
    attribution: "24-hour browser journey; last observed non-direct acquisition",
    limitations: ["An enrollment-link click is not a verified sale.", "Untagged traffic is not automatically organic.", "Counts are observed browser journeys, not unique people.", "Blocked cookies, opt-outs, bots, and cross-device visits can create gaps."]
  };
}
__name(buildReport, "buildReport");
function reportText(report) {
  const estimate = report.paymentEstimate;
  const available = estimate?.status === "available";
  const lines = [
    `TexDDS daily activity — ${report.date}`,
    "Midnight to midnight, Central Time", "",
    "AT A GLANCE",
    available
      ? `Payment-page visitors (estimate): ${estimate.uniquePaymentIPs}`
      : "Payment-page visitors: unavailable",
    report.reportedSales
      ? `Sales reported by the school: ${report.reportedSales.total}`
      : "Confirmed sales: not connected to this report.",
    "A visit to the payment page does not tell us whether someone paid."
  ];
  if (!available) {
    const reasons = {
      historical_incomplete: "The old report watched the previous checkout address. The full corrected history could not be recovered; the old count should not be used as a sales total.",
      not_connected: "The connection to checkout traffic is not set up.",
      authentication_failed: "The reporting connection needs its access renewed.",
      permission_denied: "The reporting connection does not have permission to read traffic.",
      plan_restricted: "The traffic data needed for this report is not available on the current Cloudflare plan.",
      query_limit: "There was too much traffic to produce a complete count safely."
    };
    lines.push(reasons[estimate?.status] || "Checkout traffic could not be read. Missing data does not mean zero visitors or zero sales.");
  } else {
    if (estimate.uniquePaymentIPs === 0) lines.push("No matching payment-page visits were observed. This does not establish zero sales.");
    if (estimate.supersededEstimate) lines.push("This count was recalculated using both checkout addresses. Earlier emails are unchanged.");
    lines.push("", "HOW PEOPLE REACHED CHECKOUT (ESTIMATED)");
    const names = {ppc_page:"Ad landing page", homepage:"Main website homepage", locality:"City information pages", other_main_site:"Other website pages", ambiguous:"More than one possible starting page", unknown:"Starting page could not be identified"};
    for (const [key,label] of Object.entries(names)) {
      if (estimate.origins?.[key]) lines.push(`${label}: ${estimate.origins[key]}`);
    }
    lines.push("These are earlier pages we could match, not proof that an ad or a search led to a sale.");
  }
  lines.push("", "AD LANDING PAGE");
  if (report.coverage === "not_started") lines.push("Tracking was not running on this date.");
  else {
    const rows = report.channels || [];
    const sum = key => rows.reduce((n,row) => n + Number(row[key] || 0),0);
    lines.push(`Recorded visits: ${sum("landings")}`, `Visits with a course-button click: ${sum("enrollment_clicks")}`);
    if (report.coverage === "partial_day") lines.push("Only part of this day was tracked.");
    lines.push("These counts cover go.texdds.com. Repeat browser visits within the tracking window are grouped; blocked tracking can leave gaps.");
  }
  lines.push("", "GOOGLE ADS");
  if (report.ads) {
    lines.push(`Spent: ${(report.ads.cost_micros / 1e6).toFixed(2)} ${report.ads.currency}`, `Ad clicks: ${report.ads.clicks}`, `Times ads were shown: ${report.ads.impressions}`);
    if (report.ads.time_zone !== TZ) lines.push(`Google Ads uses ${report.ads.time_zone}, so its daily totals may not line up with Central Time.`);
  } else lines.push(report.adsStatus === "not_connected"
    ? "Ad spending and clicks are not connected to this email. This does not mean the ads spent nothing."
    : "Ad spending and clicks could not be retrieved. Missing figures are not zero.");
  lines.push("We cannot yet tell how many completed sales came from ads.");
  if (report.reportedSales?.all_organic) lines.push("The school marked its supplied sales as organic; this was not independently tracked.");
  lines.push("", "HOW TO READ THE ESTIMATE",
    "Payment-page visitors are estimated from distinct internet addresses each day. Shared addresses, repeat visitors, and incomplete traffic logs can make the count higher or lower than the number of people.",
    "The starting page is the first matching website page seen in the previous 24 hours. The report uses existing traffic logs; it does not read orders or payment details.",
    "You do not need to send daily sales totals for this email to run. School totals can be supplied separately to check the estimates.");
  return lines.join("\n");
}
__name(reportText, "reportText");
async function sendReport(env, date) {
  const previous = await env.DB.prepare("SELECT * FROM daily_reports WHERE report_date=?").bind(date).first();
  if (previous?.delivery_status === "sent") return { status: "already_sent", date };
  if (previous?.delivery_status === "sending") return { status: "delivery_pending_review", date };
  const report = await buildReport(env, date);
  await env.DB.prepare(`INSERT INTO daily_reports (report_date,generated_at,payload,delivery_status) VALUES (?,?,?,'prepared') ON CONFLICT(report_date) DO UPDATE SET generated_at=excluded.generated_at,payload=excluded.payload WHERE daily_reports.delivery_status NOT IN ('sent','sending')`).bind(date, Date.now(), JSON.stringify(report)).run();
  if (!env.REPORT_EMAIL || env.EMAIL_ENABLED !== "true") return { status: "email_not_enabled", date };
  const claim = await env.DB.prepare("UPDATE daily_reports SET delivery_status='sending' WHERE report_date=? AND delivery_status='prepared'").bind(date).run();
  if (!(claim.meta?.changes ?? claim.changes)) return { status: "already_claimed", date };
  try {
    const sent = await env.REPORT_EMAIL.send({ to: recipient, from: { email: "daily@reports.texdds.com", name: "TexDDS Daily PPC Report" }, subject: `TexDDS daily activity — ${date}`, text: reportText(report) });
    await env.DB.prepare("UPDATE daily_reports SET delivery_status='sent',message_id=?,sent_at=? WHERE report_date=?").bind(sent?.messageId || "accepted", Date.now(), date).run();
    return { status: "sent", date };
  } catch (error) {
    return { status: "delivery_needs_review", date, errorCode: /^E_[A-Z_]+$/.test(error?.code || "") ? error.code : "unknown" };
  }
}
__name(sendReport, "sendReport");
async function scheduledReport(env, date = /* @__PURE__ */ new Date()) {
  if (localParts(date).hour !== "05") return;
  const day = yesterday(date);
  if (day < "2026-10-02" || day > "2026-12-31") return;
  await sendReport(env, day);
}
__name(scheduledReport, "scheduledReport");
async function reportEndpoint(request, env) {
  const url = new URL(request.url);
  const isAds = url.pathname === "/ops/ad-metrics";
  const secret = isAds ? env.ADS_INGEST_TOKEN : env.REPORT_TOKEN;
  if (!secret || secret.length < 32 || request.headers.get("Authorization") !== `Bearer ${secret}`) return new Response("Not found", { status: 404 });
  const fail = /* @__PURE__ */ __name((status) => new Response("Invalid report request", { status }), "fail");
  let body = {};
  if (request.method === "POST") {
    if (Number(request.headers.get("Content-Length") || 0) > 2048) return fail(413);
    const raw = await request.text();
    if (raw.length > 2048) return fail(413);
    try {
      body = JSON.parse(raw);
    } catch {
      return fail(400);
    }
  }
  const date = body.date || url.searchParams.get("date") || yesterday();
  if (!validDate(date)) return fail(400);
  if (url.pathname === "/ops/report" && request.method === "GET") return Response.json(await buildReport(env, date));
  if (url.pathname === "/ops/report/send" && request.method === "POST") return Response.json(await sendReport(env, date));
  if (url.pathname === "/ops/sales" && request.method === "POST") {
    if (!Number.isInteger(body.total) || body.total < 0 || body.total > 1e4) return fail(400);
    await env.DB.prepare(`INSERT INTO reported_sales VALUES (?,?,?,?,?) ON CONFLICT(report_date) DO UPDATE SET total=excluded.total,all_organic=excluded.all_organic,updated_at=excluded.updated_at,provenance=excluded.provenance`).bind(date, body.total, Number(body.allOrganic === true), "User-reported daily total", Date.now()).run();
    return Response.json({ status: "saved", date, total: body.total });
  }
  if (isAds && request.method === "POST") {
    if (!["clicks", "impressions", "costMicros"].every((k) => Number.isSafeInteger(body[k]) && body[k] >= 0) || !/^[A-Z]{3}$/.test(body.currency || "") || typeof body.timeZone !== "string" || body.timeZone.length > 60) return fail(400);
    await storeAdMetrics(env, date, body, "Google Ads Script: configured campaigns");
    return Response.json({ status: "saved", date });
  }
  return fail(405);
}
__name(reportEndpoint, "reportEndpoint");

// worker.mjs
var COOKIE = "__Host-texdds_ppc";
var TTL = 86400;
var encoder = new TextEncoder();
var destinations = {
  course: "https://school.texdds.com/addreset/1",
  bundle: "https://school.texdds.com/addpackage/1"
};
var headers = {
  "X-Robots-Tag": "noindex, nofollow",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Content-Security-Policy": "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"
};
function response(body = null, status = 200, extra = {}) {
  return new Response(body, { status, headers: { ...headers, ...extra } });
}
__name(response, "response");
function eligible(request) {
  return !/bot|crawler|spider|headless|preview|facebookexternalhit/i.test(request.headers.get("User-Agent") || "") && !/prefetch|prerender/i.test(`${request.headers.get("Purpose")} ${request.headers.get("Sec-Purpose")}`) && request.headers.get("DNT") !== "1" && request.headers.get("Sec-GPC") !== "1";
}
__name(eligible, "eligible");
function cookieValue(request) {
  return (request.headers.get("Cookie") || "").split(";").map((x) => x.trim()).find((x) => x.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1) || "";
}
__name(cookieValue, "cookieValue");
async function key(secret) {
  return crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}
__name(key, "key");
async function signJourney(id, secret, now = Date.now()) {
  const message = `${id}.${Math.floor(now / 1e3)}`;
  const mac = await crypto.subtle.sign("HMAC", await key(secret), encoder.encode(message));
  return `${message}.${Array.from(new Uint8Array(mac), (x) => x.toString(16).padStart(2, "0")).join("")}`;
}
__name(signJourney, "signJourney");
async function readJourney(request, secret, now = Date.now()) {
  if (!secret || !eligible(request)) return null;
  const match = cookieValue(request).match(/^([a-f0-9-]{36})\.(\d{10})\.([a-f0-9]{64})$/);
  if (!match) return null;
  const age = Math.floor(now / 1e3) - Number(match[2]);
  if (age < 0 || age > TTL) return null;
  const mac = Uint8Array.from(match[3].match(/../g), (x) => parseInt(x, 16));
  return await crypto.subtle.verify("HMAC", await key(secret), mac, encoder.encode(`${match[1]}.${match[2]}`)) ? match[1] : null;
}
__name(readJourney, "readJourney");
function cookie(token, hostname, clear = false) {
  return `${COOKIE}=${token}; Path=/; Max-Age=${clear ? 0 : TTL}; HttpOnly; Secure; SameSite=Lax`;
}
__name(cookie, "cookie");
async function ensureJourney(request, env) {
  if (!eligible(request) || !env.DB || env.COOKIE_SECRET?.length < 32 || !env.COOKIE_SECRET) return {};
  const url = new URL(request.url);
  const source = acquisition(request);
  let id = await readJourney(request, env.COOKIE_SECRET);
  if (id) {
    const previous = await env.DB.prepare("SELECT channel,click_id FROM journeys WHERE id=?").bind(id).first();
    const changed = !previous || previous.channel === "unattributed" || source.explicit && (source.channel !== previous.channel || source.clickId && source.clickId !== previous.click_id);
    if (!changed) return { id };
  }
  id = crypto.randomUUID();
  await env.DB.prepare(`INSERT INTO journeys (id,created_at,source,medium,campaign,content,season,ad_click_present,channel,entry_host,click_id_type,click_id)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`).bind(id, Date.now(), source.source, source.medium, source.campaign, source.content, seasonFor(), Number(!!source.clickId), source.channel, url.hostname, source.clickType, source.clickId).run();
  return { id, setCookie: cookie(await signJourney(id, env.COOKIE_SECRET), url.hostname) };
}
__name(ensureJourney, "ensureJourney");
function event(env, id, name, detail = "", placement = "") {
  if (!env.DB || !id) return Promise.resolve();
  return env.DB.prepare(`INSERT OR IGNORE INTO events (journey_id, name, detail, placement, created_at)
    SELECT ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM journeys WHERE id = ?)`).bind(id, name, detail, placement, Date.now(), id).run();
}
__name(event, "event");
function background(ctx, promise) {
  ctx.waitUntil(promise.catch(() => console.warn("Campaign measurement write failed")));
}
__name(background, "background");
var worker_default = {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.hostname !== (env.LANDING_HOST || "go.texdds.com") && !["localhost", "127.0.0.1"].includes(url.hostname)) {
      return response("Unknown campaign host", 404);
    }
    if (url.pathname.startsWith("/ops/")) {
      const operation = await reportEndpoint(request, env);
      const secured = new Response(operation.body, operation);
      for (const [name, value] of Object.entries(headers)) secured.headers.set(name, value);
      return secured;
    }
    if (url.pathname === "/event") {
      if (request.method !== "POST") return response(null, 405, { Allow: "POST" });
      if (request.headers.get("Origin") !== url.origin) return response(null, 403);
      if (!(request.headers.get("Content-Type") || "").startsWith("application/json")) return response(null, 415);
      if (Number(request.headers.get("Content-Length") || 0) > 256) return response(null, 413);
      const raw = await request.text();
      if (raw.length > 256) return response(null, 413);
      let data;
      try {
        data = JSON.parse(raw);
      } catch {
        return response(null, 400);
      }
      if (!["engaged", "phone_click"].includes(data?.name)) return response(null, 400);
      const id = await readJourney(request, env.COOKIE_SECRET);
      if (id) background(ctx, event(env, id, data.name));
      return response(null, 204);
    }
    if (request.method !== "GET" && request.method !== "HEAD") return response(null, 405, { Allow: "GET, HEAD" });
    if (url.pathname.startsWith("/out/")) {
      const offer = url.pathname.slice(5);
      if (!Object.hasOwn(destinations, offer)) return response("Unknown course", 404);
      if (request.method === "GET" && eligible(request)) {
        background(ctx, (async () => {
          const id = await readJourney(request, env.COOKIE_SECRET);
          const placement = ["hero", "offer", "footer"].includes(url.searchParams.get("placement")) ? url.searchParams.get("placement") : "other";
          await event(env, id, "enrollment_click", offer, placement);
        })());
      }
      return response(null, 302, { Location: destinations[offer] });
    }
    if (url.pathname === "/" || url.pathname === "/index.html") {
      const asset2 = await env.ASSETS.fetch(new Request(new URL("/index.html", url), { method: "GET" }));
      const now = Date.now();
      const season = seasonFor(new Date(now));
      let html = (await asset2.text()).replaceAll("{{SEASON}}", season).replaceAll("{{NOW}}", String(now)).replaceAll("{{SEASON_LINE}}", seasons[season].line).replaceAll("{{SEASON_LABEL}}", seasons[season].label);
      const extra = { "Content-Type": "text/html; charset=utf-8" };
      if (request.method === "GET" && eligible(request) && env.DB && env.COOKIE_SECRET?.length >= 32) {
        try {
          const journey = await ensureJourney(request, env);
          if (journey.setCookie) extra["Set-Cookie"] = journey.setCookie;
          background(ctx, event(env, journey.id, "landing_view"));
        } catch {
          console.warn("Campaign measurement unavailable; page served normally");
        }
      } else if (request.headers.get("DNT") === "1" || request.headers.get("Sec-GPC") === "1") {
        extra["Set-Cookie"] = cookie("", url.hostname, true);
      }
      const page = response(request.method === "HEAD" ? null : html, 200, extra);
      if (url.hostname === "go.texdds.com" && /(?:^|;\s*)__Secure-texdds_ppc=/.test(request.headers.get("Cookie") || "")) {
        page.headers.append("Set-Cookie", "__Secure-texdds_ppc=; Path=/; Domain=texdds.com; Max-Age=0; HttpOnly; Secure; SameSite=Lax");
      }
      return page;
    }
    const asset = await env.ASSETS.fetch(request);
    const result = new Response(asset.body, asset);
    for (const [name, value] of Object.entries(headers)) result.headers.set(name, value);
    return result;
  },
  async scheduled(_event, env) {
    await scheduledReport(env);
    if (env.DB) await env.DB.prepare("DELETE FROM journeys WHERE created_at < ?").bind(Date.now() - 30 * 864e5).run();
  }
};
export {
  worker_default as default,
  readJourney,
  signJourney,
  summarizePaymentTraffic, collectPaymentEstimate, dayWindow, buildReport, reportText, sendReport
};

