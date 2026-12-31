// Tripex Group Trips Controller
// Supports registered app users + typed guest names (linkable to app users later!) + Search.
import { getClient } from "./auth.js?v=58";
import {
  addFriend,
  buildTripUpiPayLink,
  fetchMyFriends,
  searchUserForFriend
} from "./accounts.js?v=32";
import {
  formatDisplayDate,
  formatINR,
  formatINRCompact,
  getMonthBoundsFromKey,
  getMonthKey,
  getOrCreateCategory,
  renderCategoryPie,
  renderDailyBars,
  toISODate
} from "./trakex.js?v=27";

const ADD_NEW_CAT_VALUE = "__ADD_NEW_CATEGORY__";

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function setNotice(el, message, type = "info") {
  if (!message) {
    el.textContent = "";
    el.className = "notice";
    return;
  }
  el.textContent = message;
  el.className = `notice is-visible notice--${type}`;
}

export function createTripexController() {
  const listView = document.getElementById("tripex-list-view");
  const detailView = document.getElementById("tripex-detail-view");
  const chartsView = document.getElementById("tripex-charts-view");

  const tripexNotice = document.getElementById("tripex-notice");
  const tripSearchInput = document.getElementById("trip-search-input");
  const tripsGrid = document.getElementById("trips-grid");
  const btnNewTrip = document.getElementById("btn-new-trip");

  const btnTripBack = document.getElementById("btn-trip-back");
  const tripTitle = document.getElementById("trip-detail-title");
  const tripSubtitle = document.getElementById("trip-detail-subtitle");
  const btnEditTrip = document.getElementById("btn-edit-trip");
  const tripPeriodBar = document.getElementById("trip-period-bar");
  const tripCalBtn = document.getElementById("btn-trip-calendar");
  const btnTripAddDay = document.getElementById("btn-trip-add-day");
  const tripDateLabel = document.getElementById("trip-date-label");
  const btnTripResetRange = document.getElementById("btn-trip-reset-range");

  const tripTotalEl = document.getElementById("trip-total-expense");
  const tripYourEl = document.getElementById("trip-your-expense");
  const tripYourHint = document.getElementById("trip-your-hint");
  const tripSpendsCount = document.getElementById("trip-spends-count");
  const tripSpendsList = document.getElementById("trip-spends-list");
  const btnAddTripTx = document.getElementById("btn-add-trip-tx");
  const btnTripOpenCharts = document.getElementById("btn-trip-open-charts");

  const tripPieWrap = document.getElementById("trip-chart-pie");
  const tripPieLegend = document.getElementById("trip-chart-pie-legend");
  const tripMembersChart = document.getElementById("trip-members-chart");
  const tripSettlements = document.getElementById("trip-settlements");
  const tripAvgEl = document.getElementById("trip-insight-avg");
  const tripShareEl = document.getElementById("trip-insight-share");
  const tripDaysEl = document.getElementById("trip-insight-days");
  const tripTopCatEl = document.getElementById("trip-insight-top-cat");
  const tripBiggestEl = document.getElementById("trip-insight-biggest");
  const tripBarsWrap = document.getElementById("trip-chart-bars");
  const btnTripOpenDetail = document.getElementById("btn-trip-open-detail");

  // Create / Edit Trip Modal
  const modalTrip = document.getElementById("modal-trip");
  const modalTripTitle = document.getElementById("modal-trip-title");
  const formTrip = document.getElementById("form-trip");
  const tripModalErr = document.getElementById("trip-modal-error");
  const inputTripName = document.getElementById("trip-name-input");
  const inputTripStart = document.getElementById("trip-start-input");
  const inputTripEnd = document.getElementById("trip-end-input");
  const tripMemberSearch = document.getElementById("trip-member-search");
  const btnTripFindUser = document.getElementById("btn-trip-find-user");
  const tripUserSearchResult = document.getElementById("trip-user-search-result");
  const tripMembersChecklist = document.getElementById("trip-members-checklist");
  const btnDeleteTrip = document.getElementById("btn-delete-trip");
  const btnSaveTrip = document.getElementById("btn-save-trip");

  // Add / Edit Trip Expense Modal
  const modalTripTx = document.getElementById("modal-trip-tx");
  const modalTripTxTitle = document.getElementById("modal-trip-tx-title");
  const formTripTx = document.getElementById("form-trip-tx");
  const tripTxErr = document.getElementById("trip-tx-error");
  const tripTxDesc = document.getElementById("trip-tx-desc");
  const tripTxDate = document.getElementById("trip-tx-date");
  const tripTxCat = document.getElementById("trip-tx-category");
  const tripTxPaidBy = document.getElementById("trip-tx-paid-by");
  const tripTxAmount = document.getElementById("trip-tx-amount");
  const tripNewCatBox = document.getElementById("trip-new-cat-box");
  const tripNewCatName = document.getElementById("trip-new-cat-name");
  const btnTripCancelCat = document.getElementById("btn-trip-cancel-cat");
  const btnTripSaveCat = document.getElementById("btn-trip-save-cat");
  const btnDeleteTripTx = document.getElementById("btn-delete-trip-tx");
  const btnSaveTripTx = document.getElementById("btn-save-trip-tx");

  // Trip Calendar Range Modal
  const modalTripCal = document.getElementById("modal-trip-calendar");
  const formTripCal = document.getElementById("form-trip-calendar");
  const tripCalErr = document.getElementById("trip-cal-error");
  const tripCalStart = document.getElementById("trip-cal-start");
  const tripCalEnd = document.getElementById("trip-cal-end");
  const btnDragCalPrev = document.getElementById("btn-drag-cal-prev");
  const btnDragCalNext = document.getElementById("btn-drag-cal-next");
  const dragCalMonthLabel = document.getElementById("drag-cal-month-label");
  const dragCalGrid = document.getElementById("drag-cal-grid");

  // iOS UPI App Picker / Desktop QR Modal
  const modalUpiApps = document.getElementById("modal-upi-apps");
  const modalUpiAppsTitle = document.getElementById("modal-upi-apps-title");
  const upiAppsDesc = document.getElementById("upi-apps-desc");
  const upiQrWrap = document.getElementById("upi-qr-wrap");
  const upiQrCanvas = document.getElementById("upi-qr-canvas");
  const upiQrMeta = document.getElementById("upi-qr-meta");
  const upiAppsGrid = document.getElementById("upi-apps-grid");
  const btnCopyUpiUrl = document.getElementById("btn-copy-upi-url");
  let activeUpiPayUrl = "";
  let qrModulePromise = null;

  function isIOSDevice() {
    const ua = navigator.userAgent || "";
    return (
      /iPhone|iPad|iPod/i.test(ua) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
    );
  }

  function isAndroidDevice() {
    return /Android/i.test(navigator.userAgent || "");
  }

  async function loadQrModule() {
    if (!qrModulePromise) {
      qrModulePromise = import("https://esm.sh/qrcode@1.5.4")
        .then((mod) => mod.default || mod)
        .catch(() =>
          import("https://cdn.jsdelivr.net/npm/qrcode@1.5.4/+esm").then(
            (mod) => mod.default || mod
          )
        );
    }
    return qrModulePromise;
  }

  async function openUpiQrModal(upiPayUrl, amount, receiverName) {
    activeUpiPayUrl = upiPayUrl;
    modalUpiAppsTitle.textContent = "Scan to Pay via UPI";
    upiAppsDesc.textContent = `Scan with any UPI app on your phone to pay ${formatINR(amount)} to ${receiverName}.`;
    upiAppsGrid.innerHTML = "";
    upiAppsGrid.hidden = true;
    upiQrWrap.hidden = false;
    upiQrMeta.textContent = `Once paid, ask ${receiverName} to tap Approve.`;
    btnCopyUpiUrl.textContent = "Copy UPI Link";
    modalUpiApps.hidden = false;

    try {
      const QRCode = await loadQrModule();
      await QRCode.toCanvas(upiQrCanvas, upiPayUrl, {
        width: 210,
        margin: 1,
        color: { dark: "#0f292c", light: "#ffffff" }
      });
    } catch {
      upiQrMeta.textContent =
        "Could not load QR generator offline. Use Copy UPI Link below.";
    }
  }

  function openUpiAppPicker(upiPayUrl, amount, receiverName) {
    const qIndex = upiPayUrl.indexOf("?");
    const query = qIndex >= 0 ? upiPayUrl.slice(qIndex + 1) : "";
    activeUpiPayUrl = upiPayUrl;
    modalUpiAppsTitle.textContent = "Choose UPI App";
    upiAppsDesc.textContent = `Pay ${formatINR(amount)} to ${receiverName} using:`;
    upiQrWrap.hidden = true;
    upiAppsGrid.hidden = false;
    btnCopyUpiUrl.textContent = "Copy UPI Link";

    const apps = [
      { name: "Google Pay", href: `tez://upi/pay?${query}` },
      { name: "PhonePe", href: `phonepe://pay?${query}` },
      { name: "Paytm", href: `paytmmp://pay?${query}` },
      { name: "BHIM", href: `bhim://pay?${query}` },
      { name: "Amazon Pay", href: `amazonpay://upi/pay?${query}` },
      { name: "CRED", href: `credpay://upi/pay?${query}` },
      { name: "Other UPI App", href: upiPayUrl }
    ];

    upiAppsGrid.innerHTML = apps
      .map(
        (app) =>
          `<a class="upi-app-btn" href="${escapeHtml(app.href)}">${escapeHtml(app.name)}</a>`
      )
      .join("");
    modalUpiApps.hidden = false;
  }

  function launchUpiForDevice(upiPayUrl, amount, receiverName) {
    if (isIOSDevice()) {
      openUpiAppPicker(upiPayUrl, amount, receiverName);
    } else if (isAndroidDevice()) {
      try {
        const link = document.createElement("a");
        link.href = upiPayUrl;
        link.style.display = "none";
        document.body.appendChild(link);
        link.click();
        link.remove();
      } catch {
        // Fallback link stays in notice
      }
    } else {
      // Windows / Mac / Linux desktop: render a private client-side QR code
      openUpiQrModal(upiPayUrl, amount, receiverName);
    }
  }

  btnCopyUpiUrl.addEventListener("click", async () => {
    if (!activeUpiPayUrl) return;
    try {
      await navigator.clipboard.writeText(activeUpiPayUrl);
      btnCopyUpiUrl.textContent = "Copied!";
      setTimeout(() => {
        btnCopyUpiUrl.textContent = "Copy UPI Link";
      }, 1800);
    } catch {
      btnCopyUpiUrl.textContent = "Copy failed";
    }
  });

  // State
  let currentUserId = null;
  let subScreen = "list";
  let trips = [];
  let userChoices = [];
  let activeTripId = null;
  let tripSnapshot = null;
  let tripCategories = [];
  let tripMembers = [];
  let tripExpenses = [];
  let tripSettlementRows = [];
  let selectedTripTxId = null;
  let editingTripId = null;
  let editingTripTxId = null;
  let pendingMemberIds = new Set();
  let lastValidCatId = "";
  let confirmDeleteTrip = false;
  let confirmDeleteTripTx = false;

  let activeMonthKey = getMonthKey(new Date());
  let customRange = false;
  let startDate = getMonthBoundsFromKey(activeMonthKey).startDate;
  let endDate = getMonthBoundsFromKey(activeMonthKey).endDate;

  function applyFullTripBounds(tripObj) {
    const todayISO = toISODate(new Date());
    startDate = tripObj?.start_date || todayISO;
    endDate = tripObj?.end_date
      ? tripObj.end_date
      : todayISO >= startDate
        ? todayISO
        : startDate;
    customRange = false;
  }

  function showSubScreen(next) {
    subScreen = next;
    listView.classList.toggle("is-active", next === "list");
    detailView.classList.toggle("is-active", next === "detail");
    chartsView.classList.toggle("is-active", next === "charts");
    const showHeader = next !== "list";
    tripPeriodBar.hidden = !showHeader;
  }

  function renderTripsGrid() {
    const query = (tripSearchInput?.value || "").trim().toLowerCase();
    const filtered = trips.filter((t) => {
      if (!query) return true;
      const nameHit = t.name.toLowerCase().includes(query);
      const memberHit = (t.members || []).some((m) =>
        (m.username || "").toLowerCase().includes(query)
      );
      return nameHit || memberHit;
    });

    if (!filtered.length) {
      tripsGrid.innerHTML = query
        ? `<div class="trip-empty-state"><strong>No matching trips</strong><span>Try a different trip or member name.</span></div>`
        : `<div class="trip-empty-state"><strong>No trips yet</strong><span>Tap <b>+</b> above to create a group trip and add friends.</span></div>`;
      return;
    }

    tripsGrid.innerHTML = filtered
      .map((t) => {
        const range = t.end_date
          ? `${formatDisplayDate(t.start_date)} – ${formatDisplayDate(t.end_date)}`
          : `${formatDisplayDate(t.start_date)} – Ongoing`;
        return `
          <button type="button" class="trip-card" data-open-trip="${escapeHtml(t.id)}">
            <div class="trip-card__top">
              <div class="trip-card__name">${escapeHtml(t.name)}</div>
              <div class="trip-card__dates">${escapeHtml(range)}</div>
            </div>
            <div class="trip-card__stats">
              <span class="pill pill--user">${t.member_count} ${t.member_count === 1 ? "user" : "users"}</span>
              <div class="trip-card__total-row">
                <div>
                  <div class="trip-card__lbl">Total Expense</div>
                  <div class="trip-card__val">${escapeHtml(formatINR(t.total_expense))}</div>
                </div>
                <span class="trip-card__arrow" aria-hidden="true">→</span>
              </div>
            </div>
          </button>
        `;
      })
      .join("");
  }

  async function loadTripsList() {
    setNotice(tripexNotice, "");
    try {
      const client = await getClient();
      if (!client) throw new Error("Unable to connect to Supabase.");

      const [tripsRes, friendsRes] = await Promise.all([
        client.rpc("get_trips_overview"),
        fetchMyFriends().catch(() => null)
      ]);
      if (tripsRes.error) throw tripsRes.error;

      trips = tripsRes.data || [];

      // Only Friends (+ self) appear in Tripex user selection!
      const friendsList = Array.isArray(friendsRes) ? friendsRes : [];
      const meChoice = { id: currentUserId, username: "You" };
      try {
        const { data: myNames } = await client.rpc("get_display_names", {
          p_user_ids: [currentUserId]
        });
        if (Array.isArray(myNames) && myNames[0]?.display_name) {
          meChoice.username = myNames[0].display_name;
        }
      } catch {
        // Keep fallback
      }
      userChoices = [
        meChoice,
        ...friendsList.map((f) => ({
          id: f.id,
          username: f.display_name || f.username,
          handle: f.username
        }))
      ];
      renderTripsGrid();
    } catch (err) {
      setNotice(tripexNotice, err?.message || "Failed to load trips.", "error");
      tripsGrid.innerHTML = `<div class="trip-empty-state"><strong>Could not load trips</strong><span>Please check your connection and try again.</span></div>`;
    }
  }

  function renderMemberChecklist() {
    const q = (tripMemberSearch.value || "").trim().toLowerCase();
    const list = userChoices.filter(
      (u) =>
        !q ||
        (u.username || "").toLowerCase().includes(q) ||
        (u.handle || "").toLowerCase().includes(q)
    );
    if (!list.length) {
      tripMembersChecklist.innerHTML = `<div class="member-empty-hint">No matching friends. Click <strong>Find</strong> to search by mobile no, email, or username and add them!</div>`;
      return;
    }
    tripMembersChecklist.innerHTML = list
      .map((u) => {
        const isMe = u.id === currentUserId;
        const checked = isMe || pendingMemberIds.has(u.id);
        const handleTag = !isMe && u.handle && u.handle !== u.username ? ` (@${escapeHtml(u.handle)})` : "";
        return `
          <label class="member-check">
            <input type="checkbox" value="${escapeHtml(u.id)}" ${checked ? "checked" : ""} ${isMe ? "disabled" : ""} />
            <span>${escapeHtml(u.username)}${handleTag}${isMe ? " (You)" : ""}</span>
          </label>
        `;
      })
      .join("");
  }

  function renderTripDateLabel() {
    const text =
      startDate === endDate
        ? formatDisplayDate(startDate)
        : `${formatDisplayDate(startDate)} – ${formatDisplayDate(endDate)}`;
    tripDateLabel.textContent = text;
    tripCalBtn.classList.toggle("is-active", customRange);
    btnTripResetRange.hidden = !customRange;
  }

  function renderTripDetail() {
    const info = tripSnapshot?.trip;
    if (info) {
      tripTitle.textContent = info.name;
      const dateStr = info.end_date
        ? `${formatDisplayDate(info.start_date)} – ${formatDisplayDate(info.end_date)}`
        : `From ${formatDisplayDate(info.start_date)}`;
      tripSubtitle.textContent = `${info.member_count} ${info.member_count === 1 ? "member" : "members"} · ${dateStr}`;
    }

    const totals = tripSnapshot?.totals || {
      total_expense: 0, your_expense: 0, equal_share: 0, your_balance: 0, count: 0, active_days: 0
    };
    tripTotalEl.textContent = formatINR(totals.total_expense);
    tripYourEl.textContent = formatINR(totals.your_expense);

    const bal = Number(totals.your_balance || 0);
    if (totals.count === 0) {
      tripYourHint.textContent = "No expenses yet";
      tripYourHint.className = "trip-bal-hint";
    } else if (Math.abs(bal) < 0.01) {
      tripYourHint.textContent = `Share ${formatINRCompact(totals.equal_share)} · Settled`;
      tripYourHint.className = "trip-bal-hint";
    } else if (bal > 0) {
      tripYourHint.textContent = `Get back ${formatINRCompact(bal)}`;
      tripYourHint.className = "trip-bal-hint is-pos";
    } else {
      tripYourHint.textContent = `Owe ${formatINRCompact(Math.abs(bal))}`;
      tripYourHint.className = "trip-bal-hint is-neg";
    }

    tripSpendsCount.textContent = tripExpenses.length > 0 ? `(${tripExpenses.length})` : "";
    if (selectedTripTxId && !tripExpenses.some((t) => t.id === selectedTripTxId)) {
      selectedTripTxId = null;
    }

    if (!tripExpenses.length) {
      tripSpendsList.innerHTML = `<div class="spends-empty"><strong>No trip spends in this range</strong><span>Tap <b>+</b> above to log a shared expense.</span></div>`;
      return;
    }

    tripSpendsList.innerHTML = tripExpenses
      .map((t) => {
        const isSel = t.id === selectedTripTxId;
        const paidLabel = t.paid_by === currentUserId ? "You" : t.paid_by_name;
        return `
          <button type="button" class="spend-card ${isSel ? "is-selected" : ""}" data-trip-tx-id="${escapeHtml(t.id)}" aria-pressed="${String(isSel)}">
            <div class="spend-card__left">
              <span class="spend-dot" style="background:${escapeHtml(t.category_color || "#64748b")}"></span>
              <div class="spend-card__info">
                <div class="spend-card__desc">${escapeHtml(t.description)}</div>
                <div class="spend-card__meta">${escapeHtml(t.category_name)} &middot; Paid by ${escapeHtml(paidLabel)} &middot; ${escapeHtml(formatDisplayDate(t.spent_date))}</div>
              </div>
            </div>
            <span class="spend-card__amount is-debit">${escapeHtml(formatINR(t.amount))}</span>
          </button>
        `;
      })
      .join("");
  }

  function computeSettlements(memberRows) {
    // Cross-reference tripMembers so userId/memberKey resolve even if
    // member_breakdown omits `is_linked` or uses `user_id` instead of `id`.
    const memberById = new Map();
    const memberByName = new Map();
    for (const tm of tripMembers || []) {
      if (tm.member_id) memberById.set(String(tm.member_id), tm);
      if (tm.id) memberById.set(String(tm.id), tm);
      if (tm.username) memberByName.set(String(tm.username).toLowerCase(), tm);
    }
    const resolveMember = (m) => {
      const ref =
        (m.member_id && memberById.get(String(m.member_id))) ||
        (m.id && memberById.get(String(m.id))) ||
        (m.user_id && memberById.get(String(m.user_id))) ||
        (m.username && memberByName.get(String(m.username).toLowerCase())) ||
        null;
      const uid =
        (m.is_linked && m.id) ||
        m.user_id ||
        (ref && ref.is_linked && ref.id) ||
        (ref && ref.id) ||
        null;
      const key =
        m.member_id ||
        (ref && ref.member_id) ||
        uid ||
        m.username;
      return {
        name: (ref && ref.username) || m.username,
        userId: uid ? String(uid) : null,
        memberKey: String(key)
      };
    };

    const debtors = memberRows
      .filter((m) => Number(m.balance) < -0.01)
      .map((m) => ({
        ...resolveMember(m),
        amt: Math.abs(Number(m.balance))
      }))
      .sort((a, b) => b.amt - a.amt);
    const creditors = memberRows
      .filter((m) => Number(m.balance) > 0.01)
      .map((m) => ({
        ...resolveMember(m),
        amt: Number(m.balance)
      }))
      .sort((a, b) => b.amt - a.amt);
    const lines = [];
    let i = 0;
    let j = 0;
    while (i < debtors.length && j < creditors.length) {
      const pay = Math.min(debtors[i].amt, creditors[j].amt);
      if (pay >= 0.5) {
        lines.push({
          from: debtors[i].name,
          fromUserId: debtors[i].userId,
          fromKey: debtors[i].memberKey,
          to: creditors[j].name,
          toUserId: creditors[j].userId,
          toKey: creditors[j].memberKey,
          amount: Math.round(pay * 100) / 100
        });
      }
      debtors[i].amt -= pay;
      creditors[j].amt -= pay;
      if (debtors[i].amt < 0.01) i += 1;
      if (creditors[j].amt < 0.01) j += 1;
    }
    return lines;
  }

  function renderTripCharts() {
    const byCategory = tripSnapshot?.by_category || [];
    const memberRows = tripSnapshot?.member_breakdown || [];
    const totals = tripSnapshot?.totals || { total_expense: 0, equal_share: 0, active_days: 0 };

    renderCategoryPie(tripPieWrap, tripPieLegend, byCategory, "debit");

    const equalShare = Number(totals.equal_share || 0);
    const maxPaid = Math.max(1, ...memberRows.map((m) => Number(m.paid || 0)), equalShare);
    const sharePct = equalShare > 0 ? Math.min(100, (equalShare / maxPaid) * 100).toFixed(1) : null;
    tripMembersChart.innerHTML = memberRows
      .map((m) => {
        const paid = Number(m.paid || 0);
        const bal = Number(m.balance || 0);
        const pct = Math.min(100, (paid / maxPaid) * 100).toFixed(1);
        const balClass = bal > 0.01 ? "is-pos" : bal < -0.01 ? "is-neg" : "";
        const balText = Math.abs(bal) < 0.01 ? "Settled" : bal > 0 ? `+${formatINRCompact(bal)}` : `−${formatINRCompact(Math.abs(bal))}`;
        const guestTag = m.is_linked ? "" : ` <span class="guest-tag">Unlinked</span>`;
        const shareMark = sharePct !== null
          ? `<span class="member-bar-share-mark" style="left:${sharePct}%" title="Fair share: ${escapeHtml(formatINR(equalShare))}"></span>`
          : "";
        return `
          <div class="member-bar-row">
            <div class="member-bar-top">
              <span class="member-bar-name">${escapeHtml(m.username)}${guestTag}</span>
              <span class="member-bar-vals">${escapeHtml(formatINR(paid))} <em class="${balClass}">(${balText})</em></span>
            </div>
            <div class="member-bar-track"><div class="member-bar-fill" style="width:${pct}%"></div>${shareMark}</div>
          </div>
        `;
      })
      .join("");

    const settles = computeSettlements(memberRows);
    const settleMap = new Map(
      (tripSettlementRows || []).map((r) => [`${r.from_member_key}::${r.to_member_key}`, r])
    );

    tripSettlements.innerHTML = settles.length
      ? settles
          .map((s) => {
            const key = `${s.fromKey}::${s.toKey}`;
            const rec = settleMap.get(key);
            const hasRec = Boolean(rec);
            const recMatches = hasRec && Math.abs(Number(rec.amount || 0) - Number(s.amount || 0)) < 0.01;
            const status = recMatches ? (rec.status || "unpaid") : "unpaid";
            const amtLabel = formatINR(s.amount);
            const isPayer = Boolean(s.fromUserId && s.fromUserId === currentUserId);
            const isReceiver = Boolean(s.toUserId && s.toUserId === currentUserId);

            let rowClass = "settle-row";
            let actionHtml = "";
            if (hasRec && !recMatches && (rec.status === "pending" || rec.status === "approved")) {
              rowClass = "settle-row settle-row--mismatch";
              actionHtml = `<span class="settle-pill settle-pill--pending" title="Saved settlement is for ${escapeHtml(formatINR(rec.amount))} on full trip">${escapeHtml(amtLabel)} (Filtered)</span>`;
            } else if (status === "approved") {
              actionHtml = `<span class="settle-pill settle-pill--paid">Paid ${escapeHtml(amtLabel)}</span>`;
            } else if (status === "pending") {
              if (isReceiver) {
                actionHtml = `<span class="settle-actions-inline"><button type="button" class="settle-btn settle-btn--approve" data-approve-from="${escapeHtml(s.fromKey)}" data-approve-to="${escapeHtml(s.toKey)}">Approve ${escapeHtml(amtLabel)}</button><button type="button" class="settle-btn settle-btn--reject" data-reject-from="${escapeHtml(s.fromKey)}" data-reject-to="${escapeHtml(s.toKey)}">Not Received</button></span>`;
              } else if (isPayer) {
                actionHtml = `<span class="settle-actions-inline"><span class="settle-pill settle-pill--pending">Waiting</span><button type="button" class="settle-btn settle-btn--ghost" data-pay-from="${escapeHtml(s.fromKey)}" data-pay-to="${escapeHtml(s.toKey)}" data-pay-from-uid="${escapeHtml(s.fromUserId || "")}" data-pay-to-uid="${escapeHtml(s.toUserId || "")}" data-pay-amt="${escapeHtml(s.amount)}" data-pay-to-name="${escapeHtml(s.to)}">Pay again</button></span>`;
              } else {
                actionHtml = `<span class="settle-pill settle-pill--pending">${escapeHtml(amtLabel)} Pending</span>`;
              }
            } else {
              if (isPayer) {
                actionHtml = `<button type="button" class="settle-btn settle-btn--pay" data-pay-from="${escapeHtml(s.fromKey)}" data-pay-to="${escapeHtml(s.toKey)}" data-pay-from-uid="${escapeHtml(s.fromUserId || "")}" data-pay-to-uid="${escapeHtml(s.toUserId || "")}" data-pay-amt="${escapeHtml(s.amount)}" data-pay-to-name="${escapeHtml(s.to)}">Pay ${escapeHtml(amtLabel)}</button>`;
              } else {
                actionHtml = `<span class="settle-pill settle-pill--unpaid">${escapeHtml(amtLabel)} Not Paid</span>`;
              }
            }

            return `<div class="${rowClass}"><span><strong>${escapeHtml(s.from)}</strong> pays <strong>${escapeHtml(s.to)}</strong></span>${actionHtml}</div>`;
          })
          .join("")
      : `<p class="settle-empty">Everyone is settled for this date range.</p>`;

    const activeDays = Number(totals.active_days || 0);
    tripAvgEl.textContent = formatINRCompact(activeDays > 0 ? Number(totals.total_expense || 0) / activeDays : 0);
    tripShareEl.textContent = formatINRCompact(totals.equal_share || 0);
    tripDaysEl.textContent = String(activeDays);

    if (tripTopCatEl) {
      const topCat = [...byCategory]
        .filter((c) => Number(c.debit || 0) > 0)
        .sort((a, b) => Number(b.debit) - Number(a.debit))[0];
      tripTopCatEl.textContent = topCat ? topCat.category_name : "—";
      tripTopCatEl.title = topCat ? `${topCat.category_name}: ${formatINR(topCat.debit)}` : "";
    }

    if (tripBiggestEl) {
      const biggest = [...(tripExpenses || [])].sort((a, b) => Number(b.amount || 0) - Number(a.amount || 0))[0];
      if (biggest) {
        tripBiggestEl.textContent = `${biggest.description} · ${formatINRCompact(biggest.amount)}`;
        tripBiggestEl.title = `${biggest.description}: ${formatINR(biggest.amount)} (${formatDisplayDate(biggest.spent_date)})`;
      } else {
        tripBiggestEl.textContent = "—";
        tripBiggestEl.title = "";
      }
    }

    if (tripBarsWrap) {
      const dailyMap = new Map();
      for (const tx of tripExpenses || []) {
        const d = tx.spent_date;
        if (!d) continue;
        dailyMap.set(d, (dailyMap.get(d) || 0) + Number(tx.amount || 0));
      }
      const dailySeries = Array.from(dailyMap.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([date, debit]) => ({ date, credit: 0, debit }));
      renderDailyBars(tripBarsWrap, dailySeries);
    }
  }

  async function loadTripSnapshot() {
    if (!activeTripId) return;
    setNotice(tripexNotice, "");
    try {
      const client = await getClient();
      const { data, error } = await client.rpc("get_trip_snapshot", {
        p_trip_id: activeTripId,
        p_start_date: startDate,
        p_end_date: endDate
      });
      if (error) throw error;

      const cardInfo = trips.find((t) => t.id === activeTripId);
      const txs = data?.transactions || [];
      const snapTotal = Number(data?.totals?.total_expense || 0);
      const cardTotal = Number(cardInfo?.total_expense || 0);
      if (!customRange && cardTotal > 0 && snapTotal + 0.01 < cardTotal) {
        setNotice(
          tripexNotice,
          `Some expenses (${formatINR(cardTotal - snapTotal)}) fall outside this trip's dates. Edit the trip start/end date to include them.`,
          "info"
        );
      }

      tripSnapshot = data;
      tripCategories = data?.categories || [];
      tripMembers = data?.members || [];
      // Load settlement approval statuses (gracefully empty before SQL 09 is run)
      const { data: settleData } = await client.rpc("list_trip_settlements", {
        p_trip_id: activeTripId
      });
      tripSettlementRows = Array.isArray(settleData) ? settleData : [];
      // Prefer Full Name for linked Tripex members when available
      const linkedIds = tripMembers.filter((m) => m.is_linked && m.id).map((m) => m.id);
      if (linkedIds.length) {
        const { data: namesData } = await client.rpc("get_display_names", { p_user_ids: linkedIds });
        if (Array.isArray(namesData)) {
          const nameMap = new Map(namesData.map((r) => [r.id, r.display_name]));
          tripMembers = tripMembers.map((m) => ({
            ...m,
            username: m.is_linked && nameMap.has(m.id) ? nameMap.get(m.id) : m.username
          }));
        }
      }
      tripExpenses = txs;
      renderTripDateLabel();
      renderTripDetail();
      if (subScreen === "charts") renderTripCharts();
      if (!modalTrip.hidden) renderMemberChecklist();
    } catch (err) {
      setNotice(tripexNotice, err?.message || "Failed to load trip details.", "error");
    }
  }

  function openTripModal(tripInfo = null) {
    setNotice(tripModalErr, "");
    confirmDeleteTrip = false;
    btnDeleteTrip.textContent = "Delete trip";
    tripMemberSearch.value = "";
    tripUserSearchResult.hidden = true;
    tripUserSearchResult.innerHTML = "";

    pendingMemberIds = new Set(
      tripInfo
        ? tripMembers.filter((m) => m.is_linked && m.id).map((m) => m.id)
        : [currentUserId]
    );
    if (currentUserId) pendingMemberIds.add(currentUserId);

    if (tripInfo) {
      editingTripId = tripInfo.id;
      modalTripTitle.textContent = "Edit Trip";
      btnSaveTrip.textContent = "Save changes";
      btnDeleteTrip.hidden = !tripInfo.is_creator;
      inputTripName.value = tripInfo.name;
      inputTripStart.value = tripInfo.start_date;
      inputTripEnd.value = tripInfo.end_date || "";
    } else {
      editingTripId = null;
      modalTripTitle.textContent = "Create Trip";
      btnSaveTrip.textContent = "Create trip";
      btnDeleteTrip.hidden = true;
      inputTripName.value = "";
      inputTripStart.value = toISODate(new Date());
      inputTripEnd.value = "";
    }

    renderMemberChecklist();
    modalTrip.hidden = false;
    inputTripName.focus();
  }

  function populateTripCategorySelect(selectedId = "") {
    tripTxCat.innerHTML =
      tripCategories.map((c) => `<option value="${escapeHtml(c.id)}">${escapeHtml(c.name)}</option>`).join("") +
      `<option value="${ADD_NEW_CAT_VALUE}">+ Add new category...</option>`;
    if (selectedId && tripCategories.some((c) => c.id === selectedId)) {
      tripTxCat.value = selectedId;
      lastValidCatId = selectedId;
    } else if (tripCategories.length) {
      const def = tripCategories.find((c) => c.name === "Food") || tripCategories[0];
      tripTxCat.value = def.id;
      lastValidCatId = def.id;
    }
  }

  function canEditTripTx(tx) {
    if (!tx) return false;
    if (tx.paid_by && tx.paid_by === currentUserId) return true;
    const myMember = tripMembers.find((m) => m.id === currentUserId);
    if (myMember && tx.paid_by_member_id && tx.paid_by_member_id === myMember.member_id) return true;
    return false;
  }

  function openTripTxModal(tx = null) {
    if (tx && !canEditTripTx(tx)) {
      setNotice(tripexNotice, "Only the person who paid for this expense can edit or delete it.", "info");
      return;
    }
    setNotice(tripTxErr, "");
    tripNewCatBox.hidden = true;
    tripNewCatName.value = "";
    confirmDeleteTripTx = false;
    btnDeleteTripTx.textContent = "Delete";

    const tripObj = tripSnapshot?.trip || trips.find((t) => t.id === activeTripId) || null;
    if (tripObj?.start_date) tripTxDate.min = tripObj.start_date;
    else tripTxDate.removeAttribute("min");
    if (tripObj?.end_date) tripTxDate.max = tripObj.end_date;
    else tripTxDate.removeAttribute("max");

    tripTxPaidBy.innerHTML = tripMembers
      .map((m) => {
        const label = m.id === currentUserId ? `${m.username} (You)` : m.is_linked ? m.username : `${m.username} (Guest)`;
        return `<option value="${escapeHtml(m.member_id)}">${escapeHtml(label)}</option>`;
      })
      .join("");

    if (tx) {
      editingTripTxId = tx.id;
      modalTripTxTitle.textContent = "Edit Trip Expense";
      btnSaveTripTx.textContent = "Update";
      btnDeleteTripTx.hidden = false;
      tripTxDesc.value = tx.description;
      tripTxDate.value = tx.spent_date;
      tripTxAmount.value = Number(tx.amount).toFixed(2);
      tripTxPaidBy.value = tx.paid_by_member_id || "";
      populateTripCategorySelect(tx.category_id);
    } else {
      editingTripTxId = null;
      modalTripTxTitle.textContent = "Add Trip Expense";
      btnSaveTripTx.textContent = "Save";
      btnDeleteTripTx.hidden = true;
      tripTxDesc.value = "";
      let defaultDate = toISODate(new Date());
      if (tripObj?.start_date && defaultDate < tripObj.start_date) defaultDate = tripObj.start_date;
      if (tripObj?.end_date && defaultDate > tripObj.end_date) defaultDate = tripObj.end_date;
      tripTxDate.value = defaultDate;
      tripTxAmount.value = "";
      const meMember = tripMembers.find((m) => m.id === currentUserId) || tripMembers[0];
      tripTxPaidBy.value = meMember?.member_id || "";
      populateTripCategorySelect();
    }

    modalTripTx.hidden = false;
    tripTxDesc.focus();
  }

  /* ------------------------------------------------------------------------
     Events
     ------------------------------------------------------------------------ */
  // Tripex UPI Pay & Receiver Approval actions
  tripSettlements.addEventListener("click", async (e) => {
    const payBtn = e.target.closest("[data-pay-from]");
    if (payBtn) {
      const fromKey = payBtn.dataset.payFrom;
      const toKey = payBtn.dataset.payTo;
      const fromUserId = payBtn.dataset.payFromUid || null;
      const toUserId = payBtn.dataset.payToUid || null;
      const amount = Number(payBtn.dataset.payAmt || 0);
      const toName = payBtn.dataset.payToName || "user";

      if (!activeTripId || amount <= 0) return;

      const origLabel = payBtn.textContent;
      payBtn.disabled = true;
      payBtn.textContent = "Opening...";
      setNotice(tripexNotice, "");
      try {
        const client = await getClient();
        const tripInfo = tripSnapshot?.trip || trips.find((t) => t.id === activeTripId) || {};
        const tripName = tripInfo.name || "Trip";
        const tripDate = tripInfo.start_date || toISODate(new Date());

        let upiPayUrl = null;
        let upiWarn = "";
        if (toUserId) {
          try {
            const linkRes = await buildTripUpiPayLink({
              tripId: activeTripId,
              toUserId,
              amount,
              tripName,
              tripDate
            });
            if (linkRes?.hasUpi && linkRes?.upiPayUrl) {
              upiPayUrl = linkRes.upiPayUrl;
            }
          } catch (linkErr) {
            upiWarn = linkErr?.message || "Could not build UPI pay link.";
          }
        }

        const { error: initErr } = await client.rpc("initiate_trip_settlement", {
          p_trip_id: activeTripId,
          p_from_key: fromKey,
          p_to_key: toKey,
          p_from_user_id: fromUserId,
          p_to_user_id: toUserId,
          p_amount: amount
        });
        if (initErr) throw initErr;

        await loadTripSnapshot();

        if (upiPayUrl) {
          tripexNotice.className = "notice is-visible notice--success";
          tripexNotice.innerHTML =
            `Marked pending for <strong>${escapeHtml(formatINR(amount))}</strong> to ${escapeHtml(toName)}. ` +
            `<button type="button" class="text-link text-link--sm" id="btn-reopen-upi-picker" style="color:inherit;text-decoration:underline;font-weight:800">Open UPI App</button>`;
          const reopenBtn = tripexNotice.querySelector("#btn-reopen-upi-picker");
          if (reopenBtn) {
            reopenBtn.addEventListener("click", () => {
              launchUpiForDevice(upiPayUrl, amount, toName);
            });
          }

          launchUpiForDevice(upiPayUrl, amount, toName);
        } else if (upiWarn) {
          setNotice(
            tripexNotice,
            `Marked pending, but UPI link failed: ${upiWarn}`,
            "info"
          );
        } else {
          setNotice(
            tripexNotice,
            `${toName} hasn't added a UPI ID in My Account yet. Marked as waiting for approval.`,
            "info"
          );
        }
        tripexNotice.scrollIntoView({ behavior: "smooth", block: "nearest" });
      } catch (err) {
        payBtn.disabled = false;
        payBtn.textContent = origLabel;
        setNotice(tripexNotice, err?.message || "Could not start UPI payment.", "error");
        tripexNotice.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
      return;
    }

    const approveBtn = e.target.closest("[data-approve-from]");
    if (approveBtn) {
      const fromKey = approveBtn.dataset.approveFrom;
      const toKey = approveBtn.dataset.approveTo;
      if (!activeTripId) return;

      approveBtn.disabled = true;
      approveBtn.textContent = "Approving...";
      setNotice(tripexNotice, "");
      try {
        const client = await getClient();
        const { error } = await client.rpc("approve_trip_settlement", {
          p_trip_id: activeTripId,
          p_from_key: fromKey,
          p_to_key: toKey,
          p_paid_date: toISODate(new Date())
        });
        if (error) throw error;
        await loadTripSnapshot();
        setNotice(tripexNotice, "Payment approved! Split is marked as Paid for both.", "success");
      } catch (err) {
        approveBtn.disabled = false;
        approveBtn.textContent = "Approve";
        setNotice(tripexNotice, err?.message || "Could not approve payment.", "error");
      }
      return;
    }

    const rejectBtn = e.target.closest("[data-reject-from]");
    if (rejectBtn) {
      const fromKey = rejectBtn.dataset.rejectFrom;
      const toKey = rejectBtn.dataset.rejectTo;
      if (!activeTripId) return;

      rejectBtn.disabled = true;
      rejectBtn.textContent = "...";
      setNotice(tripexNotice, "");
      try {
        const client = await getClient();
        const { error } = await client.rpc("reject_trip_settlement", {
          p_trip_id: activeTripId,
          p_from_key: fromKey,
          p_to_key: toKey
        });
        if (error) throw error;
        await loadTripSnapshot();
        setNotice(tripexNotice, "Payment marked as not received and reset to unpaid.", "info");
      } catch (err) {
        rejectBtn.disabled = false;
        rejectBtn.textContent = "Not Received";
        setNotice(tripexNotice, err?.message || "Could not reject payment.", "error");
      }
    }
  });

  tripSearchInput.addEventListener("input", renderTripsGrid);
  tripMemberSearch.addEventListener("input", renderMemberChecklist);

  async function runTripUserSearch() {
    const q = (tripMemberSearch.value || "").trim();
    if (q.length < 2) {
      tripUserSearchResult.hidden = false;
      tripUserSearchResult.innerHTML = `<p class="friend-result-empty">Enter at least 2 characters of a username, email, or mobile number.</p>`;
      return;
    }
    btnTripFindUser.disabled = true;
    btnTripFindUser.textContent = "...";
    tripUserSearchResult.hidden = false;
    tripUserSearchResult.innerHTML = `<p class="friend-result-empty">Searching...</p>`;
    try {
      const results = await searchUserForFriend(q);
      if (!results.length) {
        tripUserSearchResult.innerHTML = `<p class="friend-result-empty">No user found for "${escapeHtml(q)}".</p>`;
        return;
      }
      tripUserSearchResult.innerHTML = results
        .map((u) => {
          const alreadySelected = pendingMemberIds.has(u.id);
          const btnLabel = u.is_friend
            ? alreadySelected
              ? "Added"
              : "Include"
            : "+ Add Friend & Include";
          return `
          <div class="friend-result-row">
            <div class="friend-result-info">
              <p class="friend-result-name">${escapeHtml(u.display_name || u.username)}</p>
              <p class="friend-result-sub">@${escapeHtml(u.username)}${u.is_friend ? " · Friend" : ""}</p>
            </div>
            ${
              u.is_friend && alreadySelected
                ? `<span class="pill pill--ok">Included</span>`
                : `<button type="button" class="btn-xs" data-trip-add-user="${escapeHtml(u.id)}" data-is-friend="${String(u.is_friend)}" data-display-name="${escapeHtml(u.display_name || u.username)}" data-username="${escapeHtml(u.username)}">${btnLabel}</button>`
            }
          </div>
        `;
        })
        .join("");
    } catch (err) {
      tripUserSearchResult.innerHTML = `<p class="friend-result-empty">${escapeHtml(err?.message || "Search failed.")}</p>`;
    } finally {
      btnTripFindUser.disabled = false;
      btnTripFindUser.textContent = "Find";
    }
  }

  btnTripFindUser.addEventListener("click", runTripUserSearch);
  tripMemberSearch.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      runTripUserSearch();
    } else if (e.key === "Escape") {
      tripUserSearchResult.hidden = true;
    }
  });

  document.addEventListener("click", (e) => {
    if (!tripUserSearchResult.hidden && !e.target.closest(".friends-search-wrap")) {
      tripUserSearchResult.hidden = true;
    }
  });

  tripUserSearchResult.addEventListener("click", async (e) => {
    const btn = e.target.closest("[data-trip-add-user]");
    if (!btn) return;
    const uid = btn.dataset.tripAddUser;
    const isFriend = btn.dataset.isFriend === "true";
    const displayName = btn.dataset.displayName || btn.dataset.username;
    const handle = btn.dataset.username;

    btn.disabled = true;
    btn.textContent = "Adding...";
    try {
      // Automatically add non-friends to Friends when included in a Trip!
      if (!isFriend) {
        await addFriend(uid);
      }
      if (!userChoices.some((u) => u.id === uid)) {
        userChoices.push({ id: uid, username: displayName, handle });
      }
      pendingMemberIds.add(uid);
      tripMemberSearch.value = "";
      renderMemberChecklist();
      const row = btn.closest(".friend-result-row");
      if (row) row.remove();
      if (!tripUserSearchResult.querySelector(".friend-result-row")) {
        tripUserSearchResult.hidden = true;
        tripUserSearchResult.innerHTML = "";
      }
      if (!isFriend) {
        setNotice(tripModalErr, `Added "${displayName}" to Friends and included in this trip.`, "success");
      }
    } catch (err) {
      btn.disabled = false;
      btn.textContent = isFriend ? "Include" : "+ Add Friend & Include";
      setNotice(tripModalErr, err?.message || "Could not add user.", "error");
    }
  });

  tripMembersChecklist.addEventListener("change", (e) => {
    const cb = e.target.closest('input[type="checkbox"]');
    if (!cb) return;
    if (cb.checked) pendingMemberIds.add(cb.value);
    else pendingMemberIds.delete(cb.value);
  });

  btnNewTrip.addEventListener("click", () => openTripModal(null));

  tripsGrid.addEventListener("click", (e) => {
    const card = e.target.closest("[data-open-trip]");
    if (!card) return;
    activeTripId = card.dataset.openTrip;
    selectedTripTxId = null;
    const chosen = trips.find((t) => t.id === activeTripId);
    applyFullTripBounds(chosen);
    renderTripDateLabel();
    showSubScreen("detail");
    loadTripSnapshot();
  });

  btnTripBack.addEventListener("click", () => {
    activeTripId = null;
    tripSnapshot = null;
    selectedTripTxId = null;
    showSubScreen("list");
    loadTripsList();
  });

  btnEditTrip.addEventListener("click", () => {
    if (tripSnapshot?.trip) openTripModal(tripSnapshot.trip);
  });

  btnTripOpenCharts.addEventListener("click", () => {
    showSubScreen("charts");
    if (tripSnapshot) renderTripCharts();
  });

  btnTripOpenDetail.addEventListener("click", () => showSubScreen("detail"));

  function addDaysISO(isoDate, days) {
    const [y, m, d] = String(isoDate).split("-").map(Number);
    const dt = new Date(y, m - 1, d + days);
    return toISODate(dt);
  }

  // Interactive click-and-drag calendar state
  let dragCalYear = new Date().getFullYear();
  let dragCalMonth = new Date().getMonth();
  let isDraggingRange = false;
  let dragAnchorDate = null;

  function renderDragCalendar() {
    if (!dragCalGrid) return;
    const tripObj = tripSnapshot?.trip || trips.find((t) => t.id === activeTripId) || null;
    const minD = tripObj?.start_date || "";
    const maxD = tripObj?.end_date || "";
    const selStart = tripCalStart.value || "";
    const selEnd = tripCalEnd.value || selStart;
    const lo = selStart && selEnd && selStart <= selEnd ? selStart : selEnd;
    const hi = selStart && selEnd && selStart <= selEnd ? selEnd : selStart;

    const firstOfMonth = new Date(dragCalYear, dragCalMonth, 1);
    const daysInMonth = new Date(dragCalYear, dragCalMonth + 1, 0).getDate();
    const startWeekday = firstOfMonth.getDay();

    if (dragCalMonthLabel) {
      dragCalMonthLabel.textContent = firstOfMonth.toLocaleDateString("en-IN", {
        month: "long",
        year: "numeric"
      });
    }

    let html = "";
    for (let i = 0; i < startWeekday; i += 1) {
      html += `<span class="drag-cal__blank" aria-hidden="true"></span>`;
    }
    for (let day = 1; day <= daysInMonth; day += 1) {
      const iso = `${dragCalYear}-${String(dragCalMonth + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      const outOfBounds = Boolean((minD && iso < minD) || (maxD && iso > maxD));
      const isStart = Boolean(lo && iso === lo);
      const isEnd = Boolean(hi && iso === hi);
      const inRange = Boolean(lo && hi && iso >= lo && iso <= hi);
      const cls = [
        "drag-cal__day",
        inRange ? "is-in-range" : "",
        isStart ? "is-range-start" : "",
        isEnd ? "is-range-end" : ""
      ].filter(Boolean).join(" ");
      html += `<button type="button" class="${cls}" data-cal-iso="${iso}" ${outOfBounds ? "disabled" : ""}>${day}</button>`;
    }
    dragCalGrid.innerHTML = html;
  }

  function applyDraggedDate(iso) {
    if (!dragAnchorDate || !iso) return;
    if (iso >= dragAnchorDate) {
      tripCalStart.value = dragAnchorDate;
      tripCalEnd.value = iso;
    } else {
      tripCalStart.value = iso;
      tripCalEnd.value = dragAnchorDate;
    }
    renderDragCalendar();
  }

  if (dragCalGrid) {
    dragCalGrid.addEventListener("pointerdown", (e) => {
      const btn = e.target.closest("[data-cal-iso]:not(:disabled)");
      if (!btn) return;
      e.preventDefault();
      isDraggingRange = true;
      dragAnchorDate = btn.dataset.calIso;
      tripCalStart.value = dragAnchorDate;
      tripCalEnd.value = dragAnchorDate;
      renderDragCalendar();
    });

    dragCalGrid.addEventListener("pointermove", (e) => {
      if (!isDraggingRange) return;
      const el = document.elementFromPoint(e.clientX, e.clientY);
      const btn = el?.closest?.("[data-cal-iso]:not(:disabled)");
      if (btn?.dataset?.calIso) {
        applyDraggedDate(btn.dataset.calIso);
      }
    });

    document.addEventListener("pointerup", () => {
      isDraggingRange = false;
    });
  }

  if (btnDragCalPrev) {
    btnDragCalPrev.addEventListener("click", () => {
      dragCalMonth -= 1;
      if (dragCalMonth < 0) {
        dragCalMonth = 11;
        dragCalYear -= 1;
      }
      renderDragCalendar();
    });
  }

  if (btnDragCalNext) {
    btnDragCalNext.addEventListener("click", () => {
      dragCalMonth += 1;
      if (dragCalMonth > 11) {
        dragCalMonth = 0;
        dragCalYear += 1;
      }
      renderDragCalendar();
    });
  }

  tripCalStart.addEventListener("change", () => {
    if (tripCalStart.value) {
      const [y, m] = tripCalStart.value.split("-").map(Number);
      dragCalYear = y;
      dragCalMonth = m - 1;
    }
    renderDragCalendar();
  });

  tripCalEnd.addEventListener("change", renderDragCalendar);

  // Quick "+ Add Day" button — extends trip end_date by 1 day (owner & members)
  if (btnTripAddDay) {
    btnTripAddDay.addEventListener("click", async () => {
      const tripObj = tripSnapshot?.trip || trips.find((t) => t.id === activeTripId);
      if (!activeTripId || !tripObj) return;
      const baseEnd = tripObj.end_date || tripObj.start_date || toISODate(new Date());
      const nextEnd = addDaysISO(baseEnd, 1);

      btnTripAddDay.disabled = true;
      btnTripAddDay.textContent = "Adding...";
      setNotice(tripexNotice, "");
      try {
        const client = await getClient();
        const { error } = await client
          .from("trips")
          .update({ end_date: nextEnd })
          .eq("id", activeTripId);
        if (error) throw error;
        applyFullTripBounds({ start_date: tripObj.start_date, end_date: nextEnd });
        renderTripDateLabel();
        await loadTripSnapshot();
        setNotice(tripexNotice, `Trip extended to ${formatDisplayDate(nextEnd)}.`, "success");
      } catch (err) {
        setNotice(tripexNotice, err?.message || "Could not add a day to this trip.", "error");
      } finally {
        btnTripAddDay.disabled = false;
        btnTripAddDay.textContent = "+ Add Day";
      }
    });
  }

  tripCalBtn.addEventListener("click", () => {
    setNotice(tripCalErr, "");
    const tripObj = tripSnapshot?.trip;
    tripCalStart.value = startDate;
    tripCalEnd.value = endDate;
    // Constrain picker to trip window when end_date is set
    if (tripObj?.start_date) tripCalStart.min = tripObj.start_date;
    else tripCalStart.removeAttribute("min");
    if (tripObj?.end_date) {
      tripCalStart.max = tripObj.end_date;
      tripCalEnd.max = tripObj.end_date;
    } else {
      tripCalStart.removeAttribute("max");
      tripCalEnd.removeAttribute("max");
    }
    if (tripObj?.start_date) tripCalEnd.min = tripObj.start_date;
    else tripCalEnd.removeAttribute("min");
    const focusIso = startDate || tripObj?.start_date || toISODate(new Date());
    const [fy, fm] = focusIso.split("-").map(Number);
    dragCalYear = fy;
    dragCalMonth = fm - 1;
    renderDragCalendar();
    modalTripCal.hidden = false;
  });

  btnTripResetRange.addEventListener("click", () => {
    if (!tripSnapshot?.trip) return;
    applyFullTripBounds(tripSnapshot.trip);
    renderTripDateLabel();
    loadTripSnapshot();
  });

  formTripCal.addEventListener("submit", (e) => {
    e.preventDefault();
    setNotice(tripCalErr, "");
    const tripObj = tripSnapshot?.trip;
    const s = tripCalStart.value;
    const en = tripCalEnd.value;
    if (!s || !en || s > en) {
      setNotice(tripCalErr, "Start date must be on or before end date.", "error");
      return;
    }
    if (tripObj?.start_date && (s < tripObj.start_date || en < tripObj.start_date)) {
      setNotice(
        tripCalErr,
        `Filter dates must be on or after the trip start date (${formatDisplayDate(tripObj.start_date)}).`,
        "error"
      );
      return;
    }
    if (tripObj?.end_date && (s > tripObj.end_date || en > tripObj.end_date)) {
      setNotice(
        tripCalErr,
        `Filter dates must be on or before the trip end date (${formatDisplayDate(tripObj.end_date)}). Edit the trip to extend it.`,
        "error"
      );
      return;
    }
    startDate = s;
    endDate = en;
    customRange = true;
    modalTripCal.hidden = true;
    loadTripSnapshot();
  });

  formTrip.addEventListener("submit", async (e) => {
    e.preventDefault();
    setNotice(tripModalErr, "");

    const name = inputTripName.value.trim();
    const sDate = inputTripStart.value;
    // No end date entered -> treat as a 1-day trip (end_date = start_date)
    const eDate = inputTripEnd.value || sDate;
    if (currentUserId) pendingMemberIds.add(currentUserId);
    const memberIds = Array.from(pendingMemberIds);

    btnSaveTrip.disabled = true;
    btnSaveTrip.textContent = "Saving...";
    try {
      const client = await getClient();
      if (editingTripId) {
        const { error } = await client.rpc("update_trip_with_members", {
          p_trip_id: editingTripId,
          p_name: name,
          p_start_date: sDate,
          p_end_date: eDate,
          p_member_ids: memberIds,
          p_guest_names: []
        });
        if (error) throw error;
        modalTrip.hidden = true;
        applyFullTripBounds({ start_date: sDate, end_date: eDate });
        renderTripDateLabel();
        await loadTripSnapshot();
      } else {
        const { data, error } = await client.rpc("create_trip_with_members", {
          p_name: name,
          p_start_date: sDate,
          p_end_date: eDate,
          p_member_ids: memberIds,
          p_guest_names: []
        });
        if (error) throw error;
        modalTrip.hidden = true;
        await loadTripsList();
        if (data?.id) {
          activeTripId = data.id;
          applyFullTripBounds({ start_date: sDate, end_date: eDate });
          renderTripDateLabel();
          showSubScreen("detail");
          await loadTripSnapshot();
        }
      }
    } catch (err) {
      setNotice(tripModalErr, err?.message || "Could not save trip.", "error");
    } finally {
      btnSaveTrip.disabled = false;
      btnSaveTrip.textContent = editingTripId ? "Save changes" : "Create trip";
    }
  });

  btnDeleteTrip.addEventListener("click", async () => {
    if (!editingTripId) return;
    if (!tripSnapshot?.trip?.is_creator) {
      setNotice(tripModalErr, "Only the trip owner who created this trip can delete it.", "error");
      return;
    }
    if (!confirmDeleteTrip) {
      confirmDeleteTrip = true;
      btnDeleteTrip.textContent = "Confirm delete?";
      return;
    }
    btnDeleteTrip.disabled = true;
    try {
      const client = await getClient();
      const { error } = await client
        .from("trips")
        .delete()
        .eq("id", editingTripId)
        .eq("created_by", currentUserId);
      if (error) throw error;
      modalTrip.hidden = true;
      activeTripId = null;
      showSubScreen("list");
      await loadTripsList();
    } catch (err) {
      setNotice(tripModalErr, err?.message || "Could not delete trip.", "error");
      confirmDeleteTrip = false;
      btnDeleteTrip.textContent = "Delete trip";
    } finally {
      btnDeleteTrip.disabled = false;
    }
  });

  // Trip Expense selection + reliable Double-Click / Double-Tap to Edit
  let lastTripTapId = null;
  let lastTripTapAt = 0;

  tripSpendsList.addEventListener("click", (e) => {
    const card = e.target.closest("[data-trip-tx-id]");
    if (!card) return;
    const id = card.dataset.tripTxId;
    const now = Date.now();

    if (lastTripTapId === id && now - lastTripTapAt < 400) {
      lastTripTapId = null;
      lastTripTapAt = 0;
      const tx = tripExpenses.find((t) => t.id === id);
      if (tx) {
        if (!canEditTripTx(tx)) {
          setNotice(tripexNotice, "Only the person who paid for this expense can edit or delete it.", "info");
          return;
        }
        selectedTripTxId = tx.id;
        openTripTxModal(tx);
      }
      return;
    }

    lastTripTapId = id;
    lastTripTapAt = now;
    selectedTripTxId = selectedTripTxId === id ? null : id;
    tripSpendsList.querySelectorAll("[data-trip-tx-id]").forEach((el) => {
      const isSel = el.dataset.tripTxId === selectedTripTxId;
      el.classList.toggle("is-selected", isSel);
      el.setAttribute("aria-pressed", String(isSel));
    });
  });

  tripSpendsList.addEventListener("dblclick", (e) => {
    const card = e.target.closest("[data-trip-tx-id]");
    if (!card) return;
    lastTripTapId = null;
    lastTripTapAt = 0;
    const tx = tripExpenses.find((t) => t.id === card.dataset.tripTxId);
    if (tx) {
      if (!canEditTripTx(tx)) {
        setNotice(tripexNotice, "Only the person who paid for this expense can edit or delete it.", "info");
        return;
      }
      selectedTripTxId = tx.id;
      openTripTxModal(tx);
    }
  });

  btnAddTripTx.addEventListener("click", () => openTripTxModal(null));

  tripTxCat.addEventListener("change", () => {
    if (tripTxCat.value === ADD_NEW_CAT_VALUE) {
      tripNewCatBox.hidden = false;
      tripNewCatName.focus();
    } else {
      lastValidCatId = tripTxCat.value;
      tripNewCatBox.hidden = true;
    }
  });

  btnTripCancelCat.addEventListener("click", () => {
    tripNewCatBox.hidden = true;
    tripNewCatName.value = "";
    tripTxCat.value = lastValidCatId;
  });

  btnTripSaveCat.addEventListener("click", async () => {
    const name = tripNewCatName.value.trim();
    if (!name) return;
    btnTripSaveCat.disabled = true;
    try {
      const cat = await getOrCreateCategory(name);
      if (!tripCategories.some((c) => c.id === cat.id)) tripCategories.push(cat);
      populateTripCategorySelect(cat.id);
      tripNewCatBox.hidden = true;
      tripNewCatName.value = "";
    } catch (err) {
      setNotice(tripTxErr, err?.message || "Could not add category.", "error");
    } finally {
      btnTripSaveCat.disabled = false;
    }
  });

  formTripTx.addEventListener("submit", async (e) => {
    e.preventDefault();
    setNotice(tripTxErr, "");

    const paidByMemberId = tripTxPaidBy.value;
    const memberObj = tripMembers.find((m) => m.member_id === paidByMemberId);
    const payload = {
      trip_id: activeTripId,
      paid_by_member_id: paidByMemberId,
      paid_by: memberObj?.id || null,
      category_id: tripTxCat.value,
      description: tripTxDesc.value.trim(),
      spent_date: tripTxDate.value,
      amount: Number(tripTxAmount.value)
    };
    const tripObj = tripSnapshot?.trip || trips.find((t) => t.id === activeTripId) || null;
    if (!payload.spent_date) {
      setNotice(tripTxErr, "Choose a valid expense date.", "error");
      return;
    }
    if (tripObj?.start_date && payload.spent_date < tripObj.start_date) {
      const rangeMsg = tripObj.end_date
        ? `${tripObj.start_date} to ${tripObj.end_date}`
        : `on or after ${tripObj.start_date}`;
      setNotice(tripTxErr, `Date must be within trip dates (${rangeMsg}). Update dates in Edit Trip if needed.`, "error");
      return;
    }
    if (tripObj?.end_date && payload.spent_date > tripObj.end_date) {
      setNotice(
        tripTxErr,
        `Date must be within trip dates (${tripObj.start_date} to ${tripObj.end_date}). Revise the end date in Edit Trip if needed.`,
        "error"
      );
      return;
    }
    if (!payload.description || !Number.isFinite(payload.amount) || payload.amount <= 0) {
      setNotice(tripTxErr, "Enter a valid description and amount > 0.", "error");
      return;
    }
    if (payload.category_id === ADD_NEW_CAT_VALUE) {
      setNotice(tripTxErr, "Save or cancel the new category first.", "error");
      return;
    }

    btnSaveTripTx.disabled = true;
    btnSaveTripTx.textContent = "Saving...";
    try {
      const client = await getClient();
      if (editingTripTxId) {
        const existing = tripExpenses.find((t) => t.id === editingTripTxId);
        if (!canEditTripTx(existing)) {
          setNotice(tripTxErr, "Only the person who paid for this expense can edit or delete it.", "error");
          return;
        }
        const { error } = await client.from("trip_expenses").update(payload).eq("id", editingTripTxId);
        if (error) throw error;
      } else {
        const { error } = await client.from("trip_expenses").insert(payload);
        if (error) throw error;
      }
      modalTripTx.hidden = true;
      await loadTripSnapshot();
    } catch (err) {
      setNotice(tripTxErr, err?.message || "Could not save expense.", "error");
    } finally {
      btnSaveTripTx.disabled = false;
      btnSaveTripTx.textContent = editingTripTxId ? "Update" : "Save";
    }
  });

  btnDeleteTripTx.addEventListener("click", async () => {
    if (!editingTripTxId) return;
    const existing = tripExpenses.find((t) => t.id === editingTripTxId);
    if (!canEditTripTx(existing)) {
      setNotice(tripTxErr, "Only the person who paid for this expense can edit or delete it.", "error");
      return;
    }
    if (!confirmDeleteTripTx) {
      confirmDeleteTripTx = true;
      btnDeleteTripTx.textContent = "Confirm?";
      return;
    }
    btnDeleteTripTx.disabled = true;
    try {
      const client = await getClient();
      const { error } = await client.from("trip_expenses").delete().eq("id", editingTripTxId);
      if (error) throw error;
      selectedTripTxId = null;
      modalTripTx.hidden = true;
      await loadTripSnapshot();
    } catch (err) {
      setNotice(tripTxErr, err?.message || "Could not delete expense.", "error");
      confirmDeleteTripTx = false;
      btnDeleteTripTx.textContent = "Delete";
    } finally {
      btnDeleteTripTx.disabled = false;
    }
  });

  return {
    onEnter(userId) {
      currentUserId = userId || currentUserId;
      if (activeTripId) {
        showSubScreen(subScreen === "charts" ? "charts" : "detail");
        loadTripSnapshot();
      } else {
        showSubScreen("list");
        loadTripsList();
      }
    },
    resetState() {
      currentUserId = null;
      activeTripId = null;
      tripSnapshot = null;
      trips = [];
      subScreen = "list";
      customRange = false;
      showSubScreen("list");
    }
  };
}
