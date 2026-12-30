// Trakex Home Controller (Daily Spends, Charts, Add/Edit Popup, Calendar Range, Tripex tab)
import {
  buildMonthStripKeys,
  createTransaction,
  deleteTransaction,
  fetchCreditCardCycles,
  fetchSnapshot,
  formatDisplayDate,
  formatINR,
  formatINRCompact,
  formatMonthShort,
  getMonthBoundsFromKey,
  getMonthKey,
  getOrCreateCategory,
  markCreditCardBillPaid,
  renderCategoryPie,
  renderCycleTrendBars,
  renderDailyBars,
  toISODate,
  updateTransaction
} from "./trakex.js?v=27";
import { fetchUserCards } from "./accounts.js?v=20";

const ADD_NEW_CAT_VALUE = "__ADD_NEW_CATEGORY__";

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function createTrakexController({ onOpenTripex, onResetTripex } = {}) {
  // Layout & Views
  const periodBar = document.getElementById("period-bar");
  const monthStrip = document.getElementById("month-strip");
  const btnOpenCalendar = document.getElementById("btn-open-calendar");
  const rangeIndicator = document.getElementById("range-indicator");
  const rangeIndicatorText = document.getElementById("range-indicator-text");
  const btnResetRange = document.getElementById("btn-reset-range");
  const txNotice = document.getElementById("tx-notice");

  const viewSpends = document.getElementById("view-spends");
  const viewCharts = document.getElementById("view-charts");
  const viewCc = document.getElementById("view-cc");
  const viewTripex = document.getElementById("view-tripex");

  const tabTrakex = document.getElementById("tab-trakex");
  const tabTripex = document.getElementById("tab-tripex");

  // Summary & Spends list
  const totalCreditEl = document.getElementById("total-credit");
  const totalDebitEl = document.getElementById("total-debit");
  const totalCcSpendsEl = document.getElementById("total-cc-spends");
  const btnOpenCcBills = document.getElementById("btn-open-cc-bills");
  const spendsCountEl = document.getElementById("spends-count");
  const spendsListEl = document.getElementById("spends-list");
  const btnAddTx = document.getElementById("btn-add-tx");

  // Dedicated CC Spends View (statement cycles, insights & add spend)
  const btnCcBack = document.getElementById("btn-cc-back");
  const ccViewSubtitle = document.getElementById("cc-view-subtitle");
  const ccModalNotice = document.getElementById("cc-view-notice");
  const ccCardsTabs = document.getElementById("cc-view-cards-strip");
  const ccUpcomingBanner = document.getElementById("cc-upcoming-banner");
  const ccSubSpends = document.getElementById("cc-sub-spends");
  const ccSubCharts = document.getElementById("cc-sub-charts");
  const ccCyclePanel = document.getElementById("cc-cycle-panel");
  const ccCycleSelect = document.getElementById("cc-cycle-select");
  const ccOverviewPair = document.getElementById("cc-overview-pair");
  const ccCycleSummary = document.getElementById("cc-cycle-summary");
  const ccCycleTxList = document.getElementById("cc-cycle-tx-list");
  const btnCcToggleCharts = document.getElementById("btn-cc-toggle-charts");
  const btnCcAddTx = document.getElementById("btn-cc-add-tx");
  const ccTrendBars = document.getElementById("cc-trend-bars");
  const ccInsightUnbilled = document.getElementById("cc-insight-unbilled");
  const ccInsightAvgTx = document.getElementById("cc-insight-avg-tx");
  const ccInsightTopCat = document.getElementById("cc-insight-top-cat");
  const ccChartCatPie = document.getElementById("cc-chart-cat-pie");
  const ccChartCatLegend = document.getElementById("cc-chart-cat-legend");
  const ccChartCardPie = document.getElementById("cc-chart-card-pie");
  const ccChartCardLegend = document.getElementById("cc-chart-card-legend");
  const btnOpenCharts = document.getElementById("btn-open-charts");
  const btnOpenSpends = document.getElementById("btn-open-spends");

  // Charts
  const pieWrap = document.getElementById("chart-pie");
  const pieLegend = document.getElementById("chart-pie-legend");
  const barsWrap = document.getElementById("chart-bars");
  const insightNet = document.getElementById("insight-net");
  const insightAvg = document.getElementById("insight-avg");
  const insightTop = document.getElementById("insight-top");
  const pieModeBtns = document.querySelectorAll("[data-pie-mode]");

  // Add/Edit Modal
  const modalTx = document.getElementById("modal-tx");
  const modalTxTitle = document.getElementById("modal-tx-title");
  const formTx = document.getElementById("form-tx");
  const txModalError = document.getElementById("tx-modal-error");
  const txDesc = document.getElementById("tx-desc");
  const txDate = document.getElementById("tx-date");
  const txCategory = document.getElementById("tx-category");
  const txAmount = document.getElementById("tx-amount");
  const txTypeHint = document.getElementById("tx-type-hint");
  const typeBtns = document.querySelectorAll("[data-tx-type]");
  const txPayCash = document.getElementById("tx-pay-cash");
  const txPayUpi = document.getElementById("tx-pay-upi");
  const txPayCard = document.getElementById("tx-pay-card");
  const txCardField = document.getElementById("tx-card-field");
  const txCardSelect = document.getElementById("tx-card");
  const btnDeleteTx = document.getElementById("btn-delete-tx");
  const btnSaveTx = document.getElementById("btn-save-tx");

  // Inline new category creator (auto-colored & deduplicated globally in DB)
  const newCatBox = document.getElementById("new-cat-box");
  const newCatName = document.getElementById("new-cat-name");
  const btnCancelCat = document.getElementById("btn-cancel-cat");
  const btnSaveCat = document.getElementById("btn-save-cat");

  // Calendar Range Modal
  const modalCalendar = document.getElementById("modal-calendar");
  const formCalendar = document.getElementById("form-calendar");
  const calError = document.getElementById("cal-error");
  const calStart = document.getElementById("cal-start");
  const calEnd = document.getElementById("cal-end");

  // State
  const currentMonthKey = getMonthKey(new Date());
  const defaultBounds = getMonthBoundsFromKey(currentMonthKey);

  let activeMonthKey = currentMonthKey;
  let customRange = false;
  let startDate = defaultBounds.startDate;
  let endDate = defaultBounds.endDate;

  let activeMainTab = "trakex"; // "trakex" | "tripex"
  let activeTrakexSub = "spends"; // "spends" | "charts" | "cc"
  let activeCcSub = "spends"; // "spends" | "charts"
  let pieMode = "debit";

  let snapshot = null;
  let categories = [];
  let transactions = [];
  let savedCards = [];
  let creditCardsSummary = [];
  let activeCcCardId = null;
  let ccCycles = [];
  let activeCcCycleIndex = 0;
  let pendingMarkPaidCycleEnd = null;
  let selectedTxId = null;
  let editingTxId = null;
  let pendingDeleteConfirm = false;
  let txType = "debit";
  let lastValidCatId = "";
  let isLoading = false;

  function showNotice(el, message, type = "info") {
    if (!message) {
      el.textContent = "";
      el.className = "notice";
      return;
    }
    el.textContent = message;
    el.className = `notice is-visible notice--${type}`;
  }

  function setTxType(nextType) {
    txType = nextType === "credit" ? "credit" : "debit";
    typeBtns.forEach((btn) => {
      const active = btn.dataset.txType === txType;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-pressed", String(active));
    });
    if (txType === "credit") {
      txTypeHint.textContent = "Income — money received";
      txTypeHint.className = "type-hint is-credit";
    } else {
      txTypeHint.textContent = "Expense — money spent";
      txTypeHint.className = "type-hint is-debit";
    }
  }

  function populateCategorySelect(selectedId = "") {
    const optionsHtml = categories
      .map(
        (c) =>
          `<option value="${escapeHtml(c.id)}">${escapeHtml(c.name)}</option>`
      )
      .join("");

    txCategory.innerHTML =
      optionsHtml +
      `<option value="${ADD_NEW_CAT_VALUE}">+ Add new category...</option>`;

    if (selectedId && categories.some((c) => c.id === selectedId)) {
      txCategory.value = selectedId;
      lastValidCatId = selectedId;
    } else if (categories.length > 0) {
      const fallback = categories.find((c) => c.name === "Food") || categories[0];
      txCategory.value = fallback.id;
      lastValidCatId = fallback.id;
    }
  }

  function enableDragScroll(el) {
    if (!el) return;
    let isDown = false;
    let startX = 0;
    let scrollLeft = 0;
    let moved = false;

    el.addEventListener("pointerdown", (e) => {
      if (e.pointerType !== "mouse" || e.button !== 0) return;
      isDown = true;
      moved = false;
      startX = e.clientX;
      scrollLeft = el.scrollLeft;
      el.classList.add("is-dragging");
    });

    window.addEventListener("pointermove", (e) => {
      if (!isDown) return;
      const dx = e.clientX - startX;
      if (Math.abs(dx) > 4) moved = true;
      el.scrollLeft = scrollLeft - dx;
    });

    const endDrag = () => {
      if (!isDown) return;
      isDown = false;
      el.classList.remove("is-dragging");
    };
    window.addEventListener("pointerup", endDrag);
    window.addEventListener("pointercancel", endDrag);

    // Suppress accidental click right after dragging horizontally
    el.addEventListener(
      "click",
      (e) => {
        if (moved) {
          e.preventDefault();
          e.stopPropagation();
          moved = false;
        }
      },
      true
    );
  }

  enableDragScroll(monthStrip);
  enableDragScroll(ccCardsTabs);

  function renderViews() {
    const isTripex = activeMainTab === "tripex";
    const isCc = !isTripex && activeTrakexSub === "cc";
    tabTrakex.classList.toggle("is-active", !isTripex);
    tabTripex.classList.toggle("is-active", isTripex);

    // Hide generic calendar bar on Tripex and dedicated CC Spends view
    periodBar.style.display = isTripex || isCc ? "none" : "flex";
    rangeIndicator.hidden = isTripex || isCc || !customRange;

    viewSpends.classList.toggle("is-active", !isTripex && activeTrakexSub === "spends");
    viewCharts.classList.toggle("is-active", !isTripex && activeTrakexSub === "charts");
    viewCc.classList.toggle("is-active", isCc);
    viewTripex.classList.toggle("is-active", isTripex);

    if (isCc) {
      ccSubSpends.classList.toggle("is-active", activeCcSub === "spends");
      ccSubCharts.classList.toggle("is-active", activeCcSub === "charts");
      btnCcToggleCharts.title = activeCcSub === "charts" ? "Back to CC Spends" : "CC Trends & Insights";
      btnCcToggleCharts.innerHTML =
        activeCcSub === "charts"
          ? `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="5" width="20" height="14" rx="2" /><path d="M2 10h20" /></svg>`
          : `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 17l6-6 4 4 8-8" /><path d="M14 7h7v7" /></svg>`;
    }

    if (!isTripex && activeTrakexSub === "charts" && snapshot) {
      renderCharts();
    }
    if (isCc && activeCcSub === "charts") {
      renderCcCharts();
    }
  }

  function renderMonthStrip() {
    const keys = buildMonthStripKeys(snapshot?.available_months || []);
    monthStrip.innerHTML = keys
      .map((mk) => {
        const { month, year } = formatMonthShort(mk);
        const isActive = !customRange && mk === activeMonthKey;
        return `
          <button
            type="button"
            class="month-pill ${isActive ? "is-active" : ""}"
            role="tab"
            aria-selected="${String(isActive)}"
            data-month-key="${mk}"
          >
            <span class="month-pill__m">${escapeHtml(month)}</span>
            <span class="month-pill__y">${escapeHtml(year)}</span>
          </button>
        `;
      })
      .join("");

    btnOpenCalendar.classList.toggle("is-active", customRange);
    if (customRange) {
      rangeIndicator.hidden = activeMainTab === "tripex";
      rangeIndicatorText.textContent =
        startDate === endDate
          ? formatDisplayDate(startDate)
          : `${formatDisplayDate(startDate)} — ${formatDisplayDate(endDate)}`;
    } else {
      rangeIndicator.hidden = true;
    }

    // Keep the active month scrolled neatly into view
    const activeEl = monthStrip.querySelector(".month-pill.is-active");
    if (activeEl) {
      activeEl.scrollIntoView({ behavior: "auto", inline: "center", block: "nearest" });
    }
  }

  function renderSpends() {
    const totals = snapshot?.totals || { credit: 0, debit: 0, count: 0, cc_spends: 0 };
    creditCardsSummary = snapshot?.credit_cards || [];
    totalCreditEl.textContent = formatINR(totals.credit);
    totalDebitEl.textContent = formatINR(totals.debit);
    totalCcSpendsEl.textContent = formatINR(totals.cc_spends || 0);
    spendsCountEl.textContent =
      transactions.length > 0 ? `(${transactions.length})` : "";

    // Ensure selected transaction still exists in current range
    if (selectedTxId && !transactions.some((t) => t.id === selectedTxId)) {
      selectedTxId = null;
    }

    if (transactions.length === 0) {
      spendsListEl.innerHTML = `
        <div class="spends-empty">
          <strong>No spends in this range</strong>
          <span>Tap <b>+</b> above to add your first Credit or Debit entry.</span>
        </div>
      `;
      return;
    }

    spendsListEl.innerHTML = transactions
      .map((t) => {
        const isCredit = t.type === "credit";
        const isSelected = t.id === selectedTxId;
        const sign = isCredit ? "+" : "−";
        const payLabel =
        t.payment_type === "card"
          ? t.card_name
            ? `Card (${t.card_name})`
            : "Card"
          : t.payment_type === "upi"
            ? "UPI"
            : t.payment_type === "cash"
              ? "Cash"
              : "";
      const metaTail = payLabel ? ` &middot; ${escapeHtml(payLabel)}` : "";
      const ccPill = t.is_credit_card ? `<span class="tx-cc-pill">CC</span>` : "";
      return `
          <button
            type="button"
            class="spend-card ${isSelected ? "is-selected" : ""}"
            data-tx-id="${escapeHtml(t.id)}"
            aria-pressed="${String(isSelected)}"
          >
            <div class="spend-card__left">
              <span class="spend-dot" style="background:${escapeHtml(t.category_color || "#64748b")}"></span>
              <div class="spend-card__info">
                <div class="spend-card__desc">${escapeHtml(t.description)}${ccPill}</div>
                <div class="spend-card__meta">${escapeHtml(t.category_name || "Misc")} &middot; ${escapeHtml(formatDisplayDate(t.spent_date))}${metaTail}</div>
              </div>
            </div>
            <span class="spend-card__amount ${isCredit ? "is-credit" : "is-debit"}">
              ${sign}${escapeHtml(formatINR(t.amount))}
            </span>
          </button>
        `;
      })
      .join("");
  }

  function renderCharts() {
    const byCategory = snapshot?.by_category || [];
    const dailySeries = snapshot?.daily_series || [];
    const totals = snapshot?.totals || { credit: 0, debit: 0, net: 0 };

    renderCategoryPie(pieWrap, pieLegend, byCategory, pieMode);
    renderDailyBars(barsWrap, dailySeries);

    const net = Number(totals.net || 0);
    insightNet.textContent = `${net >= 0 ? "+" : "−"}${formatINRCompact(Math.abs(net))}`;
    insightNet.style.color = net >= 0 ? "var(--color-credit)" : "var(--color-debit)";

    // Average debit ONLY across days that actually had a debit payment
    const activeDebitDays = dailySeries.filter((d) => Number(d.debit || 0) > 0).length;
    const avgDaily = activeDebitDays > 0 ? Number(totals.debit || 0) / activeDebitDays : 0;
    insightAvg.textContent = formatINRCompact(avgDaily);
    insightAvg.title =
      activeDebitDays > 0
        ? `Average across ${activeDebitDays} active spend day${activeDebitDays === 1 ? "" : "s"}`
        : "No debit payments in this range";

    const topDebit = [...byCategory]
      .filter((c) => Number(c.debit || 0) > 0)
      .sort((a, b) => Number(b.debit) - Number(a.debit))[0];
    insightTop.textContent = topDebit ? topDebit.category_name : "—";
  }

  async function refresh({ quiet = false } = {}) {
    if (isLoading) return;
    isLoading = true;
    if (!quiet) showNotice(txNotice, "");

    try {
      snapshot = await fetchSnapshot(startDate, endDate);
      categories = snapshot?.categories || [];
      transactions = snapshot?.transactions || [];
      renderMonthStrip();
      renderSpends();
      if (activeTrakexSub === "charts") {
        renderCharts();
      }
    } catch (err) {
      showNotice(txNotice, err?.message || "Failed to load transactions.", "error");
      spendsListEl.innerHTML = `<div class="spends-empty"><strong>Couldn't load data</strong><span>Check your connection and try again.</span></div>`;
    } finally {
      isLoading = false;
    }
  }

  function populateCardSelect(selectedCardId = "") {
    if (!savedCards.length) {
      txCardSelect.innerHTML = `<option value="">No saved cards — add one in My Account</option>`;
      return;
    }
    const placeholder = `<option value="" ${selectedCardId ? "" : "selected"} disabled>Select a saved card</option>`;
    const opts = savedCards
      .map((c) => {
        const typeLabel = c.card_type === "credit" ? "Credit" : "Debit";
        return `<option value="${escapeHtml(c.id)}" ${c.id === selectedCardId ? "selected" : ""}>${escapeHtml(c.card_name)} — ${escapeHtml(c.bank_name)} (${typeLabel})</option>`;
      })
      .join("");
    txCardSelect.innerHTML = placeholder + opts;
  }

  function getSelectedPaymentType() {
    if (txPayCard.checked) return "card";
    if (txPayUpi.checked) return "upi";
    return "cash";
  }

  function syncPaymentCardVisibility() {
    const isCard = txPayCard.checked;
    txCardField.hidden = !isCard;
    if (!isCard) {
      txCardSelect.value = "";
    }
  }

  async function refreshSavedCardsForModal(selectedCardId = "") {
    try {
      savedCards = await fetchUserCards();
    } catch {
      savedCards = [];
    }
    populateCardSelect(selectedCardId);
  }

  function openTxModal(txToEdit = null) {
    showNotice(txModalError, "");
    newCatBox.hidden = true;
    newCatName.value = "";
    pendingDeleteConfirm = false;
    btnDeleteTx.textContent = "Delete";

    if (txToEdit) {
      editingTxId = txToEdit.id;
      modalTxTitle.textContent = "Edit Entry";
      btnSaveTx.textContent = "Update";
      btnDeleteTx.hidden = false;
      txDesc.value = txToEdit.description;
      txDate.value = txToEdit.spent_date;
      txAmount.value = Number(txToEdit.amount).toFixed(2);
      setTxType(txToEdit.type);
      populateCategorySelect(txToEdit.category_id);
      const pt = txToEdit.payment_type || "cash";
      txPayCash.checked = pt === "cash";
      txPayUpi.checked = pt === "upi";
      txPayCard.checked = pt === "card";
      populateCardSelect(txToEdit.card_id || "");
      syncPaymentCardVisibility();
      refreshSavedCardsForModal(txToEdit.card_id || "");
    } else {
      editingTxId = null;
      modalTxTitle.textContent = "Add New";
      btnSaveTx.textContent = "Save";
      btnDeleteTx.hidden = true;
      txDesc.value = "";
      txDate.value = toISODate(new Date());
      txAmount.value = "";
      setTxType("debit");
      populateCategorySelect();
      txPayCash.checked = true;
      txPayUpi.checked = false;
      txPayCard.checked = false;
      populateCardSelect("");
      syncPaymentCardVisibility();
      refreshSavedCardsForModal("");
    }

    modalTx.hidden = false;
    txDesc.focus();
  }

  function closeTxModal() {
    modalTx.hidden = true;
    newCatBox.hidden = true;
    editingTxId = null;
    pendingDeleteConfirm = false;
    btnDeleteTx.textContent = "Delete";
  }

  function openCalendarModal() {
    showNotice(calError, "");
    calStart.value = startDate;
    calEnd.value = endDate;
    modalCalendar.hidden = false;
  }

  /* ------------------------------------------------------------------------
     Event Wiring
     ------------------------------------------------------------------------ */
  tabTrakex.addEventListener("click", () => {
    activeMainTab = "trakex";
    renderViews();
  });

  tabTripex.addEventListener("click", () => {
    activeMainTab = "tripex";
    renderViews();
    onOpenTripex?.();
  });

  btnOpenCharts.addEventListener("click", () => {
    activeTrakexSub = "charts";
    renderViews();
  });

  btnOpenSpends.addEventListener("click", () => {
    activeTrakexSub = "spends";
    renderViews();
  });

  pieModeBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      pieMode = btn.dataset.pieMode;
      pieModeBtns.forEach((b) => b.classList.toggle("is-active", b === btn));
      if (snapshot) renderCharts();
    });
  });

  monthStrip.addEventListener("click", (e) => {
    const pill = e.target.closest("[data-month-key]");
    if (!pill) return;
    activeMonthKey = pill.dataset.monthKey;
    customRange = false;
    const bounds = getMonthBoundsFromKey(activeMonthKey);
    startDate = bounds.startDate;
    endDate = bounds.endDate;
    selectedTxId = null;
    refresh();
  });

  btnOpenCalendar.addEventListener("click", openCalendarModal);

  btnResetRange.addEventListener("click", () => {
    customRange = false;
    activeMonthKey = currentMonthKey;
    const bounds = getMonthBoundsFromKey(currentMonthKey);
    startDate = bounds.startDate;
    endDate = bounds.endDate;
    selectedTxId = null;
    refresh();
  });

  // Calendar Presets
  modalCalendar.querySelectorAll("[data-range-preset]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const today = new Date();
      const preset = btn.dataset.rangePreset;
      if (preset === "today") {
        calStart.value = toISODate(today);
        calEnd.value = toISODate(today);
      } else if (preset === "7d") {
        const s = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 6);
        calStart.value = toISODate(s);
        calEnd.value = toISODate(today);
      } else if (preset === "month") {
        const b = getMonthBoundsFromKey(getMonthKey(today));
        calStart.value = b.startDate;
        calEnd.value = b.endDate;
      } else if (preset === "last-month") {
        const prev = new Date(today.getFullYear(), today.getMonth() - 1, 1);
        const b = getMonthBoundsFromKey(getMonthKey(prev));
        calStart.value = b.startDate;
        calEnd.value = b.endDate;
      } else if (preset === "all") {
        calStart.value = "2020-01-01";
        calEnd.value = toISODate(new Date(today.getFullYear(), today.getMonth() + 1, 0));
      }
    });
  });

  formCalendar.addEventListener("submit", (e) => {
    e.preventDefault();
    showNotice(calError, "");
    const s = calStart.value;
    const en = calEnd.value;
    if (!s || !en || s > en) {
      showNotice(calError, "Start date must be on or before end date.", "error");
      return;
    }
    startDate = s;
    endDate = en;
    customRange = true;
    selectedTxId = null;
    modalCalendar.hidden = true;
    refresh();
  });

  // Spend Card selection + reliable Double-Click / Double-Tap to Edit
  // (Updates .is-selected in place instead of replacing innerHTML so native
  // dblclick and rapid mobile taps both fire on the same DOM element.)
  let lastTxTapId = null;
  let lastTxTapAt = 0;

  spendsListEl.addEventListener("click", (e) => {
    const card = e.target.closest("[data-tx-id]");
    if (!card) return;
    const id = card.dataset.txId;
    const now = Date.now();

    if (lastTxTapId === id && now - lastTxTapAt < 400) {
      lastTxTapId = null;
      lastTxTapAt = 0;
      const tx = transactions.find((t) => t.id === id);
      if (tx) {
        selectedTxId = tx.id;
        openTxModal(tx);
      }
      return;
    }

    lastTxTapId = id;
    lastTxTapAt = now;
    selectedTxId = selectedTxId === id ? null : id;
    spendsListEl.querySelectorAll("[data-tx-id]").forEach((el) => {
      const isSel = el.dataset.txId === selectedTxId;
      el.classList.toggle("is-selected", isSel);
      el.setAttribute("aria-pressed", String(isSel));
    });
  });

  spendsListEl.addEventListener("dblclick", (e) => {
    const card = e.target.closest("[data-tx-id]");
    if (!card) return;
    lastTxTapId = null;
    lastTxTapAt = 0;
    const tx = transactions.find((t) => t.id === card.dataset.txId);
    if (tx) {
      selectedTxId = tx.id;
      openTxModal(tx);
    }
  });

  btnAddTx.addEventListener("click", () => openTxModal(null));

  // Type toggle (- Debit / + Credit) & Payment Type radios
  typeBtns.forEach((btn) => {
    btn.addEventListener("click", () => setTxType(btn.dataset.txType));
  });
  [txPayCash, txPayUpi, txPayCard].forEach((radio) => {
    radio.addEventListener("change", syncPaymentCardVisibility);
  });

  // Category dropdown -> inline Add New category
  txCategory.addEventListener("change", () => {
    if (txCategory.value === ADD_NEW_CAT_VALUE) {
      newCatBox.hidden = false;
      newCatName.focus();
    } else {
      lastValidCatId = txCategory.value;
      newCatBox.hidden = true;
    }
  });

  btnCancelCat.addEventListener("click", () => {
    newCatBox.hidden = true;
    newCatName.value = "";
    txCategory.value = lastValidCatId;
  });

  btnSaveCat.addEventListener("click", async () => {
    const name = newCatName.value.trim();
    if (!name) {
      showNotice(txModalError, "Enter a name for the new category.", "error");
      newCatName.focus();
      return;
    }
    showNotice(txModalError, "");
    btnSaveCat.disabled = true;
    btnSaveCat.textContent = "Adding...";
    try {
      const cat = await getOrCreateCategory(name);
      if (!categories.some((c) => c.id === cat.id)) {
        categories.push(cat);
      }
      populateCategorySelect(cat.id);
      newCatBox.hidden = true;
      newCatName.value = "";
    } catch (err) {
      showNotice(txModalError, err?.message || "Could not add category.", "error");
    } finally {
      btnSaveCat.disabled = false;
      btnSaveCat.textContent = "Add category";
    }
  });

  // Save Add / Edit Transaction
  formTx.addEventListener("submit", async (e) => {
    e.preventDefault();
    showNotice(txModalError, "");

    const description = txDesc.value.trim();
    const spent_date = txDate.value;
    const category_id = txCategory.value;
    const amount = Number(txAmount.value);
    const payment_type = getSelectedPaymentType();
    const card_id = payment_type === "card" ? txCardSelect.value || null : null;

    if (!description) {
      showNotice(txModalError, "Please enter a description.", "error");
      return;
    }
    if (!spent_date) {
      showNotice(txModalError, "Please pick a date.", "error");
      return;
    }
    if (category_id === ADD_NEW_CAT_VALUE) {
      showNotice(txModalError, "Save or cancel the new category first.", "error");
      return;
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      showNotice(txModalError, "Enter an amount greater than 0.", "error");
      return;
    }
    if (payment_type === "card" && savedCards.length > 0 && !card_id) {
      showNotice(txModalError, "Please select a saved card.", "error");
      txCardSelect.focus();
      return;
    }

    btnSaveTx.disabled = true;
    const prevLabel = editingTxId ? "Update" : "Save";
    btnSaveTx.textContent = "Saving...";
    try {
      if (editingTxId) {
        await updateTransaction(editingTxId, {
          description,
          category_id,
          type: txType,
          amount,
          spent_date,
          payment_type,
          card_id
        });
      } else {
        await createTransaction({
          description,
          category_id,
          type: txType,
          amount,
          spent_date,
          payment_type,
          card_id
        });
        // If user added an entry in a different month than currently viewed, jump cleanly to that month
        const txMonthKey = spent_date.slice(0, 7);
        if (!customRange && txMonthKey !== activeMonthKey) {
          activeMonthKey = txMonthKey;
          const b = getMonthBoundsFromKey(txMonthKey);
          startDate = b.startDate;
          endDate = b.endDate;
        }
      }
      closeTxModal();
      await refresh({ quiet: true });
      if (activeTrakexSub === "cc" && activeCcCardId) {
        await loadCyclesForCard(activeCcCardId);
      }
    } catch (err) {
      showNotice(txModalError, err?.message || "Could not save transaction.", "error");
    } finally {
      btnSaveTx.disabled = false;
      btnSaveTx.textContent = prevLabel;
    }
  });

  // Delete Transaction (2-click safety confirm inside Edit modal)
  btnDeleteTx.addEventListener("click", async () => {
    if (!editingTxId) return;
    if (!pendingDeleteConfirm) {
      pendingDeleteConfirm = true;
      btnDeleteTx.textContent = "Confirm?";
      return;
    }
    btnDeleteTx.disabled = true;
    btnDeleteTx.textContent = "Deleting...";
    try {
      await deleteTransaction(editingTxId);
      selectedTxId = null;
      closeTxModal();
      await refresh({ quiet: true });
      if (activeTrakexSub === "cc" && activeCcCardId) {
        await loadCyclesForCard(activeCcCardId);
      }
    } catch (err) {
      showNotice(txModalError, err?.message || "Could not delete entry.", "error");
      pendingDeleteConfirm = false;
      btnDeleteTx.textContent = "Delete";
    } finally {
      btnDeleteTx.disabled = false;
    }
  });

  /* ------------------------------------------------------------------------
     Dedicated Credit Card Spends View (Statement Cycles, Insights & Add Spend)
     ------------------------------------------------------------------------ */
  function daysFromToday(isoDate) {
    if (!isoDate) return null;
    const today = new Date();
    const todayUTC = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
    const [y, m, d] = isoDate.split("-").map(Number);
    const targetUTC = Date.UTC(y, m - 1, d);
    return Math.round((targetUTC - todayUTC) / 86400000);
  }

  function formatCycleLabel(cycle) {
    const startLbl = formatDisplayDate(cycle.cycle_start).replace(/\s+\d{4}$/, "");
    const endLbl = formatDisplayDate(cycle.cycle_end);
    const status = cycle.is_paid
      ? " (Paid)"
      : cycle.is_current
        ? " (Current)"
        : Number(cycle.net_amount || 0) > 0
          ? " (Unpaid)"
          : "";
    return `${startLbl} – ${endLbl}${status}`;
  }

  function renderUpcomingBillBanner() {
    if (!creditCardsSummary.length) {
      ccUpcomingBanner.hidden = true;
      return;
    }

    const candidates = [];
    for (const c of creditCardsSummary) {
      if (!c.prev_is_paid && Number(c.prev_bill_amount || 0) > 0 && c.prev_due_date) {
        candidates.push({
          cardName: c.card_name,
          amount: Number(c.prev_bill_amount),
          dueDate: c.prev_due_date,
          kind: "Unpaid Bill"
        });
      } else if (Number(c.current_amount || 0) > 0 && c.due_date) {
        candidates.push({
          cardName: c.card_name,
          amount: Number(c.current_amount),
          dueDate: c.due_date,
          kind: "Next Est. Bill"
        });
      }
    }

    ccUpcomingBanner.hidden = false;
    if (!candidates.length) {
      ccUpcomingBanner.className = "cc-upcoming-banner is-clear";
      ccUpcomingBanner.innerHTML = `
        <div class="cc-upcoming-info">
          <p class="cc-upcoming-title">All credit card bills are clear</p>
          <p class="cc-upcoming-sub">No upcoming due balance right now</p>
        </div>
        <span class="cc-upcoming-amt">₹0.00</span>
      `;
      return;
    }

    candidates.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
    const next = candidates[0];
    const diff = daysFromToday(next.dueDate);
    const isOverdue = next.kind === "Unpaid Bill" && diff < 0;
    const dueText =
      diff < 0
        ? `Overdue by ${Math.abs(diff)}d`
        : diff === 0
          ? "Due today"
          : `Due in ${diff} day${diff === 1 ? "" : "s"}`;

    ccUpcomingBanner.className = `cc-upcoming-banner${isOverdue ? " is-overdue" : ""}`;
    ccUpcomingBanner.innerHTML = `
      <div class="cc-upcoming-info">
        <p class="cc-upcoming-title">${escapeHtml(next.kind)} &middot; ${escapeHtml(next.cardName)}</p>
        <p class="cc-upcoming-sub">Due ${escapeHtml(formatDisplayDate(next.dueDate))}</p>
      </div>
      <div class="cc-upcoming-amt">
        ${escapeHtml(formatINR(next.amount))}
        <span class="cc-upcoming-days">${escapeHtml(dueText)}</span>
      </div>
    `;
  }

  function renderCcCardTabs() {
    if (!creditCardsSummary.length) {
      ccCardsTabs.innerHTML = `<div class="cards-empty" style="width:100%">No credit cards saved yet. Add a Credit Card in <strong>My Account</strong> to track statement cycles.</div>`;
      ccCyclePanel.hidden = true;
      ccViewSubtitle.textContent = "Add a credit card to start";
      return;
    }

    ccCardsTabs.innerHTML = creditCardsSummary
      .map((card) => {
        const active = card.card_id === activeCcCardId;
        return `
          <button type="button" class="cc-card-tab ${active ? "is-active" : ""}" data-cc-card-id="${escapeHtml(card.card_id)}">
            <span class="cc-card-tab__name">${escapeHtml(card.card_name)}</span>
            <span class="cc-card-tab__meta">${escapeHtml(formatINRCompact(card.current_amount || 0))} &middot; Stmt ${card.statement_day}</span>
          </button>
        `;
      })
      .join("");
  }

  function renderCcCharts() {
    const cycle = ccCycles[activeCcCycleIndex];
    const txs = cycle?.transactions || [];
    const debitTxs = txs.filter((t) => t.type === "debit");

    // 1. Cycle-over-cycle trend bars (oldest -> newest)
    const trendItems = [...ccCycles].reverse().map((c) => {
      const [y, m] = c.cycle_end.split("-").map(Number);
      const shortM = new Date(y, m - 1, 1).toLocaleString("en-US", { month: "short" });
      return {
        label: shortM,
        fullLabel: `${formatDisplayDate(c.cycle_start)} – ${formatDisplayDate(c.cycle_end)}`,
        value: Number(c.net_amount || 0),
        isCurrent: Boolean(c.is_current),
        isPaid: Boolean(c.is_paid)
      };
    });
    renderCycleTrendBars(ccTrendBars, trendItems);

    // 2. Insights
    const totalUnbilled = Number(snapshot?.totals?.cc_unbilled_total || 0);
    ccInsightUnbilled.textContent = formatINRCompact(totalUnbilled);
    const totalDebit = debitTxs.reduce((s, t) => s + Number(t.amount || 0), 0);
    const avgTx = debitTxs.length ? totalDebit / debitTxs.length : 0;
    ccInsightAvgTx.textContent = formatINRCompact(avgTx);

    // 3. Category Breakdown Donut (this card cycle)
    const catMap = new Map();
    for (const t of debitTxs) {
      const key = t.category_name || "Misc";
      const prev = catMap.get(key) || { category_name: key, category_color: t.category_color || "#64748b", debit: 0, credit: 0, tx_count: 0 };
      prev.debit += Number(t.amount || 0);
      prev.tx_count += 1;
      catMap.set(key, prev);
    }
    const byCat = Array.from(catMap.values()).sort((a, b) => b.debit - a.debit);
    ccInsightTopCat.textContent = byCat[0]?.category_name || "—";
    renderCategoryPie(ccChartCatPie, ccChartCatLegend, byCat, "cc");

    // 4. Card Breakdown Donut (current cycles across all cards)
    const cardPalette = ["#e59a24", "#0f5c63", "#6d28d9", "#be123c", "#0284c7", "#059669"];
    const byCard = creditCardsSummary.map((c, idx) => ({
      category_name: c.card_name,
      category_color: cardPalette[idx % cardPalette.length],
      debit: Number(c.current_amount || 0),
      credit: 0,
      tx_count: 1
    }));
    renderCategoryPie(ccChartCardPie, ccChartCardLegend, byCard, "cc");
  }

  function renderCcOverviewPair() {
    const curr = ccCycles.find((c) => c.is_current) || ccCycles[0];
    const prev = ccCycles.find((c) => !c.is_current) || null;
    if (!curr) {
      ccOverviewPair.hidden = true;
      ccOverviewPair.innerHTML = "";
      return;
    }

    const fmtShort = (iso) => formatDisplayDate(iso).replace(/\s+\d{4}$/, "");
    const currIdx = ccCycles.indexOf(curr);
    const prevIdx = prev ? ccCycles.indexOf(prev) : -1;

    const currHtml = `
      <div class="cc-ov-card ${activeCcCycleIndex === currIdx ? "is-active" : ""}" data-ov-cycle-idx="${currIdx}" role="button" tabindex="0">
        <div class="cc-ov-head">
          <span class="cc-ov-label">Current</span>
          <span class="cc-status-pill cc-status-pill--current">Open</span>
        </div>
        <p class="cc-ov-amount">${escapeHtml(formatINR(curr.net_amount || 0))}</p>
        <p class="cc-ov-dates">${escapeHtml(fmtShort(curr.cycle_start))} – ${escapeHtml(formatDisplayDate(curr.cycle_end))}</p>
      </div>
    `;

    let prevHtml = `
      <div class="cc-ov-card">
        <div class="cc-ov-head"><span class="cc-ov-label">Previous</span></div>
        <p class="cc-ov-dates">No previous cycle yet</p>
      </div>
    `;
    if (prev) {
      const prevNet = Number(prev.net_amount || 0);
      const prevDisplay = prev.is_paid && prev.paid_amount != null ? Number(prev.paid_amount) : prevNet;
      const prevPill = prev.is_paid
        ? `<span class="cc-status-pill cc-status-pill--paid">Paid</span>`
        : prevNet > 0
          ? `<span class="cc-status-pill cc-status-pill--unpaid">Unpaid</span>`
          : `<span class="cc-status-pill cc-status-pill--paid">Zero</span>`;
      const canPayPrev = prev.is_closed && !prev.is_paid && prevNet > 0;
      const isConfirming = pendingMarkPaidCycleEnd === prev.cycle_end;
      prevHtml = `
        <div class="cc-ov-card ${activeCcCycleIndex === prevIdx ? "is-active" : ""}" data-ov-cycle-idx="${prevIdx}" role="button" tabindex="0">
          <div class="cc-ov-head">
            <span class="cc-ov-label">Previous</span>
            ${prevPill}
          </div>
          <p class="cc-ov-amount">${escapeHtml(formatINR(prevDisplay))}</p>
          <p class="cc-ov-dates">${escapeHtml(fmtShort(prev.cycle_start))} – ${escapeHtml(formatDisplayDate(prev.cycle_end))}</p>
          ${
            canPayPrev
              ? `<button type="button" class="cc-ov-pay-btn" data-ov-mark-paid="${escapeHtml(prev.cycle_end)}">${
                  isConfirming ? "Confirm Paid?" : "Mark as Paid"
                }</button>`
              : ""
          }
        </div>
      `;
    }

    ccOverviewPair.hidden = false;
    ccOverviewPair.innerHTML = currHtml + prevHtml;
  }

  function renderSelectedCcCycle() {
    renderCcOverviewPair();
    const cycle = ccCycles[activeCcCycleIndex];
    if (!cycle) {
      ccCyclePanel.hidden = true;
      return;
    }
    ccCyclePanel.hidden = false;

    const net = Number(cycle.net_amount || 0);
    const displayAmt = cycle.is_paid && cycle.paid_amount != null ? Number(cycle.paid_amount) : net;
    let statusHtml = "";
    if (cycle.is_paid) {
      statusHtml = `<span class="cc-status-pill cc-status-pill--paid">Paid</span>`;
    } else if (cycle.is_current) {
      statusHtml = `<span class="cc-status-pill cc-status-pill--current">Current Cycle</span>`;
    } else if (net > 0) {
      statusHtml = `<span class="cc-status-pill cc-status-pill--unpaid">Unpaid</span>`;
    } else {
      statusHtml = `<span class="cc-status-pill cc-status-pill--paid">Zero Bill</span>`;
    }

    const canMarkPaid = !cycle.is_current && cycle.is_closed && !cycle.is_paid && net > 0;
    const isConfirming = pendingMarkPaidCycleEnd === cycle.cycle_end;
    const paidLine = cycle.is_paid && cycle.paid_date
      ? `<p class="cc-cycle-dates">Paid on <strong>${escapeHtml(formatDisplayDate(cycle.paid_date))}</strong> via UPI (counted in Expense)</p>`
      : "";

    ccCycleSummary.innerHTML = `
      <div class="cc-cycle-top">
        <p class="cc-cycle-heading">${escapeHtml(formatDisplayDate(cycle.cycle_start))} – ${escapeHtml(formatDisplayDate(cycle.cycle_end))}</p>
        ${statusHtml}
      </div>
      <div class="cc-cycle-top">
        <p class="cc-cycle-amount">${escapeHtml(formatINR(displayAmt))}</p>
        <p class="cc-cycle-dates">Due <strong>${escapeHtml(formatDisplayDate(cycle.due_date))}</strong></p>
      </div>
      ${paidLine}
      ${
        canMarkPaid
          ? `<button type="button" id="btn-mark-cc-paid" class="btn-primary btn-primary--compact" style="margin-top:4px">${
              isConfirming ? "Confirm Paid via UPI?" : "Mark as Paid"
            }</button>`
          : ""
      }
    `;

    const txs = cycle.transactions || [];
    if (!txs.length) {
      ccCycleTxList.innerHTML = `<div class="cards-empty">No transactions in this statement cycle.</div>`;
    } else {
      ccCycleTxList.innerHTML = txs
        .map((t) => {
          const isCredit = t.type === "credit";
          const sign = isCredit ? "+" : "−";
          return `
            <div class="cc-tx-row" data-cc-tx-id="${escapeHtml(t.id)}">
              <div class="cc-tx-info">
                <p class="cc-tx-desc">${escapeHtml(t.description)}</p>
                <p class="cc-tx-meta">${escapeHtml(t.category_name || "Misc")} &middot; ${escapeHtml(formatDisplayDate(t.spent_date))}</p>
              </div>
              <span class="cc-tx-amt ${isCredit ? "is-credit" : "is-debit"}">${sign}${escapeHtml(formatINR(t.amount))}</span>
            </div>
          `;
        })
        .join("");
    }

    if (activeCcSub === "charts") {
      renderCcCharts();
    }
  }

  async function loadCyclesForCard(cardId) {
    activeCcCardId = cardId;
    pendingMarkPaidCycleEnd = null;
    const cardInfo = creditCardsSummary.find((c) => c.card_id === cardId);
    ccViewSubtitle.textContent = cardInfo
      ? `${cardInfo.bank_name} · Statement ${cardInfo.statement_day}`
      : "Statement cycles & bills";
    renderCcCardTabs();
    renderUpcomingBillBanner();
    showNotice(ccModalNotice, "");
    ccCyclePanel.hidden = false;
    ccCycleSelect.innerHTML = `<option>Loading cycles...</option>`;
    ccCycleSummary.innerHTML = "";
    ccCycleTxList.innerHTML = `<div class="cards-empty">Loading transactions...</div>`;

    try {
      const data = await fetchCreditCardCycles(cardId);
      ccCycles = data?.cycles || [];
      activeCcCycleIndex = 0;
      ccCycleSelect.innerHTML = ccCycles
        .map((c, idx) => `<option value="${idx}">${escapeHtml(formatCycleLabel(c))}</option>`)
        .join("");
      renderSelectedCcCycle();
    } catch (err) {
      showNotice(ccModalNotice, err?.message || "Run supabase/08_credit_card_cycles_and_bills.sql to enable Credit Card bills.", "error");
      ccCyclePanel.hidden = true;
    }
  }

  btnOpenCcBills.addEventListener("click", () => {
    showNotice(ccModalNotice, "");
    pendingMarkPaidCycleEnd = null;
    activeTrakexSub = "cc";
    activeCcSub = "spends";
    renderViews();
    renderUpcomingBillBanner();
    if (!creditCardsSummary.length) {
      renderCcCardTabs();
      return;
    }
    const nextCardId =
      activeCcCardId && creditCardsSummary.some((c) => c.card_id === activeCcCardId)
        ? activeCcCardId
        : creditCardsSummary[0].card_id;
    loadCyclesForCard(nextCardId);
  });

  btnCcBack.addEventListener("click", () => {
    activeTrakexSub = "spends";
    renderViews();
  });

  btnCcToggleCharts.addEventListener("click", () => {
    activeCcSub = activeCcSub === "charts" ? "spends" : "charts";
    renderViews();
  });

  btnCcAddTx.addEventListener("click", () => {
    openTxModal(null);
    if (activeCcCardId) {
      txPayCash.checked = false;
      txPayUpi.checked = false;
      txPayCard.checked = true;
      syncPaymentCardVisibility();
      refreshSavedCardsForModal(activeCcCardId);
    }
  });

  ccCardsTabs.addEventListener("click", (e) => {
    const tab = e.target.closest("[data-cc-card-id]");
    if (!tab) return;
    loadCyclesForCard(tab.dataset.ccCardId);
  });

  ccCycleSelect.addEventListener("change", () => {
    pendingMarkPaidCycleEnd = null;
    activeCcCycleIndex = Number(ccCycleSelect.value) || 0;
    renderSelectedCcCycle();
  });

  async function handleMarkCyclePaid(cycle, triggerBtn) {
    if (!cycle || !activeCcCardId) return;
    if (pendingMarkPaidCycleEnd !== cycle.cycle_end) {
      pendingMarkPaidCycleEnd = cycle.cycle_end;
      renderSelectedCcCycle();
      return;
    }

    if (triggerBtn) {
      triggerBtn.disabled = true;
      triggerBtn.textContent = "Recording...";
    }
    showNotice(ccModalNotice, "");
    try {
      await markCreditCardBillPaid({
        cardId: activeCcCardId,
        cycleStart: cycle.cycle_start,
        cycleEnd: cycle.cycle_end
      });
      pendingMarkPaidCycleEnd = null;
      await refresh({ quiet: true });
      await loadCyclesForCard(activeCcCardId);
      showNotice(ccModalNotice, "Bill marked as Paid and logged under Expense via UPI!", "success");
    } catch (err) {
      pendingMarkPaidCycleEnd = null;
      showNotice(ccModalNotice, err?.message || "Could not mark bill as paid.", "error");
      renderSelectedCcCycle();
    }
  }

  ccOverviewPair.addEventListener("click", (e) => {
    const payBtn = e.target.closest("[data-ov-mark-paid]");
    if (payBtn) {
      e.stopPropagation();
      const cycleEnd = payBtn.dataset.ovMarkPaid;
      const cycle = ccCycles.find((c) => c.cycle_end === cycleEnd);
      handleMarkCyclePaid(cycle, payBtn);
      return;
    }
    const cardEl = e.target.closest("[data-ov-cycle-idx]");
    if (!cardEl) return;
    pendingMarkPaidCycleEnd = null;
    activeCcCycleIndex = Number(cardEl.dataset.ovCycleIdx) || 0;
    ccCycleSelect.value = String(activeCcCycleIndex);
    renderSelectedCcCycle();
  });

  ccCycleSummary.addEventListener("click", (e) => {
    const btn = e.target.closest("#btn-mark-cc-paid");
    if (!btn) return;
    handleMarkCyclePaid(ccCycles[activeCcCycleIndex], btn);
  });

  return {
    onEnterHome() {
      activeMainTab = "trakex";
      activeTrakexSub = "spends";
      renderViews();
      refresh();
    },
    resetState() {
      snapshot = null;
      categories = [];
      transactions = [];
      selectedTxId = null;
      editingTxId = null;
      customRange = false;
      activeMonthKey = getMonthKey(new Date());
      const b = getMonthBoundsFromKey(activeMonthKey);
      startDate = b.startDate;
      endDate = b.endDate;
      onResetTripex?.();
    }
  };
}
