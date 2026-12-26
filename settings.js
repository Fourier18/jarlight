/* Jarlight settings: sound/music/vibration/reduced-motion switches, kept in localStorage. Agent D.
   Build 3: there is no theme picker. 'theme' stays in the saved object for older saves and is always 'jarlight';
   an old saved value (forest, plum-midnight, ...) is read harmlessly and then ignored. */
(function (JL) {
  'use strict';

  const KEY = 'jarlight.settings.v1';
  const BOOL_KEYS = ['sound', 'music', 'vibration', 'reducedMotion'];

  function prefersReducedMotion() {
    try {
      return !!(typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);
    } catch (e) { return false; }
  }

  function defaults() {
    return { theme: 'jarlight', sound: true, music: true, vibration: true, reducedMotion: prefersReducedMotion() };
  }

  function storage() {
    try {
      const s = globalThis.localStorage;
      if (!s) return null;
      return s;
    } catch (e) { return null; } // access can throw (privacy mode, sandboxed iframe)
  }

  function validTheme(id) {
    if (typeof id !== 'string') return false;
    if (!JL.THEMES) return true;
    return JL.THEMES.some(t => t.id === id);
  }

  // Keep only known keys with the right types; anything else falls back to the default.
  function clean(raw) {
    const out = defaults();
    if (!raw || typeof raw !== 'object') return out;
    if (validTheme(raw.theme)) out.theme = raw.theme;
    for (const k of BOOL_KEYS) if (typeof raw[k] === 'boolean') out[k] = raw[k];
    return out;
  }

  let current = defaults();
  let loaded = false;

  function persist() {
    const s = storage();
    if (!s) return false;
    try { s.setItem(KEY, JSON.stringify(current)); return true; } catch (e) { return false; }
  }

  function emit() {
    if (JL.bus) JL.bus.emit('settings', Object.assign({}, current));
  }

  JL.settings = {
    KEY,
    defaults,

    // Read saved settings (tolerates missing, corrupt or unavailable storage). Returns a copy.
    load() {
      let raw = null;
      const s = storage();
      if (s) {
        try { const txt = s.getItem(KEY); if (txt) raw = JSON.parse(txt); } catch (e) { raw = null; }
      }
      current = clean(raw);
      loaded = true;
      return Object.assign({}, current);
    },

    get(key) {
      if (!loaded) this.load();
      return current[key];
    },

    // Set one value, save it and emit 'settings' with the full object (always, so listeners can resync).
    set(key, value) {
      if (!loaded) this.load();
      if (key === 'theme') {
        if (!validTheme(value)) return false;
        current.theme = value;
      } else if (BOOL_KEYS.indexOf(key) >= 0) {
        current[key] = !!value;
      } else {
        return false;
      }
      persist();
      emit();
      return true;
    },

    all() {
      if (!loaded) this.load();
      return Object.assign({}, current);
    },

    // Back to defaults (used by "Reset progress" if the UI wants it; does not touch the game save).
    reset() {
      current = defaults();
      loaded = true;
      const s = storage();
      if (s) { try { s.removeItem(KEY); } catch (e) { /* ignore */ } }
      emit();
      return Object.assign({}, current);
    }
  };
})(globalThis.JL = globalThis.JL || {});
