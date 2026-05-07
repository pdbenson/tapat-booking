/**
 * <tapat-book> — TΛPΛT Travel Booking Web Component
 * ────────────────────────────────────────────────────────────────────────────
 * Drop-in booking widget for any TΛPΛT Travel host site.
 *
 * USAGE:
 *   <script src="https://cdn.jsdelivr.net/gh/pdbenson/tapat-booking@latest/tapat-book.js"></script>
 *   <tapat-book property-id="a1b1c1d1-aaaa-0007-0000-000000000000"></tapat-book>
 *
 * ATTRIBUTES:
 *   property-id     (required) UUID of travel_properties row
 *   slug            (alternative to property-id) lookup by slug
 *   check-in        (optional) prefill YYYY-MM-DD
 *   check-out       (optional) prefill YYYY-MM-DD
 *   theme           (optional) 'light' | 'dark' — default 'light'
 *   accent          (optional) hex color override for accent (default #B08D4A)
 *   font-display    (optional) name of display font already loaded by host page
 *   font-body       (optional) name of body font already loaded by host page
 *   redirect-after  (optional) URL to redirect to after success — if absent, fires
 *                              `tapat-booking-complete` event with booking detail
 *   sign-in-url     (optional) where to send unauthenticated users (default tapat.dev)
 *   compact         (optional) presence makes layout single-column, no summary card
 *
 * EVENTS DISPATCHED:
 *   tapat-booking-loaded     — { detail: { property } }
 *   tapat-booking-priced     — { detail: { price, available } }
 *   tapat-booking-error      — { detail: { message } }
 *   tapat-booking-complete   — { detail: { booking, payment } }
 *
 * STYLING HOOKS (CSS custom properties on the host page):
 *   --tapat-bg, --tapat-bg-soft       background colors
 *   --tapat-ink, --tapat-ink-soft     text colors
 *   --tapat-accent, --tapat-accent-2  brand accent colors
 *   --tapat-line                       border color
 *   --tapat-radius-button              button border-radius
 *   --tapat-radius-card                card border-radius
 *   --tapat-font-display               display font name (must be loaded externally)
 *   --tapat-font-body                  body font name
 * ────────────────────────────────────────────────────────────────────────────
 */

(function () {
  'use strict';

  // ── Configuration ────────────────────────────────────────────────────────
  // These are public credentials, safe to ship in the bundle.
  const SUPABASE_URL = 'https://aqskltkvqlhcqwortjio.supabase.co';
  const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImFxc2tsdGt2cWxoY3F3b3J0amlvIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzQ1NDM4NjksImV4cCI6MjA5MDExOTg2OX0.Tmv2Lxt9CalioG8m8bkbBTmGcpDB3WQ_SRSZwu7OQ5w';
  const STRIPE_PUB_KEY = 'pk_live_51THpLBBbIPdMDCKShRQvIdw8bEp9oeWthrAzvPU3uQtLETievwhoAMBf1cLxxcV63XVFG7UpLQ5NnpcmVfOtQD4l00hbvGeMOX';
  const TAPAT_FUNCTIONS = 'https://tapat.dev/.netlify/functions';
  const SIGN_IN_DEFAULT = 'https://tapat.dev';

  // ── Singleton SDK loaders ────────────────────────────────────────────────
  // Both Supabase and Stripe are loaded once, cached, and reused across all
  // <tapat-book> instances on the page.
  let supabaseClientPromise = null;
  let stripePromise = null;

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      if ([...document.scripts].some(s => s.src === src)) return resolve();
      const s = document.createElement('script');
      s.src = src;
      s.async = true;
      s.onload = () => resolve();
      s.onerror = () => reject(new Error(`Failed to load ${src}`));
      document.head.appendChild(s);
    });
  }

  async function getSupabase() {
    if (supabaseClientPromise) return supabaseClientPromise;
    supabaseClientPromise = (async () => {
      if (!window.supabase) {
        await loadScript('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2');
      }
      return window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
        auth: { persistSession: true, detectSessionInUrl: true },
      });
    })();
    return supabaseClientPromise;
  }

  async function getStripe() {
    if (stripePromise) return stripePromise;
    stripePromise = (async () => {
      if (!window.Stripe) {
        await loadScript('https://js.stripe.com/v3/');
      }
      return window.Stripe(STRIPE_PUB_KEY);
    })();
    return stripePromise;
  }

  // ── Utilities ────────────────────────────────────────────────────────────
  const fmtDate = d => new Date(d).toLocaleDateString('en-US',
    { month: 'short', day: 'numeric', year: 'numeric' });
  const fmtMoney = n => '$' + parseFloat(n || 0).toFixed(2);
  const tr4 = n => Math.trunc((n || 0) * 10000) / 10000;

  // ── Component CSS (scoped to Shadow DOM) ─────────────────────────────────
  const COMPONENT_CSS = `
    :host {
      /* Default tokens (host page can override via these CSS custom props) */
      --tapat-bg:        var(--tapat-bg-host, #FFFFFF);
      --tapat-bg-soft:   var(--tapat-bg-soft-host, #F8FAFC);
      --tapat-ink:       var(--tapat-ink-host, #0B1F33);
      --tapat-ink-soft:  var(--tapat-ink-soft-host, rgba(11, 31, 51, 0.62));
      --tapat-ink-faint: var(--tapat-ink-faint-host, rgba(11, 31, 51, 0.34));
      --tapat-accent:    var(--tapat-accent-host, #B08D4A);
      --tapat-accent-2:  var(--tapat-accent-2-host, #927539);
      --tapat-line:      var(--tapat-line-host, rgba(11, 31, 51, 0.10));
      --tapat-error:     #B14B3F;
      --tapat-radius-button: var(--tapat-radius-button-host, 14px);
      --tapat-radius-card:   var(--tapat-radius-card-host, 22px);
      --tapat-font-display:  var(--tapat-font-display-host, Georgia, 'Times New Roman', serif);
      --tapat-font-body:     var(--tapat-font-body-host, system-ui, -apple-system, sans-serif);

      display: block;
      box-sizing: border-box;
      font-family: var(--tapat-font-body);
      color: var(--tapat-ink);
      line-height: 1.6;
    }
    :host([theme="dark"]) {
      --tapat-bg-host:        #0B1F33;
      --tapat-bg-soft-host:   #142A47;
      --tapat-ink-host:       #F8FAFC;
      --tapat-ink-soft-host:  rgba(248, 250, 252, 0.62);
      --tapat-ink-faint-host: rgba(248, 250, 252, 0.34);
      --tapat-line-host:      rgba(248, 250, 252, 0.16);
    }

    *, *::before, *::after { box-sizing: border-box; }

    .root {
      background: var(--tapat-bg);
      border: 1px solid var(--tapat-line);
      border-radius: var(--tapat-radius-card);
      padding: 28px;
      width: 100%;
    }

    .display { font-family: var(--tapat-font-display); }
    .display em { font-style: italic; font-weight: 300; }

    .eyebrow {
      font-size: 11px;
      font-weight: 500;
      letter-spacing: 0.24em;
      text-transform: uppercase;
      color: var(--tapat-ink-soft);
    }

    /* Header — rate + tier */
    .head { margin-bottom: 24px; }
    .head-rate {
      font-family: var(--tapat-font-display);
      font-weight: 400;
      font-size: 32px;
      letter-spacing: -0.01em;
      color: var(--tapat-ink);
      margin-bottom: 4px;
      line-height: 1;
    }
    .head-rate-suffix {
      font-family: var(--tapat-font-body);
      font-size: 14px;
      font-weight: 400;
      color: var(--tapat-ink-soft);
      letter-spacing: 0;
    }
    .head-tier {
      font-size: 11px;
      font-weight: 500;
      letter-spacing: 0.2em;
      text-transform: uppercase;
      color: var(--tapat-ink-soft);
    }

    /* Date fields */
    .fields {
      border-top: 1px solid var(--tapat-line);
      border-bottom: 1px solid var(--tapat-line);
      margin-bottom: 20px;
    }
    .field { display: block; padding: 14px 0; border-bottom: 1px solid var(--tapat-line); }
    .field:last-child { border-bottom: 0; }
    .field-label {
      display: block;
      font-size: 11px; font-weight: 500;
      letter-spacing: 0.2em; text-transform: uppercase;
      color: var(--tapat-ink-soft);
      margin-bottom: 4px;
    }
    .field-input {
      width: 100%; padding: 4px 0;
      border: 0; background: transparent;
      font-family: var(--tapat-font-display);
      font-style: italic; font-weight: 400;
      font-size: 18px;
      color: var(--tapat-ink);
      outline: none;
      letter-spacing: 0;
    }
    select.field-input { cursor: pointer; appearance: none; -webkit-appearance: none; }

    /* Summary lines */
    .summary { display: none; margin: 12px 0 20px; }
    .summary.visible { display: block; }
    .summary-row {
      display: flex; justify-content: space-between; align-items: baseline;
      padding: 6px 0; font-size: 14px;
    }
    .summary-row span:first-child { color: var(--tapat-ink-soft); }
    .summary-row.total {
      border-top: 1px solid var(--tapat-line);
      margin-top: 10px; padding-top: 14px;
      font-family: var(--tapat-font-display);
      font-size: 22px; font-weight: 400;
    }
    .summary-row.total span:first-child { color: var(--tapat-ink); font-style: italic; }

    .benefits-line {
      font-size: 11px;
      letter-spacing: 0.2em;
      text-transform: uppercase;
      color: var(--tapat-accent);
      font-weight: 500;
      margin-top: 8px;
      text-align: center;
    }

    /* State / errors */
    .state {
      font-family: var(--tapat-font-display);
      font-style: italic; font-weight: 300;
      font-size: 15px;
      text-align: center;
      color: var(--tapat-ink-soft);
      padding: 14px 0;
      display: none;
    }
    .state.visible { display: block; }
    .state.error { color: var(--tapat-error); }

    /* Payment options */
    .payment-section { display: none; margin-top: 20px; padding-top: 20px; border-top: 1px solid var(--tapat-line); }
    .payment-section.visible { display: block; }
    .payment-options {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 8px;
      margin-bottom: 16px;
    }
    .pay-opt {
      padding: 16px;
      background: var(--tapat-bg);
      border: 1px solid var(--tapat-line);
      border-radius: var(--tapat-radius-button);
      cursor: pointer;
      text-align: left;
      font-family: var(--tapat-font-body);
      transition: border-color 220ms ease, background 220ms ease;
    }
    .pay-opt:hover { background: var(--tapat-bg-soft); }
    .pay-opt.active {
      border-color: var(--tapat-ink);
      background: var(--tapat-bg-soft);
    }
    .pay-opt-name {
      font-family: var(--tapat-font-display);
      font-weight: 400;
      font-size: 17px;
      color: var(--tapat-ink);
      margin-bottom: 2px;
      letter-spacing: -0.01em;
    }
    .pay-opt-detail {
      font-size: 12px;
      color: var(--tapat-ink-soft);
    }
    .pay-opt-balance {
      font-size: 10px;
      letter-spacing: 0.2em;
      text-transform: uppercase;
      color: var(--tapat-accent);
      font-weight: 500;
      margin-top: 6px;
    }
    .pay-opt[disabled] { opacity: 0.42; cursor: not-allowed; }
    .pay-opt[disabled] .pay-opt-balance { color: var(--tapat-error); }

    .pay-panel { display: none; }
    .pay-panel.visible { display: block; }
    .pay-panel p {
      font-size: 13px; color: var(--tapat-ink-soft);
      font-weight: 400; line-height: 1.6;
      margin: 8px 0;
    }
    .stripe-wrap {
      background: var(--tapat-bg-soft);
      border: 1px solid var(--tapat-line);
      padding: 12px 16px;
      border-radius: var(--tapat-radius-button);
      transition: border-color 200ms ease;
    }
    .stripe-wrap.focused { border-color: var(--tapat-accent); }
    .stripe-error {
      font-size: 12px;
      color: var(--tapat-error);
      margin-top: 6px;
      min-height: 16px;
    }

    /* CTA + status */
    .cta {
      width: 100%;
      padding: 16px;
      background: var(--tapat-ink);
      color: var(--tapat-bg);
      font-family: var(--tapat-font-body);
      font-size: 11px;
      font-weight: 600;
      letter-spacing: 0.28em;
      text-transform: uppercase;
      border-radius: var(--tapat-radius-button);
      cursor: pointer;
      transition: background 280ms ease;
      margin-top: 16px;
    }
    .cta:hover:not(:disabled) { background: var(--tapat-accent-2); }
    .cta:disabled { opacity: 0.4; cursor: not-allowed; }

    .status {
      margin-top: 12px;
      padding: 12px;
      font-size: 13px;
      font-style: italic;
      font-family: var(--tapat-font-display);
      font-weight: 400;
      text-align: center;
      display: none;
    }
    .status.visible { display: block; }
    .status.error { color: var(--tapat-error); }
    .status.info { color: var(--tapat-ink-soft); }

    /* Auth gate */
    .auth-gate {
      text-align: center;
      padding: 16px 0;
    }
    .auth-gate p {
      font-size: 14px;
      color: var(--tapat-ink-soft);
      margin-bottom: 16px;
      font-weight: 300;
    }
    .auth-gate a {
      display: inline-block;
      padding: 14px 28px;
      background: var(--tapat-ink);
      color: var(--tapat-bg);
      font-size: 11px;
      font-weight: 600;
      letter-spacing: 0.28em;
      text-transform: uppercase;
      border-radius: var(--tapat-radius-button);
      text-decoration: none;
    }

    /* Suggested windows */
    .windows {
      margin-top: 20px;
      padding-top: 20px;
      border-top: 1px solid var(--tapat-line);
      display: none;
    }
    .windows.visible { display: block; }
    .windows-label {
      font-size: 11px; font-weight: 500;
      letter-spacing: 0.2em; text-transform: uppercase;
      color: var(--tapat-ink-soft);
      margin-bottom: 12px;
    }
    .window {
      padding: 10px 0;
      border-bottom: 1px solid var(--tapat-line);
      display: flex;
      justify-content: space-between;
      align-items: center;
      cursor: pointer;
      transition: padding 200ms ease;
    }
    .window:last-child { border-bottom: 0; }
    .window:hover { padding-left: 4px; }
    .window-dates {
      font-family: var(--tapat-font-display);
      font-style: italic;
      font-size: 16px;
      color: var(--tapat-ink);
    }
    .window-nights {
      font-size: 11px;
      letter-spacing: 0.16em;
      text-transform: uppercase;
      color: var(--tapat-ink-soft);
    }
  `;

  // ── Component implementation ─────────────────────────────────────────────
  class TapatBook extends HTMLElement {
    static get observedAttributes() {
      return ['property-id', 'slug', 'check-in', 'check-out', 'theme', 'accent'];
    }

    constructor() {
      super();
      this.attachShadow({ mode: 'open' });
      this._state = {
        property: null,
        priceData: null,
        session: null,
        userBalance: { tpt: 0, usd: 0 },
        paymentMethod: 'wallet',
        paymentVisible: false,
        stripeElement: null,
      };
    }

    connectedCallback() {
      this._render();
      this._init().catch(err => {
        console.error('[tapat-book] init failed:', err);
        this._setState('error', err.message || 'Failed to load booking widget.');
      });
    }

    attributeChangedCallback(name, oldVal, newVal) {
      if (oldVal === newVal) return;
      // For most attribute changes, we'd reload property data. Leaving simple
      // re-init out of v1 — host pages set attrs once at mount.
    }

    // ── Rendering ──────────────────────────────────────────────────────────
    _render() {
      const compact = this.hasAttribute('compact');
      const accent = this.getAttribute('accent');

      // Bridge host-page CSS custom properties for tokens that can be
      // overridden externally. Hosts set --tapat-bg-host etc. on their own
      // root or on the element directly; we read them as defaults.
      const accentStyle = accent ? `--tapat-accent-host: ${accent};` : '';

      this.shadowRoot.innerHTML = `
        <style>${COMPONENT_CSS}</style>
        <div class="root" style="${accentStyle}">
          <div class="head">
            <div class="head-rate"><span data-rate>—</span><span class="head-rate-suffix"> / night</span></div>
            <div class="head-tier" data-tier>Loading…</div>
          </div>

          <div class="fields">
            <label class="field">
              <span class="field-label">Check in</span>
              <input type="date" class="field-input" data-input="check-in">
            </label>
            <label class="field">
              <span class="field-label">Check out</span>
              <input type="date" class="field-input" data-input="check-out">
            </label>
          </div>

          <div class="summary" data-summary></div>
          <div class="state" data-state></div>

          <button type="button" class="cta" data-cta disabled>Reserve</button>

          <div class="auth-gate" data-auth-gate style="display:none;">
            <p>Sign in to your T<span style="letter-spacing: 0.04em; font-weight: 600;">ΛPΛ</span>T account to reserve.</p>
            <a data-sign-in-link href="#">Sign in</a>
          </div>

          <div class="payment-section" data-payment-section>
            <div class="payment-options">
              <button type="button" class="pay-opt active" data-pay="wallet">
                <div class="pay-opt-name">T<span style="letter-spacing: 0.04em; font-weight: 700;">ΛPΛ</span>T Wallet</div>
                <div class="pay-opt-detail">Instant settlement</div>
                <div class="pay-opt-balance" data-wallet-balance>—</div>
              </button>
              <button type="button" class="pay-opt" data-pay="stripe">
                <div class="pay-opt-name">Card</div>
                <div class="pay-opt-detail">Visa, Mastercard, Amex</div>
                <div class="pay-opt-balance" style="opacity:0;">—</div>
              </button>
            </div>

            <div class="pay-panel visible" data-panel="wallet">
              <p>We'll debit the total from your T<span style="letter-spacing: 0.04em; font-weight: 700;">ΛPΛ</span>T balance instantly when you confirm.</p>
            </div>
            <div class="pay-panel" data-panel="stripe">
              <span class="field-label" style="margin-bottom: 6px; display: block;">Card details</span>
              <div class="stripe-wrap" data-stripe-wrap>
                <div data-stripe-mount></div>
              </div>
              <div class="stripe-error" data-stripe-error></div>
            </div>

            <button type="button" class="cta" data-confirm disabled>Confirm reservation</button>
            <div class="status" data-status></div>
          </div>

          <div class="windows" data-windows>
            <div class="windows-label">Or pick a suggested window</div>
            <div data-windows-list></div>
          </div>
        </div>
      `;

      // Cache element refs
      this._refs = {
        root: this.shadowRoot.querySelector('.root'),
        rate: this.shadowRoot.querySelector('[data-rate]'),
        tier: this.shadowRoot.querySelector('[data-tier]'),
        checkIn: this.shadowRoot.querySelector('[data-input="check-in"]'),
        checkOut: this.shadowRoot.querySelector('[data-input="check-out"]'),
        summary: this.shadowRoot.querySelector('[data-summary]'),
        state: this.shadowRoot.querySelector('[data-state]'),
        cta: this.shadowRoot.querySelector('[data-cta]'),
        authGate: this.shadowRoot.querySelector('[data-auth-gate]'),
        signInLink: this.shadowRoot.querySelector('[data-sign-in-link]'),
        paymentSection: this.shadowRoot.querySelector('[data-payment-section]'),
        payOpts: this.shadowRoot.querySelectorAll('[data-pay]'),
        walletBalance: this.shadowRoot.querySelector('[data-wallet-balance]'),
        panels: {
          wallet: this.shadowRoot.querySelector('[data-panel="wallet"]'),
          stripe: this.shadowRoot.querySelector('[data-panel="stripe"]'),
        },
        stripeWrap: this.shadowRoot.querySelector('[data-stripe-wrap]'),
        stripeMount: this.shadowRoot.querySelector('[data-stripe-mount]'),
        stripeError: this.shadowRoot.querySelector('[data-stripe-error]'),
        confirm: this.shadowRoot.querySelector('[data-confirm]'),
        status: this.shadowRoot.querySelector('[data-status]'),
        windows: this.shadowRoot.querySelector('[data-windows]'),
        windowsList: this.shadowRoot.querySelector('[data-windows-list]'),
      };

      // Wire events
      this._refs.checkIn.addEventListener('change', () => this._onDatesChange());
      this._refs.checkOut.addEventListener('change', () => this._onDatesChange());
      this._refs.cta.addEventListener('click', () => this._onCtaClick());
      this._refs.confirm.addEventListener('click', () => this._onConfirm());
      this._refs.payOpts.forEach(btn => {
        btn.addEventListener('click', () => {
          if (btn.hasAttribute('disabled')) return;
          this._selectPayment(btn.getAttribute('data-pay'));
        });
      });

      // Sign-in link
      const signInUrl = this.getAttribute('sign-in-url') || SIGN_IN_DEFAULT;
      this._refs.signInLink.href = `${signInUrl}?return=${encodeURIComponent(window.location.href)}`;
    }

    // ── Init: load property + auth + price (if dates given) ────────────────
    async _init() {
      this._sb = await getSupabase();

      // 1. Load property
      const propertyId = this.getAttribute('property-id');
      const slug = this.getAttribute('slug');
      let q = this._sb.from('travel_properties')
        .select('*, travel_brands(name, custom_domain)')
        .eq('is_active', true);
      if (propertyId) q = q.eq('id', propertyId);
      else if (slug) q = q.eq('slug', slug);
      else throw new Error('Provide either property-id or slug attribute');

      const { data: prop, error: propErr } = await q.single();
      if (propErr || !prop) throw new Error(propErr?.message || 'Property not found');
      this._state.property = prop;

      // Show base rate (5+ nights tier as the headline)
      const tier5 = prop.pricing_tiers?.[2];
      const fromRate = tier5 ? parseFloat(tier5.rate_usd) : 0;
      this._refs.rate.textContent = '$' + fromRate;
      this._refs.tier.textContent = '5+ night stay';

      this.dispatchEvent(new CustomEvent('tapat-booking-loaded', { detail: { property: prop } }));

      // 2. Auth (don't block — the wallet+stripe panel is gated by it later)
      const { data: { session } } = await this._sb.auth.getSession();
      this._state.session = session;

      // 3. Pre-fill dates from attributes
      const ci = this.getAttribute('check-in');
      const co = this.getAttribute('check-out');
      if (ci) this._refs.checkIn.value = ci;
      if (co) this._refs.checkOut.value = co;
      if (ci && co) await this._onDatesChange();

      // 4. Load suggested windows
      this._loadSuggestedWindows();
    }

    // ── Date change → price + availability check ───────────────────────────
    async _onDatesChange() {
      const checkIn = this._refs.checkIn.value;
      const checkOut = this._refs.checkOut.value;
      const { property } = this._state;
      if (!property) return;

      this._refs.summary.classList.remove('visible');
      this._refs.cta.disabled = true;
      this._hidePaymentSection();

      if (!checkIn || !checkOut) { this._setState(null); return; }
      if (checkOut <= checkIn) { this._setState('error', 'Check-out must be after check-in.'); return; }

      this._setState('info', 'Checking…');

      // Price
      const { data: priceData, error: priceErr } = await this._sb.rpc('fn_calculate_booking_price', {
        p_property_id: property.id, p_check_in: checkIn, p_check_out: checkOut,
      });
      if (priceErr) { this._setState('error', priceErr.message); return; }
      const price = priceData?.[0];
      if (!price) { this._setState('error', 'No pricing returned.'); return; }

      // Availability
      const { data: availData, error: availErr } = await this._sb.rpc('fn_check_specific_dates_available', {
        p_property_id: property.id, p_check_in: checkIn, p_check_out: checkOut,
      });
      if (availErr) { this._setState('error', availErr.message); return; }
      const avail = availData?.[0];
      if (!avail || !avail.available) {
        this._setState('error', avail?.reason || 'Those dates are not available.');
        return;
      }

      // OK — render summary, enable CTA
      this._state.priceData = price;
      this._setState(null);
      this._renderSummary(price);
      this._refs.cta.disabled = false;

      this.dispatchEvent(new CustomEvent('tapat-booking-priced',
        { detail: { price, available: true } }));
    }

    _renderSummary(price) {
      const total = parseFloat(price.total_usd);
      const rate = parseFloat(price.applicable_rate_usd);

      this._refs.summary.innerHTML = `
        <div class="summary-row">
          <span>${fmtMoney(rate)} × ${price.nights} nights</span>
          <span>${fmtMoney(total)}</span>
        </div>
        <div class="summary-row">
          <span>Service fees</span>
          <span style="font-style: italic; font-family: var(--tapat-font-display);">none</span>
        </div>
        <div class="summary-row total">
          <span>Total</span>
          <span>${fmtMoney(total)}</span>
        </div>
        <div class="benefits-line">Travel benefits included</div>
      `;
      this._refs.summary.classList.add('visible');

      this._refs.rate.textContent = '$' + rate;
      this._refs.tier.textContent = `${price.nights}-night stay`;
    }

    // ── CTA click → reveal payment section (or auth gate) ──────────────────
    async _onCtaClick() {
      // Refresh session in case user signed in elsewhere
      const { data: { session } } = await this._sb.auth.getSession();
      this._state.session = session;

      if (!session) {
        this._refs.authGate.style.display = 'block';
        this._refs.cta.style.display = 'none';
        return;
      }

      // Hide initial CTA, show payment section
      this._refs.cta.style.display = 'none';
      await this._showPaymentSection();
    }

    async _showPaymentSection() {
      // Load wallet balance
      const { data: u } = await this._sb.from('users')
        .select('available_balance_tpt, available_balance_usd')
        .eq('id', this._state.session.user.id).single();
      this._state.userBalance.tpt = parseFloat(u?.available_balance_tpt) || 0;
      this._state.userBalance.usd = parseFloat(u?.available_balance_usd) || 0;

      const total = parseFloat(this._state.priceData.total_usd);
      const sufficient = this._state.userBalance.usd >= total;
      const walletBtn = this.shadowRoot.querySelector('[data-pay="wallet"]');
      if (sufficient) {
        this._refs.walletBalance.textContent = `Balance ${fmtMoney(this._state.userBalance.usd)}`;
        walletBtn.removeAttribute('disabled');
      } else {
        this._refs.walletBalance.textContent = `Insufficient — ${fmtMoney(this._state.userBalance.usd)}`;
        walletBtn.setAttribute('disabled', '');
        this._selectPayment('stripe');
      }

      // Mount Stripe
      if (!this._state.stripeElement) {
        const stripe = await getStripe();
        const elements = stripe.elements({
          appearance: {
            theme: 'flat',
            variables: {
              fontFamily: getComputedStyle(this._refs.root).getPropertyValue('--tapat-font-body').trim() || 'sans-serif',
              fontSizeBase: '15px',
              colorText: getComputedStyle(this._refs.root).getPropertyValue('--tapat-ink').trim() || '#0B1F33',
              colorBackground: getComputedStyle(this._refs.root).getPropertyValue('--tapat-bg-soft').trim() || '#F8FAFC',
              colorPrimary: getComputedStyle(this._refs.root).getPropertyValue('--tapat-accent').trim() || '#B08D4A',
            },
          },
        });
        const card = elements.create('card', { hidePostalCode: false });
        card.mount(this._refs.stripeMount);
        card.on('focus', () => this._refs.stripeWrap.classList.add('focused'));
        card.on('blur', () => this._refs.stripeWrap.classList.remove('focused'));
        card.on('change', (e) => { this._refs.stripeError.textContent = e.error ? e.error.message : ''; });
        this._state.stripeElement = card;
        this._state.stripe = stripe;
      }

      this._refs.paymentSection.classList.add('visible');
      this._refs.confirm.disabled = false;
      this._state.paymentVisible = true;
    }

    _hidePaymentSection() {
      this._refs.paymentSection.classList.remove('visible');
      this._refs.cta.style.display = '';
      this._state.paymentVisible = false;
    }

    _selectPayment(method) {
      this._state.paymentMethod = method;
      this._refs.payOpts.forEach(b => b.classList.toggle('active', b.getAttribute('data-pay') === method));
      this._refs.panels.wallet.classList.toggle('visible', method === 'wallet');
      this._refs.panels.stripe.classList.toggle('visible', method === 'stripe');
    }

    // ── Confirm → call create-travel-booking ──────────────────────────────
    async _onConfirm() {
      const { property, priceData, paymentMethod, session } = this._state;
      if (!property || !priceData || !session) return;

      const btn = this._refs.confirm;
      btn.disabled = true;
      btn.textContent = 'Confirming…';
      this._setStatus('info', 'Reserving your stay…');

      try {
        const payload = {
          property_id: property.id,
          check_in: this._refs.checkIn.value,
          check_out: this._refs.checkOut.value,
          payment_method: paymentMethod,
        };

        if (paymentMethod === 'stripe') {
          this._setStatus('info', 'Securing card details…');
          const { paymentMethod: pm, error: pmErr } = await this._state.stripe.createPaymentMethod({
            type: 'card', card: this._state.stripeElement,
            billing_details: { email: session.user.email },
          });
          if (pmErr) throw new Error(pmErr.message);
          payload.payment_method_id = pm.id;
        }

        this._setStatus('info', 'Reserving…');
        const res = await fetch(`${TAPAT_FUNCTIONS}/create-travel-booking`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${session.access_token}`,
          },
          body: JSON.stringify(payload),
        });
        const result = await res.json();
        if (!res.ok) throw new Error(result.error || `Booking failed (${res.status})`);

        // Success
        this.dispatchEvent(new CustomEvent('tapat-booking-complete', {
          detail: {
            booking: result.booking,
            payment: result.payment,
            warning: result.warning || null,
          },
          bubbles: true,
          composed: true,
        }));

        const redirect = this.getAttribute('redirect-after');
        if (redirect) {
          const sep = redirect.includes('?') ? '&' : '?';
          window.location.href = `${redirect}${sep}booking=${result.booking.booking_id}`;
        } else {
          // Stay on page, show success state
          this._refs.paymentSection.style.display = 'none';
          this._refs.summary.style.display = 'none';
          this._refs.windows.style.display = 'none';
          this._setState('info', `Reserved. Confirmation #${result.booking.booking_id.slice(0, 8).toUpperCase()}`);
        }
      } catch (err) {
        console.error('[tapat-book] confirm failed:', err);
        btn.disabled = false;
        btn.textContent = 'Confirm reservation';
        this._setStatus('error', err.message || 'Something went wrong.');
        this.dispatchEvent(new CustomEvent('tapat-booking-error',
          { detail: { message: err.message } }));
      }
    }

    // ── Suggested windows ──────────────────────────────────────────────────
    async _loadSuggestedWindows() {
      const { property } = this._state;
      if (!property) return;
      const today = new Date().toISOString().slice(0, 10);
      const oneYear = new Date();
      oneYear.setFullYear(oneYear.getFullYear() + 1);

      const { data } = await this._sb.rpc('fn_search_available_windows', {
        p_property_id: property.id, p_brand_id: null,
        p_min_nights: 5, p_date_start: today, p_date_end: oneYear.toISOString().slice(0, 10),
      });
      if (!data || data.length === 0) return;

      const top3 = data.slice(0, 3);
      this._refs.windowsList.innerHTML = top3.map((w, i) => {
        const start = new Date(w.window_start).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
        return `
          <div class="window" data-window-idx="${i}">
            <span class="window-dates">From ${start}</span>
            <span class="window-nights">${w.window_nights} nights open</span>
          </div>
        `;
      }).join('');
      this._refs.windows.classList.add('visible');

      this._refs.windowsList.querySelectorAll('.window').forEach((el, idx) => {
        el.addEventListener('click', () => {
          const w = top3[idx];
          this._refs.checkIn.value = w.window_start;
          const co = new Date(w.window_start);
          co.setDate(co.getDate() + 5);
          this._refs.checkOut.value = co.toISOString().slice(0, 10);
          this._onDatesChange();
        });
      });
    }

    // ── Helpers ────────────────────────────────────────────────────────────
    _setState(level, msg) {
      const el = this._refs.state;
      if (!level || !msg) {
        el.classList.remove('visible', 'error', 'info');
        el.textContent = '';
        return;
      }
      el.textContent = msg;
      el.classList.remove('error', 'info');
      el.classList.add(level, 'visible');
    }

    _setStatus(level, msg) {
      const el = this._refs.status;
      if (!level || !msg) {
        el.classList.remove('visible', 'error', 'info');
        el.textContent = '';
        return;
      }
      el.textContent = msg;
      el.classList.remove('error', 'info');
      el.classList.add(level, 'visible');
    }
  }

  if (!customElements.get('tapat-book')) {
    customElements.define('tapat-book', TapatBook);
  }
})();
