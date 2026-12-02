/**
 * <bundle-builder> custom element.
 *
 * - Customers choose one product (and variant) per group using native radios
 *   and selects, so keyboard and screen reader support comes for free.
 * - The total is recalculated in integer cents from data attributes rendered
 *   by Liquid (no extra network requests).
 * - All lines are added with ONE /cart/add.js request and share a
 *   `_bundle_id` property so they stay linked in cart, checkout and orders.
 * - Custom elements re-initialise automatically when the theme editor
 *   re-renders the section, so no shopify:section:load listeners are needed.
 * - After a successful add the customer is taken to the cart page, where
 *   any theme shows the bundle lines. A `bundle-builder:added` DOM event
 *   fires first so other scripts (analytics, upsells) can hook in.
 */
if (!customElements.get('bundle-builder')) {
  const REQUEST_TIMEOUT_MS = 15000;

  /**
   * Format cents using the shop's money format (e.g. "${{amount}}").
   * Mirrors Shopify's `money` filter for the common placeholders.
   *
   * @param {number} cents
   * @param {string} format
   * @returns {string}
   */
  const formatMoney = (cents, format) => {
    const template = (format || '${{amount}}').replace(/<[^>]*>/g, '');
    const placeholder = /\{\{\s*(\w+)\s*\}\}/;

    const withDelimiters = (value, precision, thousands = ',', decimal = '.') => {
      const [whole, fraction] = (value / 100).toFixed(precision).split('.');
      const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, thousands);
      return fraction ? `${grouped}${decimal}${fraction}` : grouped;
    };

    const match = template.match(placeholder);
    if (!match) return withDelimiters(cents, 2);

    const formatters = {
      amount: () => withDelimiters(cents, 2),
      amount_no_decimals: () => withDelimiters(cents, 0),
      amount_with_comma_separator: () => withDelimiters(cents, 2, '.', ','),
      amount_no_decimals_with_comma_separator: () => withDelimiters(cents, 0, '.', ','),
      amount_with_apostrophe_separator: () => withDelimiters(cents, 2, "'", '.'),
      amount_with_space_separator: () => withDelimiters(cents, 2, ' ', ','),
    };

    const formatter = formatters[match[1]] || formatters.amount;
    return template.replace(placeholder, formatter());
  };

  /** Collision-resistant ID shared by every line of one bundle. */
  const createBundleId = () =>
    window.crypto && typeof window.crypto.randomUUID === 'function'
      ? window.crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

  const toInt = (value) => {
    const n = Number.parseInt(value, 10);
    return Number.isFinite(n) ? n : 0;
  };

  class BundleBuilder extends HTMLElement {
    connectedCallback() {
      if (this.initialised) return;
      this.initialised = true;

      this.config = this.readConfig();
      this.form = this.querySelector('[data-bundle-form]');
      this.groups = Array.from(this.querySelectorAll('[data-bundle-group]'));
      this.slots = Array.from(this.querySelectorAll('[data-summary-slot]'));
      this.totalEl = this.querySelector('[data-bundle-total]');
      this.compareEl = this.querySelector('[data-bundle-compare]');
      this.progressEl = this.querySelector('[data-bundle-progress]');
      this.statusEl = this.querySelector('[data-bundle-status]');
      this.submitButton = this.querySelector('[data-bundle-submit]');
      this.submitLabel = this.querySelector('[data-submit-label]');
      this.spinner = this.querySelector('.bundle-builder__spinner');
      this.isSubmitting = false;

      if (!this.form || !this.groups.length) return;

      // JS takes over validation so we can show friendly, accessible errors.
      this.form.noValidate = true;

      this.onChange = this.onChange.bind(this);
      this.onSubmit = this.onSubmit.bind(this);
      this.onPageShow = this.onPageShow.bind(this);
      this.form.addEventListener('change', this.onChange);
      this.form.addEventListener('submit', this.onSubmit);
      window.addEventListener('pageshow', this.onPageShow);

      this.flagUnavailableGroups();

      // Browsers restore radio state on back/forward; sync the UI with it.
      this.groups.forEach((group) => {
        const checked = group.querySelector('input[type="radio"]:checked');
        if (checked) this.activateOption(group, checked);
      });
      this.render();
    }

    disconnectedCallback() {
      if (!this.form) return;
      this.form.removeEventListener('change', this.onChange);
      this.form.removeEventListener('submit', this.onSubmit);
      window.removeEventListener('pageshow', this.onPageShow);
      this.initialised = false;
    }

    readConfig() {
      const node = this.querySelector('[data-bundle-config]');
      try {
        return JSON.parse(node ? node.textContent : '{}');
      } catch (error) {
        return {};
      }
    }

    t(key, replacements = {}) {
      const strings = (this.config && this.config.strings) || {};
      return Object.entries(replacements).reduce(
        (text, [token, value]) => text.replace(`[${token}]`, value),
        strings[key] || ''
      );
    }

    /* ---------------------------------------------------------------- */
    /* Selection                                                        */
    /* ---------------------------------------------------------------- */

    onChange(event) {
      const { target } = event;
      const group = target.closest('[data-bundle-group]');
      if (!group) return;

      // A fresh choice makes any previous error/success message stale.
      if (this.statusEl.dataset.type !== 'blocked') this.setStatus('');

      if (target.matches('input[type="radio"]')) {
        this.activateOption(group, target);
        this.clearGroupError(group);
      } else if (target.matches('[data-variant-select]')) {
        this.applyVariant(target);
      }

      this.render();
    }

    /**
     * Show the variant picker for the chosen product only. Hidden selects are
     * also disabled so they are skipped by keyboard and form submission.
     */
    activateOption(group, radio) {
      const previous = group.querySelector('[data-variant-picker]:not([hidden])');
      if (previous) {
        previous.hidden = true;
        previous.querySelector('select').disabled = true;
      }

      const option = radio.closest('[data-bundle-option]');
      const picker = option && option.querySelector('[data-variant-picker]');
      if (picker) {
        const select = picker.querySelector('select');
        picker.hidden = false;
        select.disabled = false;
        this.applyVariant(select);
      }
    }

    /** Copy the selected variant's data onto the product radio. */
    applyVariant(select) {
      const option = select.closest('[data-bundle-option]');
      const radio = option.querySelector('input[type="radio"]');
      const selected = select.selectedOptions[0];
      if (!radio || !selected) return;

      radio.value = selected.value;
      radio.dataset.price = selected.dataset.price;
      radio.dataset.comparePrice = selected.dataset.comparePrice;
      radio.dataset.variantTitle = selected.dataset.title || '';

      // Keep the card's price in step with the chosen variant.
      const priceEl = option.querySelector('[data-option-price] > span:last-child');
      if (priceEl) priceEl.textContent = formatMoney(toInt(selected.dataset.price), this.config.moneyFormat);
      const compareEl = option.querySelector('[data-option-price] > s');
      if (compareEl) {
        const compare = toInt(selected.dataset.comparePrice);
        compareEl.hidden = compare <= toInt(selected.dataset.price);
        compareEl.textContent = formatMoney(compare, this.config.moneyFormat);
      }

      const stockEl = option.querySelector('[data-option-stock]');
      if (stockEl) {
        const lowStock = toInt(selected.dataset.lowStock);
        stockEl.textContent = lowStock > 0 ? this.t('lowStock', { count: lowStock }) : '';
        option.dataset.stock = lowStock > 0 ? 'low-stock' : 'in-stock';
      }
    }

    /** @returns {Array<HTMLInputElement|null>} One entry per group. */
    getSelections() {
      return this.groups.map((group) => group.querySelector('input[type="radio"]:checked:not(:disabled)'));
    }

    /** Write the summary. Only text nodes/attributes that change are touched. */
    render() {
      const selections = this.getSelections();
      const { moneyFormat } = this.config;
      let total = 0;
      let compareTotal = 0;
      let selectedCount = 0;

      selections.forEach((radio, index) => {
        const slotValue = this.slots[index] && this.slots[index].querySelector('[data-slot-value]');
        let text = this.t('notSelected');

        if (radio) {
          const price = toInt(radio.dataset.price);
          const compare = toInt(radio.dataset.comparePrice);
          total += price;
          compareTotal += Math.max(price, compare);
          selectedCount += 1;

          const variantTitle = radio.dataset.variantTitle;
          text = `${radio.dataset.productTitle}${variantTitle ? ` (${variantTitle})` : ''} - ${formatMoney(price, moneyFormat)}`;
        }

        if (slotValue && slotValue.textContent !== text) slotValue.textContent = text;
        if (this.slots[index]) this.slots[index].classList.toggle('is-selected', Boolean(radio));
      });

      this.totalEl.textContent = formatMoney(total, moneyFormat);

      if (this.compareEl) {
        const showCompare = selectedCount > 0 && compareTotal > total;
        this.compareEl.hidden = !showCompare;
        this.compareEl.textContent = showCompare ? formatMoney(compareTotal, moneyFormat) : '';
      }

      const complete = selectedCount === this.groups.length;
      this.progressEl.textContent = complete
        ? this.t('complete')
        : this.t('progress', { count: selectedCount, total: this.groups.length });

      // aria-disabled (not disabled) keeps the button focusable, so keyboard
      // and screen reader users can still discover why it is unavailable.
      this.submitButton.setAttribute('aria-disabled', String(!complete || this.isSubmitting));
    }

    /** Groups where every product is sold out make the bundle impossible. */
    flagUnavailableGroups() {
      this.groups.forEach((group) => {
        const hasAvailable = group.querySelector('input[type="radio"]:not(:disabled)');
        group.classList.toggle('is-unavailable', !hasAvailable);
        if (!hasAvailable) {
          this.showGroupError(group, this.t('groupSoldOut'));
          this.setStatus(this.t('groupSoldOut'), 'blocked');
        }
      });
    }

    showGroupError(group, message) {
      const error = group.querySelector('[data-group-error]');
      if (!error) return;
      if (message) error.textContent = message;
      error.hidden = false;
      group.setAttribute('aria-invalid', 'true');
    }

    clearGroupError(group) {
      const error = group.querySelector('[data-group-error]');
      if (error) error.hidden = true;
      group.removeAttribute('aria-invalid');
    }

    /* ---------------------------------------------------------------- */
    /* Submit                                                           */
    /* ---------------------------------------------------------------- */

    async onSubmit(event) {
      event.preventDefault();
      if (this.isSubmitting) return;

      const selections = this.getSelections();
      const missing = this.groups.filter((group, index) => !selections[index]);

      if (missing.length) {
        missing.forEach((group) => this.showGroupError(group));
        this.setStatus(this.t('incomplete'), 'error');
        const firstInput = missing[0].querySelector('input[type="radio"]:not(:disabled)');
        if (firstInput) firstInput.focus();
        return;
      }

      const bundleId = createBundleId();
      const size = selections.length;
      const items = selections.map((radio, index) => ({
        id: toInt(radio.value),
        quantity: 1,
        properties: {
          Bundle: this.config.bundleName,
          _bundle_id: bundleId,
          _bundle_position: `${index + 1}/${size}`,
        },
      }));

      // Lock the form before the request, so a double click can't submit twice.
      this.setLoading(true);

      try {
        const added = await this.postJSON(this.config.cartAddUrl || '/cart/add.js', { items });
        this.onAdded(added, bundleId);
      } catch (error) {
        this.setStatus(error.userMessage || this.t('error'), 'error');
      } finally {
        this.setLoading(false);
      }
    }

    /**
     * POST JSON with a timeout. Rejects with an Error carrying `userMessage`
     * (Shopify's own description for 4xx such as stock limits).
     */
    async postJSON(url, body) {
      const controller = 'AbortController' in window ? new AbortController() : null;
      const timer = controller ? window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS) : null;

      let response;
      try {
        response = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
          body: JSON.stringify(body),
          signal: controller ? controller.signal : undefined,
        });
      } catch (networkError) {
        const error = new Error('Network error');
        error.network = true;
        error.userMessage = this.t('network');
        throw error;
      } finally {
        if (timer) window.clearTimeout(timer);
      }

      let data = null;
      try {
        data = await response.json();
      } catch (parseError) {
        data = null;
      }

      if (!response.ok || !data || data.status) {
        const error = new Error(`Cart add failed (${response.status})`);
        error.userMessage = (data && (data.description || data.message)) || this.t('error');
        throw error;
      }

      return data;
    }

    /**
     * Success: announce the add, then go to the cart page. The form stays
     * locked while the browser navigates, so it can't be submitted twice.
     */
    onAdded(cart, bundleId) {
      document.dispatchEvent(
        new CustomEvent('bundle-builder:added', { bubbles: true, detail: { bundleId, cart } })
      );

      this.isRedirecting = true;
      this.setStatus(this.t('redirectCart'), 'info');
      window.location.assign(this.config.cartUrl || '/cart');
    }

    /**
     * Return every group to its initial state: no product chosen, variant
     * pickers back on their default variant (restoring card price and stock
     * text), and validation errors cleared. Sold-out group notices stay.
     */
    resetSelection() {
      this.groups.forEach((group) => {
        group.querySelectorAll('[data-variant-select]').forEach((select) => {
          const defaultOption = Array.from(select.options).find((option) => option.defaultSelected) || select.options[0];
          if (defaultOption) {
            select.value = defaultOption.value;
            this.applyVariant(select);
          }
          select.disabled = true;
          const picker = select.closest('[data-variant-picker]');
          if (picker) picker.hidden = true;
        });

        group.querySelectorAll('input[type="radio"]').forEach((radio) => {
          radio.checked = false;
        });

        if (!group.classList.contains('is-unavailable')) this.clearGroupError(group);
      });

      this.render();
    }

    /**
     * Back/forward cache: pressing Back on the cart page can restore this page
     * exactly as it was when we navigated away (still "loading"). Unlock and
     * reset it so a new bundle can be built.
     */
    onPageShow(event) {
      if (!event.persisted || !this.isRedirecting) return;
      this.isRedirecting = false;
      this.setLoading(false);
      this.setStatus('');
      this.resetSelection();
    }

    /* ---------------------------------------------------------------- */
    /* UI state                                                         */
    /* ---------------------------------------------------------------- */

    setLoading(isLoading) {
      if (!isLoading && this.isRedirecting) return; // Stay locked while navigating away.
      this.isSubmitting = isLoading;
      this.form.setAttribute('aria-busy', String(isLoading));
      this.submitButton.classList.toggle('is-loading', isLoading);
      if (this.spinner) this.spinner.hidden = !isLoading;
      if (isLoading) this.setStatus(this.t('adding'), 'info');
      this.render();
    }

    setStatus(message, type = 'info') {
      if (message) {
        this.statusEl.dataset.type = type;
      } else {
        delete this.statusEl.dataset.type;
      }
      this.statusEl.textContent = message;
    }
  }

  customElements.define('bundle-builder', BundleBuilder);
}
