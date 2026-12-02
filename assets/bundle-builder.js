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
 * - Cart UI refresh is theme-aware, without hard dependencies:
 *     Horizon (and themes using Shopify Standard Events): CartLinesUpdateEvent
 *     Dawn-family themes: <cart-drawer>/<cart-notification> renderContents()
 *     Any theme: a `bundle-builder:added` DOM event to hook into.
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

      // Lock the form before any await, so a double click can't submit twice.
      this.setLoading(true);

      const cartUi = this.getThemeCartUi();
      const standardEvents = await this.loadStandardEvents();
      const body = { items };

      // Ask Shopify to render the theme's cart sections in the same request,
      // so the drawer and counters refresh without a second round trip.
      const sectionIds = this.getCartSectionIds(cartUi);
      if (sectionIds.length) {
        body.sections = sectionIds;
        body.sections_url = window.location.pathname;
      }

      // Horizon listens for this event to open/refresh its cart drawer.
      let deferred = null;
      if (standardEvents && standardEvents.CartLinesUpdateEvent) {
        const { CartLinesUpdateEvent } = standardEvents;
        deferred = CartLinesUpdateEvent.createPromise();
        this.dispatchEvent(
          new CartLinesUpdateEvent({
            action: 'add',
            context: 'product',
            lines: items.map((item) => ({ merchandiseId: String(item.id), quantity: item.quantity })),
            promise: deferred.promise,
          })
        );
      }

      try {
        const added = await this.postJSON(this.config.cartAddUrl || '/cart/add.js', body);

        if (deferred) {
          const ajaxCart = await this.fetchCart();
          deferred.resolve({
            cart: standardEvents.CartLinesUpdateEvent.createCartFromAjaxResponse(ajaxCart),
            detail: {
              items: ajaxCart.items,
              source: 'bundle-builder',
              sourceId: this.dataset.sectionId || '',
              itemCount: items.length,
              sections: added.sections,
              didError: false,
            },
          });
        }

        this.onAdded(added, cartUi, bundleId, Boolean(deferred));
      } catch (error) {
        if (deferred) {
          deferred.reject(error);
          if (standardEvents.CartErrorEvent) {
            this.dispatchEvent(
              new standardEvents.CartErrorEvent({
                error: error.userMessage || this.t('error'),
                code: error.network ? 'SERVICE_UNAVAILABLE' : 'INVALID',
              })
            );
          }
        }
        this.setStatus(error.userMessage || this.t('error'), 'error');
      } finally {
        this.setLoading(false);
      }
    }

    /**
     * Shopify Standard Events, exposed by Horizon through its import map.
     * Resolves to null in themes that don't provide it.
     */
    async loadStandardEvents() {
      if (this.standardEvents !== undefined) return this.standardEvents;
      try {
        this.standardEvents = await import('@shopify/events');
      } catch (error) {
        this.standardEvents = null;
      }
      return this.standardEvents;
    }

    /** Section ids the theme's cart UI re-renders from (Horizon + Dawn). */
    getCartSectionIds(cartUi) {
      const ids = new Set();
      document.querySelectorAll('cart-items-component[data-section-id]').forEach((el) => ids.add(el.dataset.sectionId));
      if (cartUi) cartUi.getSectionsToRender().forEach((section) => ids.add(section.id));
      return Array.from(ids).filter(Boolean);
    }

    async fetchCart() {
      const response = await fetch(this.config.cartJsUrl || '/cart.js', { headers: { Accept: 'application/json' } });
      if (!response.ok) throw new Error(`Cart fetch failed (${response.status})`);
      return response.json();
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

    onAdded(cart, cartUi, bundleId, themeHandled = false) {
      document.dispatchEvent(
        new CustomEvent('bundle-builder:added', { bubbles: true, detail: { bundleId, cart } })
      );

      // Dawn-style pub/sub (if present) so cart counters refresh.
      if (typeof window.publish === 'function' && window.PUB_SUB_EVENTS) {
        window.publish(window.PUB_SUB_EVENTS.cartUpdate, { source: 'bundle-builder', cartData: cart });
      }

      // Redirect options: keep the form locked while the browser navigates away.
      const destinations = { checkout: this.config.checkoutUrl || '/checkout', cart: this.config.cartUrl || '/cart' };
      const destination = destinations[this.config.afterAdd];
      if (destination) {
        this.isRedirecting = true;
        this.setStatus(this.t(this.config.afterAdd === 'checkout' ? 'redirectCheckout' : 'redirectCart'), 'info');
        window.location.assign(destination);
        return;
      }

      // Stay on page: let the theme refresh its cart UI, then clear the
      // selection so the customer can start a new bundle straight away.
      let cartLink = true;
      if (themeHandled) {
        // Horizon already refreshed and opened its drawer from the Standard Event.
      } else if (cartUi && cart.sections) {
        try {
          const firstItem = (cart.items && cart.items[0]) || {};
          cartUi.classList.remove('is-empty');
          cartUi.renderContents({ ...firstItem, sections: cart.sections });
          cartLink = false;
        } catch (renderError) {
          // Theme API changed: fall back to the inline confirmation with a cart link.
        }
      }

      this.resetSelection();
      this.setStatus(this.t('added'), 'success', cartLink);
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
     * Back/forward cache: returning from checkout restores this page exactly as
     * it was when we navigated away (still "loading"). Unlock and reset it.
     */
    onPageShow(event) {
      if (!event.persisted || !this.isRedirecting) return;
      this.isRedirecting = false;
      this.setLoading(false);
      this.setStatus('');
      this.resetSelection();
    }

    /** Dawn-compatible <cart-drawer>/<cart-notification>, if the theme has one. */
    getThemeCartUi() {
      const ui = document.querySelector('cart-drawer') || document.querySelector('cart-notification');
      return ui && typeof ui.getSectionsToRender === 'function' && typeof ui.renderContents === 'function'
        ? ui
        : null;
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

    setStatus(message, type = 'info', withCartLink = false) {
      if (message) {
        this.statusEl.dataset.type = type;
      } else {
        delete this.statusEl.dataset.type;
      }
      this.statusEl.textContent = message;

      if (withCartLink) {
        const link = document.createElement('a');
        link.href = this.config.cartUrl || '/cart';
        link.className = 'bundle-builder__cart-link';
        link.textContent = this.t('viewCart');
        this.statusEl.append(' ', link);
      }
    }
  }

  customElements.define('bundle-builder', BundleBuilder);
}
