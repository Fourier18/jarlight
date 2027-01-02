/* Jarlight boot. Written by the overseer. */
(function (JL) {
  'use strict';
  JL.main = function () {
    try { JL.settings.load(); } catch (e) { console.error(e); }
    try { JL.meta.load(); } catch (e) { console.error(e); }
    const canvas = document.getElementById('scene');
    JL.render.init(canvas);
    try { JL.audio.init(); } catch (e) { console.error(e); }
    JL.ui.init();
    try { if (JL.playlog) JL.playlog.init(); } catch (e) { console.error(e); }
    // v0.6.0: payments, ads and the CrazyGames hooks (all switched off in this build)
    try { if (JL.pay) JL.pay.init(); if (JL.portal) JL.portal.init(); } catch (e) { console.error(e); }
  };
  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', JL.main);
    else JL.main();
  }
})(globalThis.JL = globalThis.JL || {});
