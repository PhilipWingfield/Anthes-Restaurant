/*
 * Google Ads on anthesrestaurant.com, with Consent Mode v2.
 *
 * Bookings happen on anthes.e-maitr.com, which reports each one to Google
 * Ads itself. This file does three things on the website:
 *
 *  1. Carries the ad that brought the guest (utm_* and Google's click ID) on
 *     to the booking page through the Reserve links, so the booking is
 *     credited to that ad. This needs no cookie and works even with no ID.
 *  2. When ADS_ID is set: loads Google's tag with every consent signal
 *     denied, and asks once with a banner. Only Accept grants them.
 *  3. Reports nothing itself. The booking is the conversion, and it is
 *     counted once, on the booking page. A Reserve click is not a booking.
 *
 * To switch Google Ads on, put the account's conversion ID below
 * (Google Ads → Goals → Conversions → the booking action → Tag setup).
 * It is the same AW- ID entered in Maîtr's Settings → Google Ads.
 */
(function () {
  'use strict';

  var ADS_ID = ''; // e.g. 'AW-123456789'

  var BOOKING_HOST = 'anthes.e-maitr.com';
  var CONSENT_KEY = 'anthes_ads_consent';
  var CONSENT_DAYS = 180;
  var UTM_KEY = 'anthes_ads_utm';
  var CLICK_KEY = 'anthes_ads_click';
  var UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'];
  var CLICK_KEYS = ['gclid', 'gbraid', 'wbraid'];

  var adsOn = /^AW-\d{6,14}$/.test(ADS_ID);
  var greek = (document.documentElement.lang || '').toLowerCase().indexOf('el') === 0;

  function read(store, key) {
    try { var raw = window[store].getItem(key); return raw ? JSON.parse(raw) : null; } catch (e) { return null; }
  }
  function write(store, key, value) {
    try {
      if (value == null) window[store].removeItem(key);
      else window[store].setItem(key, JSON.stringify(value));
    } catch (e) { /* private mode: the links still carry this page's own parameters */ }
  }

  function storedConsent() {
    var saved = read('localStorage', CONSENT_KEY);
    if (!saved || (saved.v !== 'granted' && saved.v !== 'denied') || !saved.at) return 'unanswered';
    var age = Date.now() - Date.parse(saved.at);
    return isFinite(age) && age < CONSENT_DAYS * 86400000 ? saved.v : 'unanswered';
  }

  var consent = adsOn ? storedConsent() : 'unanswered';

  // ── 1. Where the guest came from ────────────────────────────────────────
  var params = new URLSearchParams(window.location.search);
  var utm = {};
  var click = {};
  UTM_KEYS.forEach(function (k) { var v = params.get(k); if (v) utm[k] = v.slice(0, 200); });
  CLICK_KEYS.forEach(function (k) { var v = params.get(k); if (v) click[k] = v.slice(0, 256); });

  // The campaign is kept for this visit, so a guest who reads the menu first
  // still books under it; the latest ad wins.
  if (Object.keys(utm).length) write('sessionStorage', UTM_KEY, utm);
  else utm = read('sessionStorage', UTM_KEY) || {};
  // Google's click ID is kept beyond this page only after Accept. Before
  // that it stays in memory and in the links on this page.
  if (Object.keys(click).length) {
    if (consent === 'granted') write('sessionStorage', CLICK_KEY, click);
  } else if (consent === 'granted') {
    click = read('sessionStorage', CLICK_KEY) || {};
  }

  function bookingUrl(href) {
    var url;
    try { url = new URL(href, window.location.href); } catch (e) { return href; }
    if (url.hostname !== BOOKING_HOST) return href;
    var pass = {};
    Object.keys(utm).forEach(function (k) { pass[k] = utm[k]; });
    Object.keys(click).forEach(function (k) { pass[k] = click[k]; });
    Object.keys(pass).forEach(function (k) { if (!url.searchParams.has(k)) url.searchParams.set(k, pass[k]); });
    return url.toString();
  }

  function decorateLinks() {
    var links = document.querySelectorAll('a[href*="' + BOOKING_HOST + '"]');
    for (var i = 0; i < links.length; i++) links[i].href = bookingUrl(links[i].href);
  }

  // ── 2. Google's tag, denied until Accept ─────────────────────────────────
  window.dataLayer = window.dataLayer || [];
  function gtag() { window.dataLayer.push(arguments); }

  var ALL = function (v) {
    return { ad_storage: v, ad_user_data: v, ad_personalization: v, analytics_storage: v };
  };

  function startTag() {
    window.gtag = gtag;
    gtag('consent', 'default', Object.assign(ALL('denied'), { wait_for_update: 500 }));
    gtag('set', 'ads_data_redaction', true);
    gtag('set', 'url_passthrough', true);
    if (consent === 'granted') gtag('consent', 'update', ALL('granted'));
    gtag('js', new Date());
    gtag('config', ADS_ID, { linker: { domains: [BOOKING_HOST], decorate_forms: false } });
    var s = document.createElement('script');
    s.async = true;
    s.src = 'https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(ADS_ID);
    document.head.appendChild(s);
  }

  /** Withdrawing consent takes back what Accept let Google write. */
  function clearGoogleCookies() {
    var host = window.location.hostname;
    var domains = ['', '; domain=' + host, '; domain=' + host.replace(/^www\./, ''), '; domain=.' + host.replace(/^www\./, '')];
    document.cookie.split(';').forEach(function (c) {
      var name = c.split('=')[0].trim();
      if (!/^_gcl_|^_gac_|^_ga($|_)/.test(name)) return;
      domains.forEach(function (d) { document.cookie = name + '=; Max-Age=0; path=/' + d; });
    });
  }

  function setConsent(granted) {
    consent = granted ? 'granted' : 'denied';
    write('localStorage', CONSENT_KEY, { v: consent, at: new Date().toISOString() });
    gtag('consent', 'update', ALL(consent));
    if (granted) {
      if (Object.keys(click).length) write('sessionStorage', CLICK_KEY, click);
    } else {
      write('sessionStorage', CLICK_KEY, null);
      clearGoogleCookies();
    }
    hideBanner();
  }

  // ── The banner ──────────────────────────────────────────────────────────
  var TEXT = greek
    ? {
        body: 'Το Anthes χρησιμοποιεί cookies της Google για να ξέρει ποιες διαφημίσεις του φέρνουν κρατήσεις. Κανένα cookie της Google δεν μπαίνει αν δεν το αποδεχτείτε.',
        more: 'Περισσότερα',
        moreHref: '/el/cookies/',
        reject: 'Απόρριψη',
        accept: 'Αποδοχή',
        label: 'Cookies'
      }
    : {
        body: 'Anthes uses Google cookies to learn which of its ads bring bookings. No Google cookie is set unless you accept.',
        more: 'More',
        moreHref: '/cookies/',
        reject: 'Reject',
        accept: 'Accept',
        label: 'Cookies'
      };

  var banner = null;

  function injectStyles() {
    if (document.getElementById('ads-consent-style')) return;
    var css =
      '.ads-consent{position:fixed;left:0;right:0;bottom:0;z-index:1500;padding:.75rem;' +
      'padding-bottom:max(.75rem,env(safe-area-inset-bottom));pointer-events:none}' +
      '.ads-consent__box{pointer-events:auto;max-width:560px;margin:0 auto;background:rgba(17,17,16,.97);' +
      'border:1px solid rgba(201,169,97,.35);border-radius:16px;padding:1rem 1.1rem;color:#f5f2ed;' +
      'box-shadow:0 12px 40px rgba(0,0,0,.45);font-family:Montserrat,Manrope,sans-serif;' +
      'font-size:.78rem;font-weight:300;line-height:1.6;letter-spacing:.02em}' +
      '.ads-consent__box p{margin:0}' +
      '.ads-consent__box a{color:#c9a961;text-decoration:underline;text-underline-offset:2px}' +
      '.ads-consent__actions{display:grid;grid-template-columns:1fr 1fr;gap:.5rem;margin-top:.8rem}' +
      /* Reject and Accept look the same: refusing is as easy as accepting. */
      '.ads-consent__actions button{font:inherit;font-weight:500;font-size:.68rem;letter-spacing:.16em;' +
      'text-transform:uppercase;padding:.7rem 1rem;border-radius:50px;cursor:pointer;background:transparent;' +
      'color:#c9a961;border:1px solid #c9a961;transition:background .3s,color .3s}' +
      '.ads-consent__actions button:hover,.ads-consent__actions button:focus-visible{background:#c9a961;color:#111110}' +
      '.ads-settings{background:none;border:0;padding:0;font:inherit;color:inherit;letter-spacing:inherit;' +
      'text-decoration:underline;text-underline-offset:2px;cursor:pointer}' +
      '.ads-settings:hover{color:#c9a961}';
    var style = document.createElement('style');
    style.id = 'ads-consent-style';
    style.textContent = css;
    document.head.appendChild(style);
  }

  function showBanner() {
    if (banner) return;
    injectStyles();
    banner = document.createElement('div');
    banner.className = 'ads-consent';
    banner.setAttribute('role', 'dialog');
    banner.setAttribute('aria-live', 'polite');
    banner.setAttribute('aria-label', TEXT.label);

    var box = document.createElement('div');
    box.className = 'ads-consent__box';
    var p = document.createElement('p');
    p.appendChild(document.createTextNode(TEXT.body + ' '));
    var a = document.createElement('a');
    a.href = TEXT.moreHref;
    a.textContent = TEXT.more;
    p.appendChild(a);
    box.appendChild(p);

    var actions = document.createElement('div');
    actions.className = 'ads-consent__actions';
    [[TEXT.reject, false], [TEXT.accept, true]].forEach(function (b) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = b[0];
      btn.addEventListener('click', function () { setConsent(b[1]); });
      actions.appendChild(btn);
    });
    box.appendChild(actions);
    banner.appendChild(box);
    document.body.appendChild(banner);
    placeBanner();
    window.addEventListener('resize', placeBanner);
  }

  /** On a phone, sit above the sticky Reserve bar rather than over it. */
  function placeBanner() {
    if (!banner) return;
    var bar = document.querySelector('.mobile-reserve');
    var h = bar && window.getComputedStyle(bar).display !== 'none' ? bar.getBoundingClientRect().height : 0;
    banner.style.bottom = h + 'px';
  }

  function hideBanner() {
    window.removeEventListener('resize', placeBanner);
    if (banner && banner.parentNode) banner.parentNode.removeChild(banner);
    banner = null;
  }

  /** "Cookie settings" in the footer: forget the answer and ask again. */
  function showSettingsLinks() {
    injectStyles();
    var spots = document.querySelectorAll('[data-ads-settings]');
    for (var i = 0; i < spots.length; i++) {
      var spot = spots[i];
      spot.hidden = false;
      var btn = spot.querySelector('button');
      if (btn) btn.addEventListener('click', function () {
        consent = 'unanswered';
        write('localStorage', CONSENT_KEY, null);
        showBanner();
      });
    }
  }

  function ready(fn) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fn);
    else fn();
  }

  if (adsOn) startTag();
  ready(function () {
    decorateLinks();
    if (!adsOn) return;
    showSettingsLinks();
    if (consent === 'unanswered') showBanner();
  });
})();
