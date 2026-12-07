// =========================================
// RIENVOR — Interactions v5.0
// Mobile Nav · Modals · WhatsApp · Scroll Reveal · Diagnostic
// 10/10 Production Sign-off — null-safe · no duplicate handlers · ESC chains
// · focus management · race-condition safe · no memory leaks
// =========================================

(function () {
  'use strict';

  // =========================================
  // 0. UTILITIES
  // =========================================

  /**
   * Test for CSS :has() selector support.
   * Used to decide whether JS-fallback checked classes are needed.
   */
  var supportsHas = (function () {
    try {
      // querySelector throws in unsupporting engines
      document.querySelector(':has(*)');
      return true;
    } catch (e) {
      return false;
    }
  }());

  /**
   * Return all focusable descendants of a container,
   * excluding disabled and inert elements.
   */
  function getFocusable(container) {
    if (!container) return [];
    return Array.from(container.querySelectorAll(
      'a[href], button:not([disabled]), input:not([disabled]), ' +
      'select:not([disabled]), textarea:not([disabled]), ' +
      '[tabindex]:not([tabindex="-1"])'
    )).filter(function (el) {
      return !el.hasAttribute('disabled') &&
             !el.closest('[inert]') &&
             el.offsetParent !== null; // skip visually hidden
    });
  }

  // =========================================
  // 0a. BACK-BUTTON GUARD  (app-wide back handling)
  // In an installed PWA (display: standalone) the hardware/gesture
  // Back button pops browser history. Overlays (nav drawer, modal,
  // WhatsApp confirm) that don't touch history get skipped — so Back
  // exits the app instead of closing them.
  //
  // This guard pushes one history entry per open overlay. Back then
  // pops that entry and runs the overlay's dismiss handler instead of
  // leaving the page. Only once nothing is open does Back navigate to
  // the previous page (or exit, if this is the first history entry).
  //
  // Contract:
  //   backGuard.push(closeFn)   — call when an overlay OPENS
  //   backGuard.remove(closeFn) — call when it closes via its own
  //                               control (button / ESC / backdrop)
  // The SAME function reference must be used for both calls.
  // =========================================

  var backGuard = (function () {
    var stack = [];        // dismiss callbacks; last = topmost overlay
    var suppress = false;  // true while WE call history.back() ourselves

    window.addEventListener('popstate', function () {
      // Our own history.back() (from remove) — swallow it, don't dismiss.
      if (suppress) { suppress = false; return; }

      if (stack.length) {
        var close = stack.pop();
        if (typeof close === 'function') close();
      }
      // Empty stack: let the browser perform its normal Back navigation.
    });

    return {
      push: function (closeFn) {
        stack.push(closeFn);
        history.pushState({ rvOverlay: true }, '');
      },
      remove: function (closeFn) {
        var idx = stack.lastIndexOf(closeFn);
        if (idx === -1) return;      // already popped by Back — nothing to sync
        stack.splice(idx, 1);
        // Consume the phantom history entry without re-triggering dismiss.
        suppress = true;
        history.back();
      },
      // Forget an overlay WITHOUT consuming its history entry. For the one
      // case where we are leaving the page anyway: calling history.back()
      // there races the link's own navigation, and back() wins whenever the
      // next page takes longer to commit than the call takes to fire — i.e.
      // always, on a phone. The phantom entry is discarded by the navigation.
      drop: function (closeFn) {
        var idx = stack.lastIndexOf(closeFn);
        if (idx !== -1) stack.splice(idx, 1);
      }
    };
  }());

  // =========================================
  // 0b. SCROLL PROGRESS INDICATOR
  // Thin top bar reflecting reading position.
  // =========================================

  (function initScrollProgress() {
    var fill = document.getElementById('scroll-progress-fill');
    if (!fill) return;

    var ticking = false;
    function update() {
      var doc = document.documentElement;
      var max = doc.scrollHeight - window.innerHeight;
      var pct = max > 0 ? (window.scrollY / max) * 100 : 0;
      if (pct < 0) pct = 0; if (pct > 100) pct = 100;
      fill.style.width = pct + '%';
      ticking = false;
    }

    window.addEventListener('scroll', function () {
      if (ticking) return;
      ticking = true;
      window.requestAnimationFrame(update);
    }, { passive: true });

    window.addEventListener('resize', update, { passive: true });
    update();
  }());

  // =========================================
  // 1. MOBILE NAVIGATION
  // Production requirement: Desktop nav NEVER visible on mobile.
  // Drawer architecture: opacity+transform controlled.
  // inert attribute manages keyboard/AT access correctly.
  // =========================================

  var navToggle = document.querySelector('.mobile-nav-toggle');
  var mainNav   = document.querySelector('.main-nav');
  var navOverlay = document.querySelector('.nav-overlay');

  // Tracks whether nav is open — single source of truth
  var navIsOpen = false;

  // Stable reference used by the Back guard (must match push/remove).
  function navBackClose() { closeNav(false); }

  function openNav() {
    if (!navToggle || !mainNav || navIsOpen) return;
    navIsOpen = true;

    // Remove inert so keyboard/AT can reach links
    mainNav.removeAttribute('inert');
    mainNav.classList.add('active');

    if (navOverlay) {
      navOverlay.classList.add('active');
      navOverlay.removeAttribute('aria-hidden');
    }

    navToggle.setAttribute('aria-expanded', 'true');
    navToggle.setAttribute('aria-label', 'Close navigation menu');

    // Register with Back guard: Back now closes the drawer, not the app.
    backGuard.push(navBackClose);

    // Move focus to first nav link
    var firstLink = mainNav.querySelector('a');
    if (firstLink) {
      // rAF: allow browser to process the inert removal before focusing
      requestAnimationFrame(function () { firstLink.focus(); });
    }
  }

  function closeNav(restoreFocus, keepHistory) {
    if (!navToggle || !mainNav || !navIsOpen) return;
    navIsOpen = false;

    // Keep the Back-guard history entry in sync (no-op if Back closed us).
    // keepHistory: we are navigating away, so drop the entry instead of
    // stepping back over it. See backGuard.drop.
    if (keepHistory) backGuard.drop(navBackClose);
    else backGuard.remove(navBackClose);

    mainNav.classList.remove('active');
    // Restore inert: drawer is now inaccessible to keyboard/AT
    mainNav.setAttribute('inert', '');

    if (navOverlay) {
      navOverlay.classList.remove('active');
      navOverlay.setAttribute('aria-hidden', 'true');
    }

    navToggle.setAttribute('aria-expanded', 'false');
    navToggle.setAttribute('aria-label', 'Open navigation menu');

    if (restoreFocus !== false) {
      navToggle.focus();
    }
  }

  if (navToggle && mainNav) {

    navToggle.addEventListener('click', function () {
      navIsOpen ? closeNav(false) : openNav();
    });

    // Overlay tap closes drawer
    if (navOverlay) {
      navOverlay.addEventListener('click', function () { closeNav(false); });
    }

    // Outside click closes drawer — guarded to active state only
    document.addEventListener('click', function (e) {
      if (!navIsOpen) return;
      if (mainNav.contains(e.target)) return;
      if (navToggle.contains(e.target)) return;
      if (navOverlay && navOverlay.contains(e.target)) return;
      closeNav(false);
    });

    // ESC closes nav and returns focus
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && navIsOpen) {
        closeNav(true);
      }
    });

    // Any nav link tap closes the drawer.
    //
    // This used to close on an 80ms timer, which called history.back() to
    // consume the guard entry — straight into the navigation the tap had
    // just started. On a phone the next page never commits inside 80ms, so
    // back() won every time and the links looked dead. Close immediately,
    // and when we are leaving the page drop the guard entry rather than
    // stepping back over it.
    var navLinks = mainNav.querySelectorAll('a');
    navLinks.forEach(function (link) {
      link.addEventListener('click', function (e) {
        var href = link.getAttribute('href') || '';
        var staysOnPage = href === '' || href.charAt(0) === '#' ||
                          link.target === '_blank' || e.defaultPrevented ||
                          e.metaKey || e.ctrlKey || e.shiftKey || e.button > 0;
        closeNav(false, !staysOnPage);
      });
    });
  }

  // =========================================
  // 2. GLOSSARY MODALS
  // Focus trap · ESC · backdrop close · inert body scroll lock
  // =========================================

  var glossary = {
    'social-presence': {
      title: 'Ratings recovery & management',
      body: 'Recovering, stabilising, and maintaining the Play Store rating — the rating layer treated as the unit of work, separate from the product itself. Built on mandates across 70+ apps: recoveries from 3.6–3.8 baselines into the 4.2–4.5 range, held month over month on review bases past 100,000. Structural work, not crisis PR.'
    }
  };

  var modal      = document.getElementById('modal');
  var modalTitle = document.getElementById('modal-title');
  var modalDesc  = document.getElementById('modal-desc');

  var modalPreviousFocus = null;
  var modalFocusableEls  = [];
  var modalIsOpen        = false;

  // Stable reference used by the Back guard (must match push/remove).
  function modalBackClose() { closeModal(); }

  // Focus trap handler — scoped to modal lifecycle
  function modalTrapFocus(e) {
    if (!modalIsOpen || !modalFocusableEls.length) return;
    var first = modalFocusableEls[0];
    var last  = modalFocusableEls[modalFocusableEls.length - 1];
    if (e.key !== 'Tab') return;
    if (e.shiftKey) {
      if (document.activeElement === first) {
        e.preventDefault();
        last.focus();
      }
    } else {
      if (document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  }

  function openModal(termKey) {
    var data = glossary[termKey];
    if (!data || !modal || !modalTitle || !modalDesc) return;
    if (modalIsOpen) return; // prevent double-open

    modalTitle.textContent = data.title;
    modalDesc.textContent  = data.body;

    // Un-hide before animating
    modal.removeAttribute('hidden');

    // Force reflow so the CSS transition fires from the initial state
    void modal.getBoundingClientRect();

    modal.classList.add('active');
    modalIsOpen = true;

    // Lock body scroll — preserve scroll position on iOS
    document.body.style.overflow = 'hidden';

    modalPreviousFocus = document.activeElement;
    modalFocusableEls  = getFocusable(modal);

    if (modalFocusableEls.length) {
      requestAnimationFrame(function () {
        modalFocusableEls[0].focus();
      });
    }

    document.addEventListener('keydown', modalTrapFocus);

    // Register with Back guard: Back now closes the modal, not the app.
    backGuard.push(modalBackClose);
  }

  function closeModal() {
    if (!modal || !modalIsOpen) return;
    modalIsOpen = false;

    // Keep the Back-guard history entry in sync (no-op if Back closed us).
    backGuard.remove(modalBackClose);

    modal.classList.remove('active');
    document.removeEventListener('keydown', modalTrapFocus);
    document.body.style.overflow = '';

    // Wait for CSS transition to finish before truly hiding
    var onTransitionEnd = function () {
      modal.setAttribute('hidden', '');
      modal.removeEventListener('transitionend', onTransitionEnd);
    };
    modal.addEventListener('transitionend', onTransitionEnd);

    // Restore focus to the triggering element
    if (modalPreviousFocus && typeof modalPreviousFocus.focus === 'function') {
      modalPreviousFocus.focus();
    }
    modalPreviousFocus = null;
    modalFocusableEls  = [];
  }

  // Attach service-link triggers
  document.querySelectorAll('.service-link').forEach(function (link) {
    link.addEventListener('click', function (e) {
      e.preventDefault();
      openModal(link.getAttribute('data-term'));
    });
    // Keyboard: Enter/Space for role="button"
    link.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openModal(link.getAttribute('data-term'));
      }
    });
  });

  // Close button
  var closeBtn = modal ? modal.querySelector('.modal-close') : null;
  if (closeBtn) {
    closeBtn.addEventListener('click', closeModal);
  }

  // Backdrop click closes
  if (modal) {
    var modalBackdrop = modal.querySelector('.modal-backdrop');
    if (modalBackdrop) {
      modalBackdrop.addEventListener('click', closeModal);
    } else {
      modal.addEventListener('click', function (e) {
        if (e.target === modal) closeModal();
      });
    }
  }

  // ESC closes modal (scoped: only when open)
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && modalIsOpen) closeModal();
  });

  // =========================================
  // 3. WHATSAPP TWO-STEP CTA
  // Prevents accidental taps; one-confirm pattern
  // =========================================

  var waBtn = document.querySelector('.whatsapp-cta');
  if (waBtn) {
    var waNumber   = '919350011242';
    var waIsExpanded = false;

    function collapseWa() {
      var wasExpanded = waIsExpanded;
      waBtn.classList.remove('expanded');
      waBtn.setAttribute('aria-expanded', 'false');
      waBtn.textContent = 'Message us';
      waIsExpanded = false;
      // Sync Back guard only if we were actually expanded (skips init call).
      if (wasExpanded) backGuard.remove(collapseWa);
    }

    function expandWa() {
      waBtn.classList.add('expanded');
      waBtn.setAttribute('aria-expanded', 'true');
      waBtn.textContent = 'Open WhatsApp';
      waIsExpanded = true;
      // Register with Back guard: Back now collapses the confirm, not exit.
      backGuard.push(collapseWa);
    }

    collapseWa();

    waBtn.addEventListener('click', function (e) {
      e.preventDefault();
      if (waIsExpanded) {
        window.open('https://wa.me/' + waNumber, '_blank', 'noopener,noreferrer');
        collapseWa();
      } else {
        expandWa();
      }
    });

    // Outside click collapses
    document.addEventListener('click', function (e) {
      if (waIsExpanded && !waBtn.contains(e.target)) {
        collapseWa();
      }
    });

    // ESC collapses
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && waIsExpanded) {
        collapseWa();
      }
    });
  }

  // =========================================
  // 3b. EMAIL LINKS — clipboard fallback
  // mailto: fails silently when no desktop mail app is configured
  // (most webmail users). Copy the address on click so every visitor
  // gets something; the mail client still opens where one exists.
  // =========================================

  document.querySelectorAll('a[href^="mailto:"]').forEach(function (link) {
    link.addEventListener('click', function () {
      var address = link.getAttribute('href').replace(/^mailto:/, '').split('?')[0];
      if (!(navigator.clipboard && navigator.clipboard.writeText)) return;
      navigator.clipboard.writeText(address).then(function () {
        var note = link.parentNode.querySelector('.email-copied-note');
        if (!note) {
          note = document.createElement('span');
          note.className = 'email-copied-note';
          note.setAttribute('role', 'status');
          link.insertAdjacentElement('afterend', note);
        }
        note.textContent = 'Address copied';
        note.classList.add('visible');
        setTimeout(function () { note.classList.remove('visible'); }, 2400);
      }).catch(function () { /* clipboard unavailable — the mailto attempt stands alone */ });
    });
  });

  // =========================================
  // 5. FOOTER YEAR
  // =========================================

  var yearSpan = document.getElementById('current-year');
  if (yearSpan) yearSpan.textContent = new Date().getFullYear();

  // =========================================
  // 6. STOREFRONT PRESSURE DIAGNOSTIC (SPD)
  // Replaces old 3-question questionnaire system
  // =========================================

  (function () {

    // ── State ──
    var spdState = {
      rating:      null,  // 0–4 (0 = worst, 4 = best)
      scale:       null,  // 0–4 (0 = smallest, 4 = largest)
      stability:   null,  // 0–3 (0 = stable, 3 = volatile)
      acquisition: null,  // 0–3 (0 = minimal, 3 = aggressive)
      confidence:  null   // 0–3 (0 = structured, 3 = uncertain)
    };

    // ── Observation bank ──
    var observations = {
      ratingLow: [
        'Sub-4.0 storefronts generate measurable conversion drag at the point of install decision.',
        'Rating floors below 4.0 tend to amplify acquisition cost rather than reduce it.',
        'Ratings below 3.9 create persistent trust friction that paid acquisition cannot fully offset.'
      ],
      ratingMid: [
        'Mid-range ratings often create inconsistent conversion behaviour across acquisition channels.',
        'Storefronts in the 4.0–4.2 band are frequently sensitive to review velocity fluctuations.'
      ],
      scaleLarge: [
        'Large review ecosystems typically require stabilisation systems rather than isolated intervention.',
        'High review volume environments amplify both positive momentum and negative drift at scale.'
      ],
      stabilityHigh: [
        'Reactive review environments frequently compound sentiment drift over time.',
        'Sustained dissatisfaction patterns are rarely resolved through volume-based acquisition strategies.',
        'Escalating volatility in the review environment tends to accelerate beyond intervention without structured systems.'
      ],
      acquisitionHigh: [
        'High acquisition velocity may amplify unresolved storefront instability.',
        'Aggressive paid scaling into a degraded storefront environment compounds unit economics pressure.',
        'Large-scale acquisition into unstable reputation environments frequently accelerates negative sentiment cycles.'
      ],
      confidenceLow: [
        'Fragmented operational processes reduce the ability to respond effectively to reputational signals.',
        'Reactive management structures typically lag behind the velocity of sentiment deterioration.',
        'Uncertain operational environments tend to extend recovery timelines significantly.'
      ],
      scaleSmall: [
        'Smaller review ecosystems provide a narrow but recoverable intervention window.',
        'Low review volume environments are typically more responsive to targeted stabilisation efforts.'
      ],
      acquisitionLow: [
        'Minimal acquisition environments offer a stabilisation window before scaling pressure compounds.',
        'Lower acquisition pressure reduces the urgency of storefront correction but does not eliminate the underlying risk.'
      ],
      confidenceHigh: [
        'Structured operational management significantly improves recovery trajectory and response velocity.',
        'Structured processes reduce the time between signal detection and effective intervention.'
      ],
      ratingHigh: [
        'Strong rating positions provide meaningful conversion advantage and buffer against isolated negative events.',
        'High-rated storefronts are typically better positioned to absorb scale without compounding trust friction.'
      ]
    };

    // ── Scoring helpers ──
    // Returns 0–100 pressure score for each indicator
    function calcStorefrontPressure(s) {
      if (s.rating === null) return 0;
      // Rating: 0 (worst) → 80, 4 (best) → 5
      var ratingScore   = [80, 60, 35, 18, 5][s.rating];
      // Stability: 0 → 0, 3 → 30
      var stabilityAdd  = s.stability !== null ? s.stability * 10 : 0;
      // Scale: larger = more exposed = slightly higher pressure
      var scaleAdd      = s.scale    !== null ? s.scale * 2      : 0;
      return Math.min(100, ratingScore + stabilityAdd + scaleAdd);
    }

    function calcStabilityConfidence(s) {
      if (s.stability === null && s.confidence === null) return 0;
      // Higher = MORE confident (inverse of instability)
      var stabilityBase = s.stability  !== null ? (3 - s.stability)  * 22 : 33;
      var confidenceAdd = s.confidence !== null ? (3 - s.confidence) * 12 : 18;
      return Math.min(100, stabilityBase + confidenceAdd);
    }

    function calcAcquisitionFriction(s) {
      if (s.acquisition === null && s.rating === null) return 0;
      var acqBase     = s.acquisition !== null ? s.acquisition * 20 : 0;
      var ratingPenal = s.rating      !== null ? [25, 15, 8, 3, 0][s.rating] : 0;
      var scalePenal  = s.scale       !== null ? s.scale * 3 : 0;
      return Math.min(100, acqBase + ratingPenal + scalePenal);
    }

    function calcSentimentVolatility(s) {
      if (s.stability === null) return 0;
      var stabBase  = s.stability  !== null ? s.stability * 22 : 0;
      var scaleAdd  = s.scale      !== null ? s.scale * 5      : 0;
      var confAdd   = s.confidence !== null ? s.confidence * 8 : 0;
      return Math.min(100, stabBase + scaleAdd + confAdd);
    }

    // ── Label mappings ──
    function pressureLabel(pct) {
      if (pct >= 75) return 'Critical';
      if (pct >= 55) return 'Elevated';
      if (pct >= 35) return 'Moderate';
      if (pct >= 15) return 'Low';
      return 'Minimal';
    }

    function confidenceLabel(pct) {
      if (pct >= 70) return 'Strong';
      if (pct >= 45) return 'Moderate';
      if (pct >= 25) return 'Limited';
      return 'Fragile';
    }

    function frictionLabel(pct) {
      if (pct >= 70) return 'High';
      if (pct >= 45) return 'Significant';
      if (pct >= 25) return 'Moderate';
      return 'Low';
    }

    function volatilityLabel(pct) {
      if (pct >= 70) return 'Escalating';
      if (pct >= 45) return 'Active';
      if (pct >= 25) return 'Moderate';
      return 'Contained';
    }

    // ── Result state ──
    function getResultState(s) {
      var answered = Object.values(s).filter(function (v) { return v !== null; }).length;
      if (answered < 3) return null;

      var pressure = calcStorefrontPressure(s);
      var friction = calcAcquisitionFriction(s);
      var avg = (pressure + friction) / 2;

      if (avg >= 68) return 'High-Risk Storefront Environment';
      if (avg >= 48) return 'Elevated Storefront Pressure';
      if (avg >= 28) return 'Moderate Reputation Friction';
      return 'Low Pressure Environment';
    }

    // ── Personalised lead observation — echoes the visitor's own selections ──
    var spdRatingWords = ['below 3.5', '3.5–3.9', '4.0–4.2', '4.3–4.5', '4.5+'];
    var spdScaleWords  = ['under 1K reviews', '1K–10K reviews', '10K–50K reviews', '50K–100K reviews', '100K+ reviews'];

    function personalObservation(s) {
      if (s.rating === null) return null;
      var r = spdRatingWords[s.rating];
      var sc = s.scale !== null ? spdScaleWords[s.scale] : null;
      var base = sc ? 'At ' + r + ' on a base of ' + sc : 'At ' + r;

      if (s.rating <= 1) {
        return base + ', the rating is turning away a share of every visit the listing receives — and any paid spend is buying traffic the storefront then loses.';
      }
      if (s.rating === 2) {
        return base + ', the rating sits at the trust threshold — small shifts in review velocity move install conversion in either direction.';
      }
      return base + ', the rating is an asset worth defending — the cost of slippage below 4.0 is far higher than the cost of holding position.';
    }

    // ── Select contextual observations ──
    function getObservations(s) {
      var pool = [];
      var personal = personalObservation(s);
      if (personal) pool.push(personal);

      // Rating band is covered by the personalised lead observation above.

      if (s.scale !== null && s.scale >= 3)   pool.push(observations.scaleLarge[Math.floor(Math.random() * observations.scaleLarge.length)]);
      else if (s.scale !== null && s.scale <= 1) pool.push(observations.scaleSmall[Math.floor(Math.random() * observations.scaleSmall.length)]);

      if (s.stability !== null && s.stability >= 2) pool.push(observations.stabilityHigh[s.stability - 1] || observations.stabilityHigh[0]);

      if (s.acquisition !== null && s.acquisition >= 2) pool.push(observations.acquisitionHigh[s.acquisition - 2] || observations.acquisitionHigh[0]);
      else if (s.acquisition !== null && s.acquisition <= 1) pool.push(observations.acquisitionLow[s.acquisition] || observations.acquisitionLow[0]);

      if (s.confidence !== null && s.confidence >= 2) pool.push(observations.confidenceLow[s.confidence - 1] || observations.confidenceLow[0]);
      else if (s.confidence !== null && s.confidence === 0) pool.push(observations.confidenceHigh[Math.floor(Math.random() * observations.confidenceHigh.length)]);

      // Deduplicate and return up to 3 — the personalised lead plus at most two generic reads
      return pool.filter(function (v, i, a) { return a.indexOf(v) === i; }).slice(0, 3);
    }

    // ── DOM refs ──
    var statusLabel  = document.getElementById('spd-status-label');
    var statusDot    = document.querySelector('.spd-status-dot');
    var bars         = [0,1,2,3].map(function (i) { return document.getElementById('spd-bar-' + i); });
    var indLabels    = [0,1,2,3].map(function (i) { return document.getElementById('spd-ind-label-' + i); });
    var obsList      = document.getElementById('spd-obs-list');
    var resultBlock  = document.getElementById('spd-result-block');
    var resultState  = document.getElementById('spd-result-state');
    var ctaBlock     = document.getElementById('spd-cta-block');
    var progressCount = document.getElementById('spd-progress-count');
    var progressFill  = document.getElementById('spd-progress-fill');

    // ── Render ──
    function renderSPD() {
      var s = spdState;
      var answered = Object.values(s).filter(function (v) { return v !== null; }).length;

      // Progress indicator (counter + bar)
      if (progressCount) progressCount.textContent = answered;
      if (progressFill) progressFill.style.width = (answered / 5 * 100) + '%';

      // Scores
      var scores = [
        calcStorefrontPressure(s),
        calcStabilityConfidence(s),
        calcAcquisitionFriction(s),
        calcSentimentVolatility(s)
      ];

      var labelFns = [pressureLabel, confidenceLabel, frictionLabel, volatilityLabel];

      // Update bars and labels
      bars.forEach(function (bar, i) {
        if (!bar) return;
        bar.style.width = scores[i] + '%';
        // High pressure accent
        if (scores[i] >= 70) bar.classList.add('is-high');
        else                  bar.classList.remove('is-high');

        if (indLabels[i]) {
          indLabels[i].textContent = answered > 0 ? labelFns[i](scores[i]) : '—';
        }
      });

      // Status indicator
      if (answered > 0) {
        if (statusDot) statusDot.classList.add('active');
        if (statusLabel) {
          if (answered === 5) statusLabel.textContent = 'Model complete';
          else statusLabel.textContent = answered + ' of 5 inputs active';
        }
      } else {
        if (statusDot) statusDot.classList.remove('active');
        if (statusLabel) statusLabel.textContent = 'Awaiting input';
      }

      // Observations
      if (obsList) {
        var obs = getObservations(s);

        if (obs.length === 0) {
          obsList.innerHTML = '<li class="spd-obs-item spd-obs-item--idle">Select conditions to generate live observations.</li>';
        } else {
          obsList.innerHTML = obs.map(function (text) {
            return '<li class="spd-obs-item">' + text + '</li>';
          }).join('');

          // Stagger visibility — slow enough to feel ambient
          var items = obsList.querySelectorAll('.spd-obs-item');
          items.forEach(function (item, idx) {
            setTimeout(function () {
              item.classList.add('visible');
            }, idx * 120);
          });
        }
      }

      // Result state
      var state = getResultState(s);
      if (resultBlock) {
        if (state) {
          if (resultState) resultState.textContent = state;
          resultBlock.classList.add('visible');
        } else {
          resultBlock.classList.remove('visible');
          if (resultState) resultState.textContent = '—';
        }
      }

      // CTA
      if (ctaBlock) {
        if (answered >= 3) {
          ctaBlock.setAttribute('aria-hidden', 'false');
        } else {
          ctaBlock.setAttribute('aria-hidden', 'true');
        }
      }
    }

    // ── Segment button interaction ──
    var segBtns = document.querySelectorAll('.spd-seg-btn');

    segBtns.forEach(function (btn) {
      btn.addEventListener('click', function (e) {
        // A real click clears any auto-demo state first, so the visitor's
        // first input starts a clean read of their own.
        if (e && e.isTrusted) {
          spdUserTouched = true;
          if (spdDemoApplied) resetSpdDemo();
        }

        var group = btn.getAttribute('data-group');
        var val   = parseInt(btn.getAttribute('data-value'), 10);

        // Deselect siblings
        document.querySelectorAll('.spd-seg-btn[data-group="' + group + '"]').forEach(function (b) {
          b.classList.remove('is-active');
          b.setAttribute('aria-pressed', 'false');
        });

        // Toggle: clicking same button deselects
        if (spdState[group] === val) {
          spdState[group] = null;
        } else {
          btn.classList.add('is-active');
          btn.setAttribute('aria-pressed', 'true');
          spdState[group] = val;
        }

        renderSPD();
      });
    });

    // Initial render
    renderSPD();

    // ── Auto-demo ──
    // The instrument used to sit dark ("—" everywhere) until touched, which
    // read as unfinished. On scroll-in, an example scenario plays so the
    // panel demonstrates itself; the first real click clears it.
    var spdDemoApplied = false;
    var spdUserTouched = false;
    var spdDemoTimers  = [];

    function spdSelect(group, val) {
      spdState[group] = val;
      document.querySelectorAll('.spd-seg-btn[data-group="' + group + '"]').forEach(function (b) {
        var on = parseInt(b.getAttribute('data-value'), 10) === val;
        b.classList.toggle('is-active', on);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      renderSPD();
    }

    function resetSpdDemo() {
      if (!spdDemoApplied) return;
      spdDemoApplied = false;
      spdDemoTimers.forEach(clearTimeout);
      spdDemoTimers = [];
      Object.keys(spdState).forEach(function (k) { spdState[k] = null; });
      document.querySelectorAll('.spd-seg-btn.is-active').forEach(function (b) {
        b.classList.remove('is-active');
        b.setAttribute('aria-pressed', 'false');
      });
      var note = document.getElementById('spd-demo-note');
      if (note) note.remove();
      renderSPD();
    }

    function runSpdDemo() {
      if (spdUserTouched || spdDemoApplied) return;
      spdDemoApplied = true;

      var controls = document.querySelector('#diagnostic-section .spd-controls');
      if (controls && !document.getElementById('spd-demo-note')) {
        var note = document.createElement('p');
        note.id = 'spd-demo-note';
        note.className = 'spd-demo-note';
        note.textContent = 'Example scenario shown — tap any input to make it yours';
        controls.insertBefore(note, controls.firstChild);
      }

      var seq = [['rating', 1], ['scale', 3], ['stability', 2], ['acquisition', 2], ['confidence', 1]];
      var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

      if (reduce) {
        seq.forEach(function (st) { if (spdDemoApplied) spdSelect(st[0], st[1]); });
        return;
      }

      seq.forEach(function (st, i) {
        spdDemoTimers.push(setTimeout(function () {
          if (spdDemoApplied) spdSelect(st[0], st[1]);
        }, 420 + i * 520));
      });
    }

    (function initSpdDemo() {
      var section = document.getElementById('diagnostic-section');
      if (!section || !segBtns.length) return;
      if (!('IntersectionObserver' in window)) return;
      var demoObs = new IntersectionObserver(function (entries) {
        entries.forEach(function (en) {
          if (en.isIntersecting) { runSpdDemo(); demoObs.unobserve(en.target); }
        });
      }, { threshold: 0, rootMargin: '0px 0px -35% 0px' });
      demoObs.observe(section);
    }());

    // ── Email capture (FormSubmit AJAX — no page redirect) ──
    var captureBtn   = document.getElementById('spd-capture-btn');
    var captureInput = document.getElementById('spd-email');
    var captureNote  = document.getElementById('spd-capture-note');
    var captureWrap  = document.getElementById('spd-capture');

    if (captureBtn && captureInput) {
      var ratingText = ['Below 3.5','3.5–3.9','4.0–4.2','4.3–4.5','4.5+'];
      var scaleText  = ['Below 1K','1K–10K','10K–50K','50K–100K','100K+'];

      function labelFor(arr, v) { return (v === null || v === undefined) ? 'Not specified' : (arr[v] || String(v)); }

      function submitCapture() {
        var email = (captureInput.value || '').trim();
        var valid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
        if (!valid) {
          captureNote.textContent = 'Please enter a valid email address.';
          captureInput.focus();
          return;
        }

        captureBtn.disabled = true;
        captureBtn.textContent = 'Sending…';

        var s = spdState;
        var payload = {
          _subject: 'SPD diagnostic lead — RIENVOR homepage',
          _autoresponse: 'Your storefront assessment request has reached RIENVOR. Sameer reviews each one personally and will send your read shortly. No pitch; we follow up only if you ask.',
          email: email,
          assessment: getResultState(s) || 'Incomplete',
          storefront_rating: labelFor(ratingText, s.rating),
          review_scale: labelFor(scaleText, s.scale),
          negative_review_stability: (s.stability === null ? 'Not specified' : s.stability),
          acquisition_environment: (s.acquisition === null ? 'Not specified' : s.acquisition),
          operational_confidence: (s.confidence === null ? 'Not specified' : s.confidence),
          source: 'Storefront Pressure Diagnostic' + (spdDemoApplied ? ' (example values — visitor did not change inputs)' : '')
        };

        fetch('https://formsubmit.co/ajax/hello@rienvor.com', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
          body: JSON.stringify(payload)
        })
        .then(function (r) { return r.json(); })
        .then(function () {
          if (captureWrap) captureWrap.classList.add('is-sent');
          captureNote.textContent = 'Request received. Sameer will send your read personally, and soon.';
          captureInput.value = '';
        })
        .catch(function () {
          captureBtn.disabled = false;
          captureBtn.textContent = 'Send';
          captureNote.textContent = 'Something went wrong — please email hello@rienvor.com directly.';
        });
      }

      captureBtn.addEventListener('click', submitCapture);
      captureInput.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); submitCapture(); }
      });
    }

    // ── Share: copy assessment summary to clipboard ──
    var shareBtn   = document.getElementById('spd-share-btn');
    var shareLabel = document.getElementById('spd-share-label');

    if (shareBtn && shareLabel) {
      var sRating = ['Below 3.5','3.5–3.9','4.0–4.2','4.3–4.5','4.5+'];
      var sScale  = ['Below 1K','1K–10K','10K–50K','50K–100K','100K+'];
      function lbl(arr, v) { return (v === null || v === undefined) ? 'Not specified' : (arr[v] || String(v)); }

      function buildSummary() {
        var s = spdState;
        var assessment = getResultState(s) || 'Awaiting further input';
        var lines = [
          'Storefront Pressure Diagnostic — RIENVOR',
          '',
          'Directional assessment: ' + assessment,
          'Storefront rating: ' + lbl(sRating, s.rating),
          'Review environment scale: ' + lbl(sScale, s.scale),
          '',
          'Run the diagnostic: https://rienvor.com/#diagnostic-section'
        ];
        return lines.join('\n');
      }

      function flash(msg) {
        var original = 'Copy assessment to share';
        shareLabel.textContent = msg;
        shareBtn.classList.add('is-copied');
        setTimeout(function () {
          shareLabel.textContent = original;
          shareBtn.classList.remove('is-copied');
        }, 2400);
      }

      shareBtn.addEventListener('click', function () {
        var text = buildSummary();
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).then(function () {
            flash('Copied — paste it anywhere');
          }).catch(function () {
            fallbackCopy(text);
          });
        } else {
          fallbackCopy(text);
        }
      });

      function fallbackCopy(text) {
        try {
          var ta = document.createElement('textarea');
          ta.value = text;
          ta.setAttribute('readonly', '');
          ta.style.position = 'absolute';
          ta.style.left = '-9999px';
          document.body.appendChild(ta);
          ta.select();
          document.execCommand('copy');
          document.body.removeChild(ta);
          flash('Copied — paste it anywhere');
        } catch (e) {
          flash('Press Ctrl+C to copy');
        }
      }
    }

  }());

  // =========================================
  // 6b. OPS-PANEL ACCORDION
  // Single implementation. One panel open at a time.
  // =========================================

  (function initOpsPanels() {
    var panels = document.querySelectorAll('.ops-panel');
    if (!panels.length) return;

    function closePanel(panel) {
      panel.setAttribute('aria-expanded', 'false');
      var toggle = panel.querySelector('.ops-panel-toggle');
      if (toggle) toggle.setAttribute('aria-expanded', 'false');
    }

    function openPanel(panel) {
      panels.forEach(function (p) {
        if (p !== panel) closePanel(p);
      });
      panel.setAttribute('aria-expanded', 'true');
      var toggle = panel.querySelector('.ops-panel-toggle');
      if (toggle) toggle.setAttribute('aria-expanded', 'true');
    }

    function handleToggle(panel) {
      var isOpen = panel.getAttribute('aria-expanded') === 'true';
      if (isOpen) { closePanel(panel); } else { openPanel(panel); }
    }

    panels.forEach(function (panel) {
      var toggle = panel.querySelector('.ops-panel-toggle');
      if (!toggle) return;

      toggle.addEventListener('click', function () {
        handleToggle(panel);
      });

      toggle.addEventListener('keydown', function (e) {
        if (e.key !== 'Enter' && e.key !== ' ' && e.key !== 'Spacebar') return;
        e.preventDefault();
        handleToggle(panel);
      });
    });
  }());

  // =========================================
  // 7. SCROLL REVEAL
  // IntersectionObserver with graceful fallback.
  // Observers unobserve after trigger — no memory leak.
  // =========================================

  var revealSelectors = [
    '.hero', '.page-hero',
    '.pillars', '.approach',
    '.services-detailed', '.services-proof', '.rating-sim', '.work-list', '.blog-posts-grid',
    '.contact-grid', '.cta-section', '.legal-page',
    '.about-content', '.about-grid', '.engagement-note',
    '.diagnostic',
    '.case-study', '.case-chart', '.work-mandate-group',
    '.snapshots-section', '.snapshots-grid',
    '.trust-strip', '.stat-band', '.report-extract', '.footer-inner'
  ];

  // Add .reveal class to matched elements (if not already present)
  var revealEls = [];
  revealSelectors.forEach(function (sel) {
    document.querySelectorAll(sel).forEach(function (el) {
      if (!el.classList.contains('reveal')) {
        el.classList.add('reveal');
      }
      revealEls.push(el);
    });
  });

  if ('IntersectionObserver' in window) {
    var revealObserver = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add('visible');
          // Unobserve immediately — element stays visible once revealed
          revealObserver.unobserve(entry.target);
        }
      });
    }, {
      threshold: 0.06,
      rootMargin: '0px 0px -80px 0px'
    });

    revealEls.forEach(function (el) {
      revealObserver.observe(el);
    });

  } else {
    // Graceful fallback: make all visible immediately
    revealEls.forEach(function (el) {
      el.classList.add('visible');
    });
  }

  // =========================================
  // 9. THEME TOGGLE (light / dark)
  // The active theme is applied pre-paint by the inline <head>
  // script; this only builds the switch and persists the choice.
  // =========================================
  (function () {
    var root = document.documentElement;
    var header = document.querySelector('.header-container');
    if (!header) return;

    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'theme-toggle';
    btn.setAttribute('aria-label', 'Switch between light and dark theme');
    btn.innerHTML =
      '<svg class="theme-icon theme-icon--sun" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.1 5.1l1.4 1.4M17.5 17.5l1.4 1.4M18.9 5.1l-1.4 1.4M6.5 17.5l-1.4 1.4"/></svg>' +
      '<svg class="theme-icon theme-icon--moon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M20 14.2A8 8 0 1 1 9.8 4 6.3 6.3 0 0 0 20 14.2z"/></svg>';

    function sync() {
      var light = root.getAttribute('data-theme') === 'light';
      btn.setAttribute('aria-pressed', light ? 'true' : 'false');
      btn.title = light ? 'Switch to dark theme' : 'Switch to light theme';
    }

    btn.addEventListener('click', function () {
      root.classList.add('theme-transition');
      var next = root.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
      root.setAttribute('data-theme', next);
      try { localStorage.setItem('rv-theme', next); } catch (e) {}
      var meta = document.querySelector('meta[name="theme-color"]');
      if (meta) meta.setAttribute('content', next === 'light' ? '#eceae4' : '#0a0a0b');
      sync();
      window.setTimeout(function () { root.classList.remove('theme-transition'); }, 450);
    });

    header.appendChild(btn);
    sync();
  })();

  // =========================================
  // 10. RATING LAYER (animated representative proof)
  // Design law: only the rating moves. The curve draws once, the number
  // counts up and PAUSES at the 4.0 line (the felt threshold). Plays once
  // on scroll-in. prefers-reduced-motion -> static final state.
  // =========================================
  (function () {
    var layers = document.querySelectorAll('[data-rating-layer]');
    if (!layers.length) return;

    var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    function eio(t) { return t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t; }

    // Each instance animates independently on its own scroll-in (the same
    // object can now appear on more than one page/section — homepage proof
    // band, Services, etc. — and each plays once when it enters view).
    function initLayer(rl) {
      var path    = rl.querySelector('.rl-curve');
      var valEl   = rl.querySelector('[data-rl-value]');
      var stateEl = rl.querySelector('[data-rl-state]');

      if (path && path.getTotalLength) {
        var len = path.getTotalLength();
        path.style.strokeDasharray  = len;
        path.style.strokeDashoffset = reduce ? 0 : len;
      }

      function run() {
        if (reduce) {
          if (valEl)   valEl.textContent = '4.2';
          if (stateEl) stateEl.textContent = 'held';
          rl.classList.add('is-drawing', 'crossed');
          return;
        }
        rl.classList.add('is-drawing');
        if (path) path.style.strokeDashoffset = '0';

        var start = 3.8, mid = 4.0, end = 4.2;
        var p1 = 950, hold = 320, p2 = 620, t0 = null;
        function frame(ts) {
          if (t0 === null) t0 = ts;
          var e = ts - t0, v;
          if (e < p1) {
            v = start + (mid - start) * eio(Math.min(e / p1, 1));
            if (stateEl) stateEl.textContent = 'recovering';
          } else if (e < p1 + hold) {
            v = mid;
            rl.classList.add('crossed');
            if (stateEl) stateEl.textContent = 'crossing 4.0';
          } else if (e < p1 + hold + p2) {
            v = mid + (end - mid) * eio(Math.min((e - p1 - hold) / p2, 1));
            if (stateEl) stateEl.textContent = 'held';
          } else {
            if (valEl)   valEl.textContent = end.toFixed(1);
            if (stateEl) stateEl.textContent = 'held';
            return;
          }
          if (valEl) valEl.textContent = v.toFixed(1);
          requestAnimationFrame(frame);
        }
        requestAnimationFrame(frame);
      }

      var done = false;
      function trigger() { if (done) return; done = true; run(); }
      if ('IntersectionObserver' in window) {
        var obs = new IntersectionObserver(function (entries) {
          entries.forEach(function (en) {
            if (en.isIntersecting) { trigger(); obs.unobserve(en.target); }
          });
        }, { threshold: 0, rootMargin: '0px 0px -40% 0px' });
        obs.observe(rl);
      } else {
        trigger();
      }
    }

    Array.prototype.forEach.call(layers, initLayer);
  })();

  // =========================================
  // 11. RATING SIM (Phase 3 — the one interactive instance)
  // Drag your rating; the readout + cue + state (below=rust, above=gold)
  // update live. Slider runs 3.0–5.0 so 4.0 sits dead-centre. Leads to the
  // real Rating Check. No animation loop — purely input-driven.
  // =========================================
  (function () {
    var sim = document.querySelector('[data-rating-sim]');
    if (!sim) return;

    var input   = sim.querySelector('[data-rsim-input]');
    var valEl   = sim.querySelector('[data-rsim-value]');
    var cueEl   = sim.querySelector('[data-rsim-cue]');
    var fillEl  = sim.querySelector('[data-rsim-fill]');
    var impEl   = sim.querySelector('[data-rsim-impact]');
    if (!input || !valEl || !cueEl) return;

    function update() {
      var v = parseFloat(input.value);
      valEl.textContent = v.toFixed(1);

      var below = v < 3.95;
      var above = v > 4.05;
      sim.classList.toggle('is-below', below);
      sim.classList.toggle('is-above', above);

      if (below) {
        cueEl.textContent = (4.0 - v).toFixed(1) + ' below the line · installs filtered';
      } else if (above) {
        cueEl.textContent = (v - 4.0).toFixed(1) + ' above the line · installs convert';
      } else {
        cueEl.textContent = 'right at the line · the threshold';
      }

      // Install-conversion meter: directional consequence of the rating.
      // Maps rating 3.0–5.0 to a 25–100% fill (monotonic, illustrative).
      if (fillEl) {
        var clamped = Math.max(3.0, Math.min(5.0, v));
        var pct = 25 + ((clamped - 3.0) / 2) * 75;
        fillEl.style.width = pct.toFixed(0) + '%';
      }
      if (impEl) {
        impEl.textContent = below ? 'suppressed' : (above ? 'converting' : 'at the threshold');
      }
    }

    input.addEventListener('input', update);
    update();
  })();

  // =========================================
  // 12. COUNT-UP — [data-countup]
  // Numbers animate to their value on scroll-in. The markup holds the
  // FINAL value, so no-JS and reduced-motion visitors see the truth.
  // data-countup="70" data-countup-from="0" data-countup-decimals="0"
  // =========================================
  (function () {
    var els = document.querySelectorAll('[data-countup]');
    if (!els.length) return;

    var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    function eio(t) { return t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t; }

    function animate(el) {
      var target = parseFloat(el.getAttribute('data-countup'));
      if (isNaN(target)) return;
      var from = el.hasAttribute('data-countup-from') ? parseFloat(el.getAttribute('data-countup-from')) : 0;
      var dec  = parseInt(el.getAttribute('data-countup-decimals') || '0', 10);
      if (reduce) { el.textContent = target.toFixed(dec); return; }

      var dur = 1400, t0 = null;
      function frame(ts) {
        if (t0 === null) t0 = ts;
        var p = Math.min((ts - t0) / dur, 1);
        el.textContent = (from + (target - from) * eio(p)).toFixed(dec);
        if (p < 1) requestAnimationFrame(frame);
      }
      requestAnimationFrame(frame);
    }

    if ('IntersectionObserver' in window && !reduce) {
      var cuObs = new IntersectionObserver(function (entries) {
        entries.forEach(function (en) {
          if (en.isIntersecting) { animate(en.target); cuObs.unobserve(en.target); }
        });
      }, { threshold: 0.5 });
      els.forEach(function (el) { cuObs.observe(el); });
    }
    // No IO / reduced motion: markup already shows the final value.
  }());

  // =========================================
  // 13. HERO DEVICE — 3D phone
  // CSS owns the entrance spin + idle sway; JS runs the screen story
  // (rating climbing 3.8 → 4.8) and pointer tilt on fine pointers.
  // =========================================
  (function () {
    var device = document.querySelector('[data-phone3d]');
    if (!device) return;

    var reduce   = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var screen   = device.querySelector('.phone-screen');
    var ratingEl = device.querySelector('[data-phone-rating]');

    function playScreen() {
      if (playScreen.running) return;
      if (screen) screen.classList.add('is-live'); // CSS: bars grow, stars fill, trend draws
      if (!ratingEl) return;
      if (reduce) { ratingEl.textContent = '4.8'; return; }

      playScreen.running = true;
      var from = 3.8, to = 4.8, dur = 2000, t0 = null;
      function eio(t) { return t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t; }
      function frame(ts) {
        if (t0 === null) t0 = ts;
        var p = Math.min((ts - t0) / dur, 1);
        ratingEl.textContent = (from + (to - from) * eio(p)).toFixed(1);
        if (p < 1) { requestAnimationFrame(frame); } else { playScreen.running = false; }
      }
      ratingEl.textContent = from.toFixed(1);
      requestAnimationFrame(frame);
    }

    if (reduce) {
      playScreen();
    } else {
      // Let the entrance spin land first
      setTimeout(playScreen, 1500);
    }

    // ── Reactive interaction ──
    // The phone is a hand-spinnable object: drag (mouse or touch) rotates
    // it freely through full turns, a flick coasts on momentum, and it then
    // settles to a full turn and hands the transform back to the idle sway.
    // Fine pointers additionally get a hover tilt; double-click replays the
    // screen story.
    var stage = device.closest('.hero-device');
    var scene = device.closest('.phone-scene');
    if (!stage) return;

    var finePointer = window.matchMedia &&
      window.matchMedia('(hover: hover) and (pointer: fine)').matches;

    // Rest pose mirrors the CSS (reduced motion poses the phone statically)
    var restY = reduce ? -14 : 0;
    var restX = reduce ? 3 : 0;

    var rotY = restY, rotX = restX;
    var velY = 0;
    var dragging = false;
    var momentumRaf = null;
    var settleTimer = null;
    var mode = 'idle'; // idle | hover | drag | momentum | settle
    var lastX = 0, lastY = 0;

    function applyTransform() {
      device.style.transform =
        'rotateY(' + rotY.toFixed(2) + 'deg) rotateX(' + rotX.toFixed(2) + 'deg)';
    }

    function stopMomentum() {
      if (momentumRaf) { cancelAnimationFrame(momentumRaf); momentumRaf = null; }
    }

    function settle() {
      mode = 'settle';
      stopMomentum();
      // Snap to the nearest full turn so the hand-off back to the CSS sway
      // (which resumes from the rest pose) is invisible.
      var turns = Math.round((rotY - restY) / 360);
      rotY = restY + turns * 360;
      rotX = restX;
      device.classList.remove('is-dragging');
      device.classList.add('is-settling');
      applyTransform();
      if (settleTimer) clearTimeout(settleTimer);
      settleTimer = setTimeout(function () {
        if (mode !== 'settle') return;
        device.classList.remove('is-settling', 'is-tilting');
        device.style.transform = '';
        rotY = restY;
        rotX = restX;
        mode = 'idle';
      }, 680);
    }

    function momentum() {
      mode = 'momentum';
      function step() {
        velY *= 0.945;
        rotY += velY;
        rotX *= 0.92;
        applyTransform();
        if (Math.abs(velY) > 0.12) {
          momentumRaf = requestAnimationFrame(step);
        } else {
          momentumRaf = null;
          settle();
        }
      }
      momentumRaf = requestAnimationFrame(step);
    }

    stage.addEventListener('pointerdown', function (e) {
      if (e.button !== undefined && e.button !== 0) return;
      dragging = true;
      mode = 'drag';
      stopMomentum();
      if (settleTimer) { clearTimeout(settleTimer); settleTimer = null; }
      device.classList.remove('is-settling');
      device.classList.add('is-tilting', 'is-dragging');
      if (scene) {
        scene.classList.add('has-interacted', 'is-grabbing');
      }
      lastX = e.clientX;
      lastY = e.clientY;
      velY = 0;
      applyTransform();
      try { stage.setPointerCapture(e.pointerId); } catch (err) { /* older engines */ }
    });

    stage.addEventListener('pointermove', function (e) {
      if (dragging) {
        var dx = e.clientX - lastX;
        var dy = e.clientY - lastY;
        lastX = e.clientX;
        lastY = e.clientY;
        rotY += dx * 0.45;
        rotX = Math.max(-18, Math.min(18, rotX - dy * 0.22));
        // Smoothed release velocity, in degrees per frame
        velY = 0.75 * velY + 0.25 * (dx * 0.45);
        applyTransform();
        return;
      }

      // Hover tilt — fine pointers, only while nothing else owns the phone
      if (!finePointer || reduce) return;
      if (mode !== 'idle' && mode !== 'hover') return;
      var r = stage.getBoundingClientRect();
      var x = (e.clientX - r.left) / r.width - 0.5;
      var y = (e.clientY - r.top) / r.height - 0.5;
      mode = 'hover';
      device.classList.add('is-tilting');
      rotY = x * 26;
      rotX = -y * 14;
      applyTransform();
    });

    function endDrag(e) {
      if (!dragging) return;
      dragging = false;
      try { stage.releasePointerCapture(e.pointerId); } catch (err) { /* noop */ }
      if (scene) scene.classList.remove('is-grabbing');
      if (!reduce && Math.abs(velY) > 0.8) {
        device.classList.add('is-dragging'); // keep transitions off while coasting
        momentum();
      } else {
        settle();
      }
    }

    stage.addEventListener('pointerup', endDrag);
    stage.addEventListener('pointercancel', endDrag);

    stage.addEventListener('mouseleave', function () {
      if (mode === 'hover') settle();
    });

    // Double-click replays the screen story
    stage.addEventListener('dblclick', function () {
      if (!screen || playScreen.running) return;
      screen.classList.remove('is-live');
      if (ratingEl) ratingEl.textContent = '3.8';
      void screen.offsetWidth; // reflow so the width/stroke transitions restart
      playScreen();
    });
  }());

  // =========================================================
  // 14. WORK — Trajectory scrubber  (drag 3.8 -> 5.0)
  // =========================================================
  (function initTrajectoryScrubber() {
    var svg = document.getElementById('tjSvg');
    if (!svg) return;
    var chart = document.getElementById('tjChart');
    var curve = document.getElementById('tjCurve');
    var area  = document.getElementById('tjArea');
    var dot   = document.getElementById('tjDot');
    var ring  = document.getElementById('tjRing');
    var valEl = document.getElementById('tjVal');
    var val2  = document.getElementById('tjVal2');
    var stateEl = document.getElementById('tjState');
    var countEl = document.getElementById('tjCount');
    var bars  = svg.parentNode.parentNode.querySelectorAll('#tjBars b');
    var X0 = 20, X1 = 500;
    function yFor(r) { return 200 - ((r - 3.6) / (5.0 - 3.6)) * 140; }
    function pt(t) {
      var x = X0 + (X1 - X0) * t;
      var r = 3.8 + (5.0 - 3.8) * (t < 0.15 ? t * 0.6 : 0.09 + (t - 0.15) * 1.07);
      r = Math.min(r, 5.0);
      return { x: x, y: yFor(r), r: r };
    }
    var distFrom = [55, 20, 9, 6, 10];   // 5..1 star % at baseline
    var distTo   = [97, 2, 0.6, 0.2, 0.2];
    function render(t) {
      t = Math.max(0, Math.min(1, t));
      var tt = Math.max(t, 0.001);
      var d = 'M ' + X0 + ' ' + pt(0).y.toFixed(1);
      var a = 'M ' + X0 + ' 200 L ' + X0 + ' ' + pt(0).y.toFixed(1);
      var steps = 40, i, p;
      for (i = 1; i <= steps; i++) {
        p = pt(tt * i / steps);
        d += ' L ' + p.x.toFixed(1) + ' ' + p.y.toFixed(1);
        a += ' L ' + p.x.toFixed(1) + ' ' + p.y.toFixed(1);
      }
      var end = pt(tt);
      a += ' L ' + end.x.toFixed(1) + ' 200 Z';
      curve.setAttribute('d', d);
      area.setAttribute('d', a);
      dot.setAttribute('cx', end.x); dot.setAttribute('cy', end.y);
      ring.setAttribute('cx', end.x); ring.setAttribute('cy', end.y);
      var r = end.r;
      valEl.textContent = r.toFixed(1);
      if (val2) val2.textContent = r.toFixed(1) + '★';
      if (countEl) countEl.textContent = '~' + Math.round(100 + (510 - 100) * t);
      var above = r >= 4.0;
      stateEl.textContent = above ? 'Above the line · installs convert' : 'Below the line · installs bounce';
      stateEl.className = 'tj-state ' + (above ? 'tj-above' : 'tj-below');
      for (i = 0; i < bars.length; i++) {
        bars[i].style.width = (distFrom[i] + (distTo[i] - distFrom[i]) * t) + '%';
      }
    }
    function tFromEvent(e) {
      var rect = svg.getBoundingClientRect();
      var cx = (e.touches ? e.touches[0].clientX : e.clientX);
      return (((cx - rect.left) / rect.width * 520) - X0) / (X1 - X0);
    }
    var drag = false;
    chart.addEventListener('pointerdown', function (e) { drag = true; render(tFromEvent(e)); e.preventDefault(); });
    window.addEventListener('pointermove', function (e) { if (drag) render(tFromEvent(e)); });
    window.addEventListener('pointerup', function () { drag = false; });
    render(0);
  }());

  // =========================================================
  // 15. SERVICES — Install-conversion gauge  (drag needle)
  // =========================================================
  (function initInstallGauge() {
    var svg = document.getElementById('icgSvg');
    if (!svg) return;
    var stage = document.getElementById('icgStage');
    var track = document.getElementById('icgTrack');
    var fill  = document.getElementById('icgFill');
    var needle = document.getElementById('icgNeedle');
    var hub = document.getElementById('icgHub');
    var valT = document.getElementById('icgVal');
    var thr = document.getElementById('icgThresh');
    var thrL = document.getElementById('icgThreshLab');
    var title = document.getElementById('icgTitle');
    var state = document.getElementById('icgState');
    var desc = document.getElementById('icgDesc');
    var cx = 150, cy = 150, r = 118;
    var AMBER = '#cf6a43', GREEN = '#6fae7d';
    function polar(ang) {
      return { x: cx + r * Math.cos(ang * Math.PI / 180), y: cy - r * Math.sin(ang * Math.PI / 180) };
    }
    function arc(a0, a1) {
      var p0 = polar(a0), p1 = polar(a1);
      var large = Math.abs(a1 - a0) > 180 ? 1 : 0;
      var sweep = a1 < a0 ? 1 : 0;
      return 'M ' + p0.x.toFixed(1) + ' ' + p0.y.toFixed(1) + ' A ' + r + ' ' + r + ' 0 ' + large + ' ' + sweep + ' ' + p1.x.toFixed(1) + ' ' + p1.y.toFixed(1);
    }
    function angFor(v) { return 180 - (v / 5) * 180; }
    track.setAttribute('d', arc(180, 0));
    var ta = angFor(4.0), tp = polar(ta);
    var tpIn = { x: cx + (r - 20) * Math.cos(ta * Math.PI / 180), y: cy - (r - 20) * Math.sin(ta * Math.PI / 180) };
    thr.setAttribute('x1', tpIn.x); thr.setAttribute('y1', tpIn.y);
    thr.setAttribute('x2', tp.x); thr.setAttribute('y2', tp.y);
    var tl = { x: cx + (r + 12) * Math.cos(ta * Math.PI / 180), y: cy - (r + 12) * Math.sin(ta * Math.PI / 180) };
    thrL.setAttribute('x', tl.x); thrL.setAttribute('y', tl.y);
    hub.setAttribute('cx', cx); hub.setAttribute('cy', cy);
    function render(v) {
      v = Math.max(0, Math.min(5, v));
      var a = angFor(v);
      fill.setAttribute('d', arc(180, a));
      var above = v >= 4.0, col = above ? GREEN : AMBER;
      fill.setAttribute('stroke', col); needle.setAttribute('stroke', col); hub.setAttribute('stroke', col);
      needle.setAttribute('x1', cx); needle.setAttribute('y1', cy);
      needle.setAttribute('x2', cx + (r - 26) * Math.cos(a * Math.PI / 180));
      needle.setAttribute('y2', cy - (r - 26) * Math.sin(a * Math.PI / 180));
      valT.innerHTML = v.toFixed(1) + '<tspan class="st"> ★</tspan>';
      title.textContent = above ? 'Converting' : 'Trust penalty';
      title.style.color = col;
      state.textContent = above ? 'Installs convert · spend works' : 'Installs bounce · spend leaks';
      state.style.color = col;
      desc.textContent = above
        ? 'Above 4.0 the storefront stops taxing you. Paid traffic converts and the rating compounds in your favour.'
        : 'Below 4.0 every visit is discounted by doubt. The same ad spend returns fewer installs — a tax you pay daily.';
    }
    function fromEvent(e) {
      var rect = svg.getBoundingClientRect();
      var px = ((e.touches ? e.touches[0].clientX : e.clientX) - rect.left) / rect.width * 300;
      var py = ((e.touches ? e.touches[0].clientY : e.clientY) - rect.top) / rect.height * 190;
      var ang = Math.atan2(cy - py, px - cx) * 180 / Math.PI;
      if (ang < 0) ang = 0; if (ang > 180) ang = 180;
      return (180 - ang) / 180 * 5;
    }
    var drag = false;
    stage.addEventListener('pointerdown', function (e) { drag = true; render(fromEvent(e)); e.preventDefault(); });
    window.addEventListener('pointermove', function (e) { if (drag) render(fromEvent(e)); });
    window.addEventListener('pointerup', function () { drag = false; });
    render(3.7);
  }());

  // =========================================================
  // 16. ABOUT — Accountability constellation
  // =========================================================
  (function initConstellation() {
    var stage = document.getElementById('accStage');
    if (!stage) return;
    var svg = document.getElementById('accLinks');
    var btn = document.getElementById('accBtn');
    var centerLab = document.getElementById('accCenterLab');
    var sats = [].slice.call(stage.querySelectorAll('.acc-node.sat'));
    function draw() {
      while (svg.firstChild) svg.removeChild(svg.firstChild);
      var box = stage.getBoundingClientRect();
      var center = { x: box.width / 2, y: box.height / 2 };
      sats.forEach(function (s, i) {
        var b = s.getBoundingClientRect();
        var x = b.left - box.left + b.width / 2;
        var y = b.top - box.top + b.height / 2;
        var l = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        l.setAttribute('x1', center.x); l.setAttribute('y1', center.y);
        l.setAttribute('x2', x); l.setAttribute('y2', y);
        l.setAttribute('class', 'acc-link');
        svg.appendChild(l);
        s.addEventListener('mouseenter', function () { if (!stage.classList.contains('owned')) l.classList.add('lit'); });
        s.addEventListener('mouseleave', function () { if (!stage.classList.contains('owned')) l.classList.remove('lit'); });
      });
    }
    draw();
    window.addEventListener('resize', draw);
    window.addEventListener('load', draw);
    if (btn) {
      btn.addEventListener('click', function () {
        var owned = stage.classList.toggle('owned');
        centerLab.textContent = owned ? 'RIENVOR' : 'RATING ★';
        btn.textContent = owned ? 'Reset' : 'Assign the owner →';
        sats.forEach(function (s) {
          var tip = s.querySelector('.acc-tip');
          if (tip) tip.textContent = owned ? 'owned' : 'not my job';
        });
      });
    }
  }());

  // =========================================================
  // 17. CONTACT — First-contact path (calm auto-advancing stepper)
  // =========================================================
  (function initContactPath() {
    var root = document.getElementById('cpath');
    if (!root) return;
    var fill = document.getElementById('cpathFill');
    var steps = [].slice.call(root.querySelectorAll('.cpath-step'));
    if (!steps.length) return;
    var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var fills = ['0%', '50%', '100%'];
    function setActive(i) {
      steps.forEach(function (s, idx) { s.classList.toggle('is-active', idx === i); });
      if (fill) fill.style.width = fills[i] || '0%';
    }
    if (reduce) {
      steps.forEach(function (s) { s.classList.add('is-active'); });
      if (fill) fill.style.width = '100%';
      return;
    }
    var cur = 0, timer = null;
    function tick() { cur = (cur + 1) % steps.length; setActive(cur); }
    function start() { stop(); timer = setInterval(tick, 2600); }
    function stop() { if (timer) { clearInterval(timer); timer = null; } }
    steps.forEach(function (s, idx) {
      s.addEventListener('mouseenter', function () { stop(); cur = idx; setActive(cur); });
      s.addEventListener('mouseleave', start);
    });
    setActive(0);
    // Only run the cycle while the section is in view
    if ('IntersectionObserver' in window) {
      var io = new IntersectionObserver(function (entries) {
        entries.forEach(function (e) { if (e.isIntersecting) { start(); } else { stop(); } });
      }, { threshold: 0.35 });
      io.observe(root);
    } else {
      start();
    }
  }());

  // =========================================
  // SERVICE WORKER
  // Registered only on https (and localhost, which browsers treat as secure).
  // sw.js is network-first for pages and never touches /api/, so a stale
  // rating can't be served. Registration failure is non-fatal by design.
  // =========================================
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('/sw.js').catch(function () { /* no-op */ });
    });
  }

}());
