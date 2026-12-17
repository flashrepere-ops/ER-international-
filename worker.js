// ER-international — serveur de paiement Premium (Cloudflare Worker, plan gratuit)
// Rôle : créer le paiement FedaPay, vérifier qu'il est vraiment payé, activer le Premium dans Firestore.
// Les clés secrètes ne sont JAMAIS dans ce fichier : elles se règlent dans Cloudflare (voir GUIDE).

const enc = new TextEncoder();
const JWK_URL = "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";

const b64u = (buf) => {
  const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = "";
  for (const x of b) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
const b64uBytes = (s) => {
  s = s.replace(/-/g, "+").replace(/_/g, "/");
  while (s.length % 4) s += "=";
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
};
const pemToDer = (pem) => {
  const body = pem.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  return Uint8Array.from(atob(body), (c) => c.charCodeAt(0));
};

const conf = (env) => ({
  pid: env.FIREBASE_PROJECT_ID || "link-messenger-952eb",
  price: Number(env.PRICE_XOF || 595),
  days: Number(env.PREMIUM_DAYS || 30),
  fed: (env.FEDAPAY_ENV || "sandbox") === "live" ? "https://api.fedapay.com/v1" : "https://sandbox-api.fedapay.com/v1",
  appUrl: env.APP_URL || "https://flashrepere-ops.github.io/ER-international-/",
  origin: env.ALLOWED_ORIGIN || "https://flashrepere-ops.github.io",
});

const corsHeaders = (env, req) => {
  const c = conf(env);
  const o = req.headers.get("Origin") || "";
  const ok = o === c.origin || /^http:\/\/localhost(:\d+)?$/.test(o);
  return {
    "Access-Control-Allow-Origin": ok ? o : c.origin,
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
    "Vary": "Origin",
  };
};
const reply = (env, req, status, obj) =>
  new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json", ...corsHeaders(env, req) } });

/* ---------- Connexion de l'élève : vérification du jeton Firebase ---------- */
let JWKS = null;
async function verifyIdToken(token, env) {
  const c = conf(env);
  const parts = String(token || "").split(".");
  if (parts.length !== 3) throw new Error("jeton invalide");
  const header = JSON.parse(new TextDecoder().decode(b64uBytes(parts[0])));
  const payload = JSON.parse(new TextDecoder().decode(b64uBytes(parts[1])));
  if (header.alg !== "RS256" || !header.kid) throw new Error("jeton invalide");
  if (!JWKS || JWKS.exp < Date.now() || !JWKS.keys.find((k) => k.kid === header.kid)) {
    const r = await fetch(JWK_URL);
    if (!r.ok) throw new Error("clés Google indisponibles");
    JWKS = { keys: (await r.json()).keys || [], exp: Date.now() + 3600e3 };
  }
  const jwk = JWKS.keys.find((k) => k.kid === header.kid);
  if (!jwk) throw new Error("jeton invalide");
  const key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  const okSig = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64uBytes(parts[2]), enc.encode(parts[0] + "." + parts[1]));
  const now = Math.floor(Date.now() / 1000);
  if (!okSig || payload.aud !== c.pid || payload.iss !== "https://securetoken.google.com/" + c.pid || !payload.sub || payload.exp < now || payload.iat > now + 300)
    throw new Error("jeton refusé");
  return { uid: payload.sub, email: payload.email || "", name: payload.name || "" };
}

/* ---------- Firestore (accès administrateur du serveur) ---------- */
let SA = null;
async function saToken(env) {
  if (SA && SA.exp > Date.now() + 60e3) return SA.tok;
  const sa = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT);
  const now = Math.floor(Date.now() / 1000);
  const hdr = b64u(enc.encode(JSON.stringify({ alg: "RS256", typ: "JWT" })));
  const pl = b64u(enc.encode(JSON.stringify({ iss: sa.client_email, scope: "https://www.googleapis.com/auth/datastore", aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 })));
  const key = await crypto.subtle.importKey("pkcs8", pemToDer(sa.private_key), { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, enc.encode(hdr + "." + pl));
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: "grant_type=" + encodeURIComponent("urn:ietf:params:oauth:grant-type:jwt-bearer") + "&assertion=" + hdr + "." + pl + "." + b64u(sig),
  });
  const j = await r.json();
  if (!r.ok || !j.access_token) throw new Error("accès Firebase refusé");
  SA = { tok: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 };
  return SA.tok;
}
const fsBase = (env) => `https://firestore.googleapis.com/v1/projects/${conf(env).pid}/databases/(default)/documents`;
async function fs(env, method, path, body) {
  const r = await fetch(fsBase(env) + path, {
    method,
    headers: { Authorization: "Bearer " + (await saToken(env)), "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const t = await r.text();
  let j = {};
  try { j = JSON.parse(t); } catch (e) { j = { raw: t }; }
  return { status: r.status, ok: r.ok, j };
}
const V = {
  s: (x) => ({ stringValue: String(x) }),
  i: (x) => ({ integerValue: String(Math.round(x)) }),
  b: (x) => ({ booleanValue: !!x }),
  t: (ms) => ({ timestampValue: new Date(ms).toISOString() }),
};
const tsOf = (f) => (f && f.timestampValue ? Date.parse(f.timestampValue) : 0);

/* ---------- FedaPay ---------- */
async function fed(env, method, path, body) {
  const r = await fetch(conf(env).fed + path, {
    method,
    headers: { Authorization: "Bearer " + env.FEDAPAY_SECRET_KEY, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  return { ok: r.ok, status: r.status, j };
}
const unwrapTx = (j) => j["v1/transaction"] || j.transaction || (j["v1/transactions"] && j["v1/transactions"][0]) || j;

// Vérifie auprès de FedaPay (jamais sur la foi d'une adresse ou d'un message reçu)
async function checkTx(env, txId) {
  const r = await fed(env, "GET", "/transactions/" + encodeURIComponent(txId));
  if (!r.ok) return { state: "unknown" };
  const tx = unwrapTx(r.j);
  const meta = tx.custom_metadata || {};
  const cur = tx.currency && (tx.currency.iso || tx.currency.code) ? tx.currency.iso || tx.currency.code : tx.currency;
  const out = { state: String(tx.status || "unknown"), uid: meta.uid || "", app: meta.app || "", amount: Number(tx.amount), currency: cur, mode: tx.mode || "FedaPay" };
  if (out.state === "approved" && (out.app !== "er" || !out.uid || out.amount !== conf(env).price || out.currency !== "XOF")) out.state = "invalid";
  return out;
}

/* ---------- Activation du Premium (sans doublon, reprise possible) ---------- */
async function activate(env, uid, txId, info) {
  const c = conf(env);
  const now = Date.now();
  const u = await fs(env, "GET", "/er_users/" + encodeURIComponent(uid));
  const cur = u.ok ? tsOf(u.j.fields && u.j.fields.premiumUntil) : 0;
  let until = Math.max(now, cur) + c.days * 86400e3;

  const made = await fs(env, "POST", "/er_payments?documentId=" + encodeURIComponent(txId), {
    fields: { uid: V.s(uid), amount: V.i(info.amount), until: V.t(until), status: V.s("processing"), at: V.t(now) },
  });
  if (made.status === 409) {
    const ex = await fs(env, "GET", "/er_payments/" + encodeURIComponent(txId));
    const f = (ex.j && ex.j.fields) || {};
    if (f.status && f.status.stringValue === "activated") return { until: tsOf(f.until), already: true };
    until = tsOf(f.until) || until; // reprise : on garde la date déjà calculée
  } else if (!made.ok) throw new Error("enregistrement impossible");

  const up = await fs(env, "PATCH", "/er_users/" + encodeURIComponent(uid) + "?updateMask.fieldPaths=premium&updateMask.fieldPaths=premiumUntil", {
    fields: { premium: V.b(true), premiumUntil: V.t(until) },
  });
  if (!up.ok) throw new Error("activation impossible");
  await fs(env, "PATCH", "/er_payments/" + encodeURIComponent(txId) + "?updateMask.fieldPaths=status", { fields: { status: V.s("activated") } });
  await fs(env, "POST", "/transactions?documentId=er_" + encodeURIComponent(txId), {
    fields: { app: V.s("er"), uid: V.s(uid), amount: V.i(info.amount), currency: V.s("XOF"), methode: V.s(info.mode || "FedaPay"), txId: V.s(txId), status: V.s("approved"), at: V.t(now) },
  });
  await fs(env, "PATCH", "/er_pending/" + encodeURIComponent(txId) + "?updateMask.fieldPaths=status", { fields: { status: V.s("done") } });
  return { until, already: false };
}

async function verifyAndActivate(env, txId, onlyUid) {
  const t = await checkTx(env, txId);
  if (t.state === "approved") {
    if (onlyUid && t.uid !== onlyUid) return { code: 403, body: { error: "paiement d'un autre compte" } };
    const a = await activate(env, t.uid, String(txId), t);
    return { code: 200, body: { premium: true, premiumUntil: new Date(a.until).toISOString(), already: a.already } };
  }
  if (["declined", "canceled", "refunded", "invalid"].includes(t.state)) {
    await fs(env, "PATCH", "/er_pending/" + encodeURIComponent(txId) + "?updateMask.fieldPaths=status", { fields: { status: V.s("failed") } });
    return { code: 200, body: { premium: false, state: t.state } };
  }
  return { code: 200, body: { premium: false, state: t.state } };
}

/* ---------- Vérification régulière (toutes les 15 minutes) ---------- */
async function sweep(env) {
  const q = await fs(env, "POST", ":runQuery", {
    structuredQuery: {
      from: [{ collectionId: "er_pending" }],
      where: { fieldFilter: { field: { fieldPath: "status" }, op: "EQUAL", value: { stringValue: "pending" } } },
      limit: 50,
    },
  });
  if (!q.ok || !Array.isArray(q.j)) return;
  for (const row of q.j) {
    if (!row.document) continue;
    const txId = row.document.name.split("/").pop();
    const created = tsOf(row.document.fields && row.document.fields.createdAt);
    try {
      if (created && Date.now() - created > 3 * 86400e3) {
        await fs(env, "PATCH", "/er_pending/" + txId + "?updateMask.fieldPaths=status", { fields: { status: V.s("expired") } });
        continue;
      }
      await verifyAndActivate(env, txId);
    } catch (e) { /* on réessaiera au prochain passage */ }
  }
}

/* ---------- Routes ---------- */
async function handlePay(env, req) {
  const c = conf(env);
  const user = await verifyIdToken((req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, ""), env);
  const ref = "er_" + user.uid.slice(0, 10) + "_" + Date.now();
  const made = await fed(env, "POST", "/transactions", {
    description: "Pass Premium ER-international — " + c.days + " jours",
    amount: c.price,
    currency: { iso: "XOF" },
    callback_url: c.appUrl,
    merchant_reference: ref,
    custom_metadata: { uid: user.uid, app: "er" },
  });
  const tx = unwrapTx(made.j);
  if (!made.ok || !tx || !tx.id) return { code: 502, body: { error: "paiement indisponible" } };
  const tk = await fed(env, "POST", "/transactions/" + tx.id + "/token");
  if (!tk.ok || !tk.j.url) return { code: 502, body: { error: "lien de paiement indisponible" } };
  await fs(env, "POST", "/er_pending?documentId=" + encodeURIComponent(String(tx.id)), {
    fields: { uid: V.s(user.uid), status: V.s("pending"), createdAt: V.t(Date.now()) },
  });
  return { code: 200, body: { url: tk.j.url, id: tx.id } };
}

async function handleVerify(env, req) {
  const user = await verifyIdToken((req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, ""), env);
  const body = await req.json().catch(() => ({}));
  const id = String(body.id || "").replace(/[^0-9]/g, "");
  if (!id) return { code: 400, body: { error: "paiement inconnu" } };
  return verifyAndActivate(env, id, user.uid);
}

async function handleWebhook(env, req) {
  // Le message reçu ne sert qu'à connaître le numéro du paiement.
  // Ensuite on interroge FedaPay nous-mêmes : un faux message ne peut rien activer.
  const raw = await req.text();
  let id = "";
  try {
    const e = JSON.parse(raw);
    const ent = e.entity || e.object || e.data || {};
    id = String(ent.id || (ent["v1/transaction"] && ent["v1/transaction"].id) || e.id || "").replace(/[^0-9]/g, "");
  } catch (e) { /* ignoré */ }
  if (id) { try { await verifyAndActivate(env, id); } catch (e) { return { code: 500, body: { error: "à réessayer" } }; } }
  return { code: 200, body: { ok: true } };
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(env, req) });
    try {
      if (url.pathname === "/health") return reply(env, req, 200, { ok: true, mode: conf(env).fed.includes("sandbox") ? "test" : "reel" });
      let r;
      if (url.pathname === "/pay" && req.method === "POST") r = await handlePay(env, req);
      else if (url.pathname === "/verify" && req.method === "POST") r = await handleVerify(env, req);
      else if (url.pathname === "/webhook" && req.method === "POST") r = await handleWebhook(env, req);
      else r = { code: 404, body: { error: "introuvable" } };
      return reply(env, req, r.code, r.body);
    } catch (e) {
      const m = String(e && e.message || e);
      return reply(env, req, /jeton/.test(m) ? 401 : 500, { error: /jeton/.test(m) ? "connexion requise" : "erreur du serveur" });
    }
  },
  async scheduled(event, env, ctx) {
    ctx.waitUntil(sweep(env));
  },
};
