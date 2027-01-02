/* Jarlight money (v0.6.0): real payments, rewarded ads and the CrazyGames portal hooks, all behind switches
   that are OFF in this build. With them off the game behaves exactly as before: the Shop shows its packs as a
   preview and no ad is ever offered. Nothing here has run against a real store or ad network yet.

   JL.pay   Google Play Billing from the installed Android app (a Trusted Web Activity), through the Digital Goods
            API and Payment Request. Every purchase is checked by a small server (server/purchase-worker.js, a
            Cloudflare Worker) before Glimmers are added, then consumed so the pack can be bought again.
            The App Store build will plug in here too once its project exists.
   JL.ads   Optional rewarded ads: "watch an ad for +5 moves" in the out-of-moves dialog, at most 5 a day, never
            on a hard or tricky level (the design plan's rule), never for players who bought something in the
            last 30 days. Providers: the CrazyGames SDK on CrazyGames, AdMob in the store apps (Capacitor plugin).
   JL.portal CrazyGames SDK calls (init, loading and gameplay start/stop) when the game runs on CrazyGames. */
(function (JL) {
  'use strict';
  const CONFIG = {
    pay: { enabled: false, verifyUrl: '' },           // verifyUrl: the Cloudflare Worker's address
    ads: { enabled: false, dailyCap: 5, admobRewardedId: '' }
  };
  const PLAY = 'https://play.google.com/billing';
  const SKUS = { 'Pocketful': 'glimmers_50', 'Jarful': 'glimmers_138', 'Basket': 'glimmers_300', 'Lantern box': 'glimmers_650', 'Night sky': 'glimmers_1750', 'Milky Way': 'glimmers_3750' };
  const CREDITED = 'jarlight.pay.credited.v1', LASTBUY = 'jarlight.pay.last.v1', ADS = 'jarlight.ads.day.v1';
  function ls(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } }
  function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* ignore */ } }
  function packOf(sku) { const P = (JL.meta && JL.meta.PACKS) || []; return P.find(p => SKUS[p.name] === sku) || null; }

  // ---------------------------------------------------------------- payments
  let service = null, details = {};
  const pay = {
    CONFIG: CONFIG.pay, SKUS,
    get provider() { return service ? 'play' : 'none'; },
    available() { return !!(CONFIG.pay.enabled && service); },
    async init() {
      if (!CONFIG.pay.enabled || !CONFIG.pay.verifyUrl || typeof window === 'undefined' || !('getDigitalGoodsService' in window)) return;
      try {
        service = await window.getDigitalGoodsService(PLAY);
        const list = await service.getDetails(Object.values(SKUS));
        for (const d of list || []) details[d.itemId] = d;
        await pay.restore();
      } catch (e) { service = null; console.error('[pay] not available', e); }
    },
    // The store's own price in the player's currency, or the preview price.
    price(pack) {
      const d = details[SKUS[pack.name]];
      if (d && d.price) { try { return new Intl.NumberFormat(undefined, { style: 'currency', currency: d.price.currency }).format(+d.price.value); } catch (e) { /* fall back */ } }
      return pack.price;
    },
    async buy(pack) {
      if (!pay.available()) return { ok: false, why: 'unavailable' };
      const sku = SKUS[pack.name]; if (!sku) return { ok: false, why: 'unknown pack' };
      let resp;
      try {
        const req = new PaymentRequest([{ supportedMethods: PLAY, data: { sku } }], { total: { label: 'Total', amount: { currency: 'USD', value: '0' } } });
        resp = await req.show();
      } catch (e) { return { ok: false, why: e && e.name === 'AbortError' ? 'cancelled' : 'failed' }; }
      const token = resp.details && resp.details.purchaseToken;
      const r = await credit(sku, token);
      try { await resp.complete(r.ok ? 'success' : 'fail'); } catch (e) { /* ignore */ }
      return r;
    },
    // Purchases that were paid but not yet credited (the app closed mid-purchase) are credited on the next start.
    async restore() {
      if (!service || !service.listPurchases) return 0;
      let n = 0;
      for (const p of (await service.listPurchases()) || []) { const r = await credit(p.itemId, p.purchaseToken); if (r.ok) n++; }
      return n;
    },
    lastPurchaseAt() { return ls(LASTBUY, 0); }
  };
  async function credit(sku, token) {
    if (!token) return { ok: false, why: 'no token' };
    const done = ls(CREDITED, []);
    if (done.indexOf(token) >= 0) { try { await service.consume(token); } catch (e) { /* ignore */ } return { ok: true, already: true }; }
    let v = null;
    try {
      const res = await fetch(CONFIG.pay.verifyUrl, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sku, token }) });
      v = await res.json();
    } catch (e) { return { ok: false, why: 'could not check the purchase' }; }
    if (!v || !v.ok) return { ok: false, why: 'purchase not confirmed' };
    const pack = packOf(sku);
    if (!pack) return { ok: false, why: 'unknown pack' };
    if (JL.meta) JL.meta.addGlimmers(pack.glimmers);
    done.push(token); lsSet(CREDITED, done.slice(-200)); lsSet(LASTBUY, Date.now());
    try { await service.consume(token); } catch (e) { /* the worker's record stops a second credit */ }
    if (JL.bus) JL.bus.emit('purchase', { sku, glimmers: pack.glimmers });
    return { ok: true, glimmers: pack.glimmers };
  }

  // ---------------------------------------------------------------- rewarded ads
  function today() { return JL.util && JL.util.dateKey ? JL.util.dateKey(new Date()) : new Date().toISOString().slice(0, 10); }
  function adsToday() { const d = ls(ADS, null); return d && d.day === today() ? d.n : 0; }
  function adProvider() {
    if (!CONFIG.ads.enabled) return null;
    const cg = typeof window !== 'undefined' && window.CrazyGames && window.CrazyGames.SDK;
    if (cg && cg.environment === 'crazygames') return 'crazygames';
    const cap = typeof window !== 'undefined' && window.Capacitor;
    if (cap && cap.Plugins && cap.Plugins.AdMob && CONFIG.ads.admobRewardedId) return 'admob';
    return null;
  }
  const ads = {
    CONFIG: CONFIG.ads,
    // def: the level; true when a rewarded ad may be offered for it now
    available(def) {
      if (!adProvider()) return false;
      if (def && (def.band === 'hard' || def.band === 'tricky' || def.band === 'daily')) return false;
      if (adsToday() >= CONFIG.ads.dailyCap) return false;
      if (Date.now() - pay.lastPurchaseAt() < 30 * 864e5) return false;
      return true;
    },
    // Resolves true only when the player watched the whole ad.
    rewarded() {
      const p = adProvider(); if (!p) return Promise.resolve(false);
      const mute = on => { try { if (JL.audio && JL.audio.mute) JL.audio.mute(on); } catch (e) { /* ignore */ } };
      const done = ok => { mute(false); if (ok) lsSet(ADS, { day: today(), n: adsToday() + 1 }); return ok; };
      if (p === 'crazygames') {
        return new Promise(res => {
          window.CrazyGames.SDK.ad.requestAd('rewarded', {
            adStarted: () => mute(true),
            adFinished: () => res(done(true)),
            adError: () => res(done(false))
          });
        });
      }
      const AdMob = window.Capacitor.Plugins.AdMob;
      mute(true);
      return Promise.resolve(AdMob.prepareRewardVideoAd({ adId: CONFIG.ads.admobRewardedId }))
        .then(() => AdMob.showRewardVideoAd()).then(r => done(!!r)).catch(() => done(false));
    }
  };

  // ---------------------------------------------------------------- CrazyGames portal
  const portal = {
    on: false,
    async init() {
      const cg = typeof window !== 'undefined' && window.CrazyGames && window.CrazyGames.SDK;
      if (!cg) return;
      try { await cg.init(); } catch (e) { return; }
      if (cg.environment === 'disabled') return;
      portal.on = true;
      try { cg.game.loadingStop(); } catch (e) { /* ignore */ }
      const bus = JL.bus; if (!bus) return;
      let playing = false;
      const start = () => { if (!playing) { playing = true; try { cg.game.gameplayStart(); } catch (e) { /* ignore */ } } };
      const stop = () => { if (playing) { playing = false; try { cg.game.gameplayStop(); } catch (e) { /* ignore */ } } };
      bus.on('scene', d => { if (d && (d.name === 'level' || d.name === 'daily')) start(); else stop(); });
      bus.on('pour', start); // also covers the next level and a continue, which don't change the scene
      bus.on('win', stop); bus.on('fail', stop); bus.on('dawn', stop);
    }
  };

  JL.pay = pay; JL.ads = ads; JL.portal = portal;
})(globalThis.JL = globalThis.JL || {});
