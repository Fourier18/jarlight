/* Jarlight purchase check: a Cloudflare Worker (free plan) that the game asks before it adds Glimmers.
   Not deployed yet, and not run against Google yet: it needs a Google Play developer account first.

   POST { sku, token }  ->  { ok: true, sku }  when Google Play says the purchase is paid and this token
   hasn't been consumed yet; { ok: false, why } otherwise. The game consumes it right after adding the Glimmers.

   Setup (when the Play account exists):
   1. In Google Cloud, a service account with access to the Play Console app (Play Console > Users and permissions,
      "View financial data" and "Manage orders"). Download its JSON key.
   2. wrangler secret put GOOGLE_SA_JSON   (paste the JSON key)
   3. Optional: a KV namespace bound as TOKENS keeps a record of each checked purchase.
   4. PACKAGE_NAME as a plain variable: io.github.fourier18.jarlight
   5. Put the Worker's address in money.js CONFIG.pay.verifyUrl and switch CONFIG.pay.enabled on. */
const SKUS = ['glimmers_50', 'glimmers_138', 'glimmers_300', 'glimmers_650', 'glimmers_1750', 'glimmers_3750'];
const CORS = { 'access-control-allow-origin': 'https://fourier18.github.io', 'access-control-allow-methods': 'POST', 'access-control-allow-headers': 'content-type' };
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: Object.assign({ 'content-type': 'application/json' }, CORS) });

function b64url(buf) { return btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
function b64urlText(t) { return b64url(new TextEncoder().encode(t)); }
async function accessToken(sa) {
  const now = Math.floor(Date.now() / 1000);
  const head = b64urlText(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = b64urlText(JSON.stringify({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/androidpublisher', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 }));
  const pem = sa.private_key.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  const der = Uint8Array.from(atob(pem), c => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(head + '.' + claim));
  const res = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=' + head + '.' + claim + '.' + b64url(sig) });
  const j = await res.json();
  if (!j.access_token) throw new Error('no access token');
  return j.access_token;
}

export default {
  async fetch(req, env) {
    if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
    if (req.method !== 'POST') return json({ ok: false, why: 'POST only' }, 405);
    let body; try { body = await req.json(); } catch (e) { return json({ ok: false, why: 'bad request' }, 400); }
    const { sku, token } = body || {};
    if (!SKUS.includes(sku) || typeof token !== 'string' || token.length > 4096) return json({ ok: false, why: 'bad request' }, 400);
    const at = await accessToken(JSON.parse(env.GOOGLE_SA_JSON));
    const url = 'https://androidpublisher.googleapis.com/androidpublisher/v3/applications/' + encodeURIComponent(env.PACKAGE_NAME) +
      '/purchases/products/' + encodeURIComponent(sku) + '/tokens/' + encodeURIComponent(token);
    const res = await fetch(url, { headers: { authorization: 'Bearer ' + at } });
    if (!res.ok) return json({ ok: false, why: 'not found' });
    const p = await res.json();
    // purchaseState 0 = purchased; consumptionState 0 = not consumed yet
    if (p.purchaseState !== 0 || p.consumptionState !== 0) return json({ ok: false, why: 'not a paid, unused purchase' });
    // A record of each checked purchase (the game consumes it right after crediting, which is what stops a second credit).
    if (env.TOKENS) await env.TOKENS.put(token, JSON.stringify({ sku, at: Date.now(), order: p.orderId || null }));
    return json({ ok: true, sku });
  }
};
