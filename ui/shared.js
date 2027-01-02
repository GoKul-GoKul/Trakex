// Shared helpers for Trakex Revolution UI (wired to real Supabase backend)
import { getClient, signOutUser } from "../js/auth.js?v=58";

// Register PWA service worker once per session (HTTPS / localhost only)
if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("../sw.js", { scope: "../" }).catch(() => {});
  }, { once: true });
}

// Detect Android Chrome / Samsung Internet so the Trakex | Tripex dock stays above the home button
if (typeof document !== "undefined" && /Android/i.test(navigator.userAgent || "")) {
  const isStandalone = window.matchMedia?.("(display-mode: standalone)").matches || navigator.standalone === true;
  document.documentElement.classList.add(isStandalone ? "is-android-pwa" : "is-android-browser");
}

export function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function showToast(msg, duration = 2200) {
  const el = document.getElementById("toast");
  if (!el) return;
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(window.__trakexToastTimer);
  window.__trakexToastTimer = setTimeout(() => el.classList.remove("show"), duration);
}

export function setNotice(el, message, type = "info") {
  if (!el) return;
  if (!message) {
    el.textContent = "";
    el.className = "ui-notice";
    return;
  }
  el.textContent = message;
  el.className = `ui-notice is-visible ui-notice--${type}`;
}

// Lightweight stale-while-revalidate cache (instant 0ms render on repeat visits)
const SWR_PREFIX = "trakex_swr_v1_";
const NAME_CACHE_PREFIX = "trakex_dispname_v1_";

export function readCache(key) {
  try {
    const raw = localStorage.getItem(SWR_PREFIX + key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}
export function writeCache(key, value) {
  try {
    localStorage.setItem(SWR_PREFIX + key, JSON.stringify(value));
  } catch {}
}
export function invalidateCache(prefix) {
  try {
    const full = SWR_PREFIX + prefix;
    for (let i = localStorage.length - 1; i >= 0; i -= 1) {
      const k = localStorage.key(i);
      if (k && k.startsWith(full)) localStorage.removeItem(k);
    }
  } catch {}
}
export function clearUserCache() {
  try {
    for (let i = localStorage.length - 1; i >= 0; i -= 1) {
      const k = localStorage.key(i);
      if (k && k.startsWith(SWR_PREFIX)) localStorage.removeItem(k);
    }
    for (let i = sessionStorage.length - 1; i >= 0; i -= 1) {
      const k = sessionStorage.key(i);
      if (k && k.startsWith(NAME_CACHE_PREFIX)) sessionStorage.removeItem(k);
    }
  } catch {}
}
export function setCachedDisplayName(userId, name) {
  if (!userId || !name) return;
  try {
    sessionStorage.setItem(NAME_CACHE_PREFIX + userId, String(name).trim());
  } catch {}
}
function getCachedDisplayName(userId) {
  if (!userId) return "";
  try {
    return sessionStorage.getItem(NAME_CACHE_PREFIX + userId) || "";
  } catch {
    return "";
  }
}

export async function requireAuth() {
  const client = await getClient();
  const { data } = await client.auth.getSession();
  const session = data?.session || null;
  if (!session?.user) {
    window.location.replace("./index.html");
    return null;
  }
  return session;
}

export async function getDisplayNameForUser(user) {
  if (!user) return "User";
  const cached = getCachedDisplayName(user.id);
  if (cached) return cached;
  try {
    const client = await getClient();
    const { data } = await client
      .from("user_accounts")
      .select("username, full_name")
      .eq("id", user.id)
      .maybeSingle();
    const full = (data?.full_name || "").trim();
    const uname = (data?.username || "").trim();
    const resolved = full || uname || user.user_metadata?.username || user.email?.split("@")[0] || "User";
    setCachedDisplayName(user.id, resolved);
    return resolved;
  } catch {
    return user.user_metadata?.username || user.email?.split("@")[0] || "User";
  }
}

export async function hydrateTopbar(session) {
  const user = session?.user;
  const signoutBtn = document.getElementById("btn-signout");
  if (signoutBtn && !signoutBtn.dataset.boundSignout) {
    signoutBtn.dataset.boundSignout = "1";
    signoutBtn.addEventListener("click", async (e) => {
      e.preventDefault();
      clearUserCache();
      try {
        navigator.serviceWorker?.controller?.postMessage({ type: "CLEAR_CACHE" });
      } catch {}
      try {
        await signOutUser();
      } catch {
        // Proceed to login screen even if network fails
      }
      window.location.href = "./index.html";
    });
  }

  const greetingEl = document.getElementById("hi-greeting");
  const initialEls = document.querySelectorAll("[data-account-initial]");
  if (!greetingEl && !initialEls.length) {
    return getCachedDisplayName(user?.id) || user?.user_metadata?.username || "User";
  }

  // Paint immediately from sessionStorage cache if available
  const cached = getCachedDisplayName(user?.id);
  const paintName = (n) => {
    const initial = (String(n || "U").trim()[0] || "U").toUpperCase();
    if (greetingEl) greetingEl.textContent = `Hi ${n}`;
    initialEls.forEach((el) => { el.textContent = initial; });
  };
  if (cached) {
    paintName(cached);
    return cached;
  }
  const name = await getDisplayNameForUser(user);
  paintName(name);
  return name;
}

// Vibrant persistent card gradient colors (shared across My Account & Credit Card Spends)
const CARD_COLOR_PALETTE = [
  "linear-gradient(135deg, #0B0D10 0%, #263238 100%)",
  "linear-gradient(135deg, #5B21B6 0%, #9333EA 52%, #EC4899 100%)",
  "linear-gradient(135deg, #0F766E 0%, #0EA5E9 100%)",
  "linear-gradient(135deg, #BE123C 0%, #F97316 100%)",
  "linear-gradient(135deg, #1E3A8A 0%, #3B82F6 100%)",
  "linear-gradient(135deg, #065F46 0%, #10B981 100%)",
  "linear-gradient(135deg, #92400E 0%, #F59E0B 100%)",
  "linear-gradient(135deg, #701A75 0%, #E11D48 100%)"
];
const CARD_COLOR_STORAGE = "trakex_card_colors_v1";

function loadCardColorMap() {
  try {
    return JSON.parse(localStorage.getItem(CARD_COLOR_STORAGE) || "{}") || {};
  } catch {
    return {};
  }
}

function saveCardColorMap(map) {
  try {
    localStorage.setItem(CARD_COLOR_STORAGE, JSON.stringify(map));
  } catch {}
}

function hashString(str) {
  let h = 0;
  for (let i = 0; i < str.length; i += 1) {
    h = (h * 31 + str.charCodeAt(i)) >>> 0;
  }
  return h;
}

export function getCardGradient(cardId) {
  const id = String(cardId || "");
  if (!id) return CARD_COLOR_PALETTE[0];
  const map = loadCardColorMap();
  if (map[id]) return map[id];
  const used = new Set(Object.values(map));
  let pick = CARD_COLOR_PALETTE.find((g) => !used.has(g));
  if (!pick) pick = CARD_COLOR_PALETTE[hashString(id) % CARD_COLOR_PALETTE.length];
  map[id] = pick;
  saveCardColorMap(map);
  return pick;
}

export function assignRandomCardGradient(cardId) {
  const id = String(cardId || "");
  if (!id) return CARD_COLOR_PALETTE[0];
  const map = loadCardColorMap();
  const used = new Set(Object.values(map));
  const pool = CARD_COLOR_PALETTE.filter((g) => !used.has(g));
  const source = pool.length ? pool : CARD_COLOR_PALETTE;
  const pick = source[Math.floor(Math.random() * source.length)];
  map[id] = pick;
  saveCardColorMap(map);
  return pick;
}

// Optional credit limit persisted locally per card so utilization bars work everywhere
const CARD_LIMIT_STORAGE = "trakex_card_limits_v1";

function loadCardLimitMap() {
  try {
    return JSON.parse(localStorage.getItem(CARD_LIMIT_STORAGE) || "{}") || {};
  } catch {
    return {};
  }
}

export function getCardLimit(cardId) {
  const map = loadCardLimitMap();
  const val = Number(map[String(cardId || "")] || 0);
  return Number.isFinite(val) && val > 0 ? val : 0;
}

export function setCardLimit(cardId, limit) {
  const id = String(cardId || "");
  if (!id) return;
  const map = loadCardLimitMap();
  const num = Number(limit || 0);
  if (Number.isFinite(num) && num > 0) map[id] = Math.round(num);
  else delete map[id];
  try {
    localStorage.setItem(CARD_LIMIT_STORAGE, JSON.stringify(map));
  } catch {}
}

// Shared compact multi-section filter bar: quick capsule chips + sleek chevron-down popover menu
export function renderFilterBar(container, { quickChips = [], sections = [], activeCount = 0 } = {}) {
  if (!container) return;
  const wasOpen = container.querySelector(".filter-dd-menu")?.classList.contains("open") || false;
  const allActive = activeCount === 0;

  const chipHtml = [
    `<button type="button" class="fchip ${allActive ? "active" : ""}" data-filter-clear="1">All${allActive ? "" : ` (${activeCount})`}</button>`,
    ...quickChips.map((chip) => `<button type="button" class="fchip ${chip.active ? "active" : ""}" data-fgroup="${escapeHtml(chip.group)}" data-fval="${escapeHtml(chip.value)}">${escapeHtml(chip.label)}</button>`)
  ].join("");

  const hasMenu = sections.some((s) => Array.isArray(s.items) && s.items.length > 0);
  const menuHtml = hasMenu ? `
    <div class="filter-dd-wrap">
      <button type="button" class="filter-dd-btn ${wasOpen ? "is-open" : ""} ${activeCount > 0 ? "has-active" : ""}" data-fdd-toggle aria-label="Open filters" title="Filters" aria-expanded="${wasOpen ? "true" : "false"}">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>
        ${activeCount > 0 ? `<span class="filter-dd-dot">${activeCount}</span>` : ""}
      </button>
      <div class="filter-dd-menu ${wasOpen ? "open" : ""}" role="menu">
        ${sections.filter((s) => s.items?.length).map((s) => `
          <div class="fdd-sec">
            <div class="fdd-lbl">${escapeHtml(s.label)}</div>
            ${s.items.map((it) => `
              <button type="button" class="fdd-item ${it.active ? "active" : ""}" data-fgroup="${escapeHtml(s.group)}" data-fval="${escapeHtml(it.value)}">
                <span>${escapeHtml(it.label)}</span>
                <span class="fdd-check">${it.active ? "✓" : ""}</span>
              </button>
            `).join("")}
          </div>
        `).join("")}
        ${activeCount > 0 ? `<button type="button" class="fdd-clear" data-filter-clear="1">Clear filters</button>` : ""}
      </div>
    </div>
  ` : "";

  container.innerHTML = `<div class="filter-chips">${chipHtml}</div>${menuHtml}`;
}

export function bindFilterBar(container, { onToggle, onClear }) {
  if (!container) return;
  container.addEventListener("click", (e) => {
    const toggleBtn = e.target.closest("[data-fdd-toggle]");
    if (toggleBtn) {
      e.stopPropagation();
      const menu = container.querySelector(".filter-dd-menu");
      const open = menu.classList.toggle("open");
      toggleBtn.classList.toggle("is-open", open);
      toggleBtn.setAttribute("aria-expanded", open ? "true" : "false");
      return;
    }
    const clearBtn = e.target.closest("[data-filter-clear]");
    if (clearBtn) {
      e.stopPropagation();
      onClear?.();
      return;
    }
    const item = e.target.closest("[data-fgroup]");
    if (item) {
      e.stopPropagation();
      onToggle?.(item.dataset.fgroup, item.dataset.fval);
    }
  });
  document.addEventListener("click", (e) => {
    if (!container.contains(e.target)) {
      const menu = container.querySelector(".filter-dd-menu");
      const btn = container.querySelector("[data-fdd-toggle]");
      menu?.classList.remove("open");
      btn?.classList.remove("is-open");
      btn?.setAttribute("aria-expanded", "false");
    }
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      const menu = container.querySelector(".filter-dd-menu");
      const btn = container.querySelector("[data-fdd-toggle]");
      menu?.classList.remove("open");
      btn?.classList.remove("is-open");
      btn?.setAttribute("aria-expanded", "false");
    }
  });
}

// Legacy alias kept for compatibility
export function renderMultiCatBar(container, allCategories, selectedSet, { extraChips = [] } = {}) {
  const cats = Array.from(new Set((allCategories || []).map((c) => String(c || "").trim()).filter(Boolean))).sort((a, b) => a.localeCompare(b));
  for (const s of Array.from(selectedSet)) {
    if (!cats.includes(s) && !extraChips.some((x) => x.value === s)) selectedSet.delete(s);
  }
  const quickChips = [
    ...extraChips.map((x) => ({ group: "cat", value: x.value, label: x.label, active: selectedSet.has(x.value) })),
    ...cats.slice(0, 6).map((name) => ({ group: "cat", value: name, label: name, active: selectedSet.has(name) }))
  ];
  renderFilterBar(container, {
    quickChips,
    sections: cats.length ? [{ label: "Categories", group: "cat", items: cats.map((name) => ({ value: name, label: name, active: selectedSet.has(name) })) }] : [],
    activeCount: selectedSet.size
  });
}

export function bindMultiCatBar(container, selectedSet, onChange) {
  bindFilterBar(container, {
    onToggle: (_group, val) => {
      if (selectedSet.has(val)) selectedSet.delete(val);
      else selectedSet.add(val);
      onChange();
    },
    onClear: () => {
      selectedSet.clear();
      onChange();
    }
  });
}

const INCOME_NAME_HINTS = new Set([
  "salary", "bonus", "income", "freelance", "business",
  "investments", "investment", "dividends", "dividend",
  "interest", "refunds", "refund", "cashback",
  "rental income", "gifts received", "allowance", "tripex settlement",
  "commission & tips", "reimbursement", "asset sale / resell",
  "pension / stipend", "money repaid", "lottery & rewards"
]);

export function inferCategoryType(cat) {
  const explicit = String(cat?.transaction_type || "").toLowerCase();
  if (explicit === "income" || explicit === "expense") return explicit;
  return INCOME_NAME_HINTS.has(String(cat?.name || "").trim().toLowerCase()) ? "income" : "expense";
}

export function filterCategoriesForType(categories, type = "expense") {
  const want = type === "credit" || type === "income" ? "income" : "expense";
  const hasExplicit = (categories || []).some((c) => c?.transaction_type === "income" || c?.transaction_type === "expense");
  const filtered = (categories || []).filter((c) => {
    const nm = String(c?.name || "").trim().toLowerCase();
    if (!hasExplicit && (nm === "misc" || nm === "miscellaneous")) return true;
    return inferCategoryType(c) === want;
  });
  // Deduplicate by lower(name) so duplicate Misc rows (income vs expense) never both appear
  const seen = new Set();
  const deduped = filtered.filter((c) => {
    const key = String(c?.name || "").trim().toLowerCase();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return deduped.sort((a, b) => {
    const aMisc = ["misc", "miscellaneous"].includes(String(a?.name || "").trim().toLowerCase()) ? 1 : 0;
    const bMisc = ["misc", "miscellaneous"].includes(String(b?.name || "").trim().toLowerCase()) ? 1 : 0;
    if (aMisc !== bMisc) return aMisc - bMisc;
    const so = Number(a?.sort_order ?? 50) - Number(b?.sort_order ?? 50);
    if (so !== 0) return so;
    return String(a?.name || "").localeCompare(String(b?.name || ""));
  });
}

export function attachSearchableSelect(selectEl, { placeholder = "Search category…" } = {}) {
  if (!selectEl) return { refresh: () => {} };
  if (selectEl.__catCombo) return selectEl.__catCombo;

  const wrap = document.createElement("div");
  wrap.className = "cat-combo";
  const inp = document.createElement("input");
  inp.type = "text";
  inp.className = "cat-combo-inp";
  inp.placeholder = placeholder;
  inp.autocomplete = "off";
  inp.setAttribute("role", "combobox");
  inp.setAttribute("aria-autocomplete", "list");
  inp.setAttribute("aria-expanded", "false");

  const listEl = document.createElement("div");
  listEl.className = "cat-combo-list hidden";
  listEl.setAttribute("role", "listbox");

  selectEl.style.display = "none";
  selectEl.parentNode.insertBefore(wrap, selectEl);
  wrap.appendChild(inp);
  wrap.appendChild(listEl);
  wrap.appendChild(selectEl);

  const getSelectedText = () => {
    const opt = selectEl.options[selectEl.selectedIndex];
    return opt ? opt.textContent : "";
  };

  function renderOptions(query = "") {
    const q = String(query || "").trim().toLowerCase();
    const opts = Array.from(selectEl.options).filter((o) => !q || o.textContent.toLowerCase().includes(q));
    if (!opts.length) {
      listEl.innerHTML = `<div class="cat-combo-empty">No matching categories</div>`;
      return;
    }
    listEl.innerHTML = opts.map((o) => {
      const isAct = o.value === selectEl.value;
      const vis = getCategoryVisual(o.textContent);
      return `<button type="button" class="cat-combo-opt ${isAct ? "active" : ""}" data-val="${escapeHtml(o.value)}" role="option" aria-selected="${isAct}"><span class="cat-combo-ico" style="background:${vis.bg}">${vis.ico}</span><span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHtml(o.textContent)}</span>${isAct ? `<span class="cat-combo-chk">✓</span>` : ""}</button>`;
    }).join("");
  }

  function openList(query = "") {
    renderOptions(query);
    listEl.classList.remove("hidden");
    inp.setAttribute("aria-expanded", "true");
    // Measure against enclosing .sheet (if any) so overflow-y:auto never clips top or bottom
    const rect = wrap.getBoundingClientRect();
    const sheetEl = wrap.closest(".sheet");
    const bound = sheetEl
      ? sheetEl.getBoundingClientRect()
      : { top: 0, bottom: window.innerHeight };
    const topLimit = Math.max(0, bound.top) + 12;
    const bottomLimit = Math.min(window.innerHeight, bound.bottom) - 12;
    const spaceBelow = bottomLimit - rect.bottom;
    const spaceAbove = rect.top - topLimit;
    const openUp = spaceBelow < 180 && spaceAbove > spaceBelow;
    listEl.classList.toggle("open-up", openUp);
    const maxH = Math.max(112, Math.min(220, (openUp ? spaceAbove : spaceBelow) - 10));
    listEl.style.maxHeight = `${Math.round(maxH)}px`;
  }

  function closeList() {
    listEl.classList.add("hidden");
    inp.setAttribute("aria-expanded", "false");
    inp.value = getSelectedText();
  }

  inp.addEventListener("focus", () => {
    inp.select();
    openList("");
  });
  inp.addEventListener("input", () => openList(inp.value));
  inp.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      closeList();
      inp.blur();
    } else if (e.key === "Enter" && !listEl.classList.contains("hidden")) {
      const first = listEl.querySelector(".cat-combo-opt");
      if (first) {
        e.preventDefault();
        selectEl.value = first.dataset.val;
        selectEl.dispatchEvent(new Event("change", { bubbles: true }));
        closeList();
        inp.blur();
      }
    }
  });
  listEl.addEventListener("mousedown", (e) => {
    const btn = e.target.closest(".cat-combo-opt");
    if (!btn) return;
    e.preventDefault();
    selectEl.value = btn.dataset.val;
    selectEl.dispatchEvent(new Event("change", { bubbles: true }));
    closeList();
    inp.blur();
  });
  inp.addEventListener("blur", () => {
    setTimeout(() => {
      if (!wrap.contains(document.activeElement)) closeList();
    }, 120);
  });

  const api = {
    refresh() {
      inp.value = getSelectedText();
      if (!listEl.classList.contains("hidden")) renderOptions("");
    }
  };
  selectEl.__catCombo = api;
  api.refresh();
  return api;
}

export function getCategoryVisual(catName = "", color = "") {
  const lower = String(catName || "").trim().toLowerCase();
  const c = (fallback) => color || fallback;

  // Expense categories
  if (lower.includes("tea") || lower.includes("coffee") || lower.includes("snack")) return { ico: "☕", bg: "#FEF3C7", col: c("#CA8A04") };
  if (lower.includes("food") || lower.includes("dining") || lower.includes("lunch") || lower.includes("dinner")) return { ico: "🍽️", bg: "#FFF3EE", col: c("#FF5C38") };
  if (lower.includes("grocer")) return { ico: "🛒", bg: "#ECFCCB", col: c("#65A30D") };
  if (lower.includes("fastag") || lower.includes("toll")) return { ico: "🛣️", bg: "#E0F2FE", col: c("#0369A1") };
  if (lower.includes("parking")) return { ico: "🅿️", bg: "#F1F5F9", col: c("#475569") };
  if (lower.includes("vehicle service") || lower.includes("repair")) return { ico: "🔧", bg: "#FEE2E2", col: c("#7F1D1D") };
  if (lower.includes("fuel") || lower.includes("petrol") || lower.includes("diesel")) return { ico: "⛽", bg: "#FFE4E6", col: c("#BE123C") };
  if (lower.includes("flight") || lower.includes("train")) return { ico: "✈️", bg: "#DBEAFE", col: c("#1E40AF") };
  if (lower.includes("public transport") || lower.includes("bus") || lower.includes("metro")) return { ico: "🚌", bg: "#CCFBF1", col: c("#0F5C63") };
  if (lower.includes("cab") || lower.includes("auto")) return { ico: "🚕", bg: "#CFFAFE", col: c("#0891B2") };
  if (lower.includes("activities") || lower.includes("sightsee")) return { ico: "🎟️", bg: "#F3E8FF", col: c("#7E22CE") };
  if (lower.includes("hotel")) return { ico: "🏨", bg: "#F3E8FF", col: c("#9333EA") };
  if (lower.includes("travel") || lower.includes("stay")) return { ico: "🧳", bg: "#EFEAFF", col: c("#6D28D9") };
  if (lower.includes("rent") && !lower.includes("rental")) return { ico: "🏠", bg: "#EFEAFF", col: c("#7C3AED") };
  if (lower.includes("clothing") || lower.includes("accessor")) return { ico: "👕", bg: "#FCE7F3", col: c("#BE185D") };
  if (lower.includes("shopping")) return { ico: "🛍️", bg: "#E0F2FE", col: c("#0284C7") };
  if (lower.includes("mobile") || lower.includes("internet") || lower.includes("wifi")) return { ico: "📶", bg: "#E0F2FE", col: c("#0284C7") };
  if (lower.includes("electricity") || lower.includes("water")) return { ico: "💡", bg: "#CCFBF1", col: c("#0F766E") };
  if (lower.includes("credit card")) return { ico: "💳", bg: "#FEF3C7", col: c("#B45309") };
  if (lower.includes("bill") || lower.includes("utilit")) return { ico: "🧾", bg: "#F1F5F9", col: c("#475569") };
  if (lower.includes("subscription")) return { ico: "🔁", bg: "#FCE7F3", col: c("#EC4899") };
  if (lower.includes("alcohol") || lower.includes("nightlife")) return { ico: "🍸", bg: "#F3E8FF", col: c("#6B21A8") };
  if (lower.includes("entertain") || lower.includes("movie")) return { ico: "🎬", bg: "#FCE7F3", col: c("#DB2777") };
  if (lower.includes("pharmacy") || lower.includes("medicine")) return { ico: "💊", bg: "#FFE4E6", col: c("#E11D48") };
  if (lower.includes("health") || lower.includes("medical")) return { ico: "🏥", bg: "#FEE2E2", col: c("#DC2626") };
  if (lower.includes("fitness") || lower.includes("sport") || lower.includes("gym")) return { ico: "🏋️", bg: "#FFEDD5", col: c("#EA580C") };
  if (lower.includes("education") || lower.includes("course") || lower.includes("book")) return { ico: "📚", bg: "#DBEAFE", col: c("#2563EB") };
  if (lower.includes("personal care") || lower.includes("salon")) return { ico: "🧴", bg: "#FAE8FF", col: c("#C026D3") };
  if (lower.includes("electronic") || lower.includes("gadget")) return { ico: "💻", bg: "#DBEAFE", col: c("#1D4ED8") };
  if (lower.includes("laundry") || lower.includes("dry clean")) return { ico: "🧺", bg: "#CFFAFE", col: c("#0891B2") };
  if (lower.includes("domestic") || lower.includes("maid")) return { ico: "🧹", bg: "#ECFCCB", col: c("#65A30D") };
  if (lower.includes("home") || lower.includes("maintenance")) return { ico: "🏡", bg: "#FEF3C7", col: c("#B45309") };
  if (lower.includes("family") || lower.includes("kid")) return { ico: "👨‍👩‍👧", bg: "#FAE8FF", col: c("#D946EF") };
  if (lower.includes("insurance")) return { ico: "🛡️", bg: "#E2E8F0", col: c("#334155") };
  if (lower.includes("emi") || lower.includes("loan")) return { ico: "🏦", bg: "#FEE2E2", col: c("#991B1B") };
  if (lower.includes("gifts received")) return { ico: "🎀", bg: "#FCE7F3", col: c("#DB2777") };
  if (lower.includes("gift") || lower.includes("donat")) return { ico: "🎁", bg: "#FFE4E6", col: c("#E11D48") };
  if (lower.includes("pet")) return { ico: "🐾", bg: "#FEF3C7", col: c("#D97706") };
  if (lower.includes("stationery") || lower.includes("office")) return { ico: "📎", bg: "#E2E8F0", col: c("#334155") };
  if (lower.includes("bank charge") || lower.includes("fee")) return { ico: "🏧", bg: "#F4F4F5", col: c("#71717A") };
  if (lower.includes("tax")) return { ico: "🏛️", bg: "#F4F4F5", col: c("#52525B") };
  if (lower.includes("lending") || lower.includes("given")) return { ico: "🤝", bg: "#FEE2E2", col: c("#B91C1C") };
  if (lower.includes("sip")) return { ico: "📊", bg: "#DCFCE7", col: c("#15803D") };

  // Income categories
  if (lower.includes("tripex")) return { ico: "🤝", bg: "#EEF2FF", col: c("#4F46E5") };
  if (lower.includes("salary")) return { ico: "💼", bg: "#ECFDF5", col: c("#059669") };
  if (lower.includes("bonus")) return { ico: "🎉", bg: "#D1FAE5", col: c("#10B981") };
  if (lower.includes("freelance")) return { ico: "🧑‍💻", bg: "#CCFBF1", col: c("#0D9488") };
  if (lower.includes("business")) return { ico: "🏢", bg: "#E0F2FE", col: c("#0284C7") };
  if (lower.includes("dividend")) return { ico: "🪙", bg: "#DCFCE7", col: c("#15803D") };
  if (lower.includes("investment")) return { ico: "📈", bg: "#DCFCE7", col: c("#16A34A") };
  if (lower.includes("interest")) return { ico: "💹", bg: "#CCFBF1", col: c("#0F766E") };
  if (lower.includes("rental income")) return { ico: "🏘️", bg: "#CFFAFE", col: c("#0891B2") };
  if (lower.includes("refund")) return { ico: "↩️", bg: "#DBEAFE", col: c("#2563EB") };
  if (lower.includes("reimburse")) return { ico: "🧾", bg: "#E0F2FE", col: c("#0284C7") };
  if (lower.includes("cashback")) return { ico: "✨", bg: "#F3E8FF", col: c("#7C3AED") };
  if (lower.includes("commission") || lower.includes("tip")) return { ico: "💵", bg: "#ECFDF5", col: c("#059669") };
  if (lower.includes("asset sale") || lower.includes("resell")) return { ico: "🏷️", bg: "#CCFBF1", col: c("#0D9488") };
  if (lower.includes("pension") || lower.includes("stipend")) return { ico: "🎓", bg: "#DCFCE7", col: c("#16A34A") };
  if (lower.includes("money repaid")) return { ico: "💰", bg: "#CCFBF1", col: c("#0F766E") };
  if (lower.includes("lottery") || lower.includes("reward")) return { ico: "🏆", bg: "#F3E8FF", col: c("#7C3AED") };
  if (lower.includes("allowance")) return { ico: "👛", bg: "#ECFCCB", col: c("#65A30D") };
  if (lower.includes("income")) return { ico: "💰", bg: "#ECFDF5", col: c("#059669") };

  return { ico: "📦", bg: "#EFECE5", col: c("#64748B") };
}

export function setupPasswordAutoHide() {
  const AUTO_HIDE_MS = 5000;
  const timers = new Map();

  function hideBtn(btn) {
    const id = btn.dataset.togglePw;
    const prev = timers.get(id);
    if (prev) {
      clearTimeout(prev);
      timers.delete(id);
    }
    const input = document.getElementById(id);
    if (input) input.type = "password";
    btn.setAttribute("aria-pressed", "false");
    btn.setAttribute("aria-label", "Show password");
  }

  function hideAll() {
    document.querySelectorAll("[data-toggle-pw]").forEach(hideBtn);
  }

  document.querySelectorAll("[data-toggle-pw]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.dataset.togglePw;
      const input = document.getElementById(id);
      if (!input) return;
      if (input.type === "password") {
        input.type = "text";
        btn.setAttribute("aria-pressed", "true");
        btn.setAttribute("aria-label", "Hide password");
        const prev = timers.get(id);
        if (prev) clearTimeout(prev);
        timers.set(id, setTimeout(() => hideBtn(btn), AUTO_HIDE_MS));
      } else {
        hideBtn(btn);
      }
    });
  });

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) hideAll();
  });
  document.addEventListener("submit", hideAll);
  return hideAll;
}

// Shared PWA Install helper (Android beforeinstallprompt + iOS Add to Home Screen guide)
let __deferredInstallPrompt = null;
const __isStandaloneApp = () =>
  window.matchMedia?.("(display-mode: standalone)").matches || navigator.standalone === true;
const __isIOSDevice = () =>
  /iP(hone|ad|od)/i.test(navigator.userAgent || "") ||
  (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    __deferredInstallPrompt = e;
    document.querySelectorAll("[data-install-btn]").forEach((btn) => {
      if (!__isStandaloneApp()) btn.classList.remove("hidden");
    });
  });
  window.addEventListener("appinstalled", () => {
    __deferredInstallPrompt = null;
    document.querySelectorAll("[data-install-btn]").forEach((btn) => btn.classList.add("hidden"));
    showToast("Trakex installed ✓");
  });
}

function openIosInstallGuide() {
  let modal = document.getElementById("ios-install-sheet");
  let scrim = document.getElementById("ios-install-scrim");
  if (!modal) {
    scrim = document.createElement("div");
    scrim.id = "ios-install-scrim";
    scrim.className = "scrim";
    modal = document.createElement("section");
    modal.id = "ios-install-sheet";
    modal.className = "sheet";
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "true");
    modal.setAttribute("aria-label", "Add Trakex to Home Screen");
    modal.innerHTML = `
      <div class="grabber"></div>
      <div class="sh-head">
        <h2>Save to Home Screen</h2>
        <button class="sh-close" type="button" id="ios-install-close" aria-label="Close">&times;</button>
      </div>
      <p style="font-size:12.5px;color:var(--ink-2);line-height:1.45">Install <b>Trakex</b> on your iPhone or iPad for full-screen app experience:</p>
      <div style="display:flex;flex-direction:column;gap:9px;font-size:13px;color:var(--ink)">
        <div style="display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:14px;background:var(--bg)">
          <span style="width:24px;height:24px;border-radius:50%;background:var(--ink);color:#fff;display:grid;place-items:center;font-size:11px;font-weight:800;flex-shrink:0">1</span>
          <span>Tap the <b>Share</b> button in Safari's toolbar</span>
        </div>
        <div style="display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:14px;background:var(--bg)">
          <span style="width:24px;height:24px;border-radius:50%;background:var(--ink);color:#fff;display:grid;place-items:center;font-size:11px;font-weight:800;flex-shrink:0">2</span>
          <span>Scroll down and tap <b>Add to Home Screen</b></span>
        </div>
        <div style="display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:14px;background:var(--bg)">
          <span style="width:24px;height:24px;border-radius:50%;background:var(--ink);color:#fff;display:grid;place-items:center;font-size:11px;font-weight:800;flex-shrink:0">3</span>
          <span>Tap <b>Add</b> in the top right corner</span>
        </div>
      </div>
      <button type="button" class="btn-primary" id="ios-install-ok">Got it</button>
    `;
    const host = document.querySelector(".device") || document.body;
    host.appendChild(scrim);
    host.appendChild(modal);
    const close = () => {
      scrim.classList.remove("open");
      modal.classList.remove("open");
    };
    scrim.addEventListener("click", close);
    modal.querySelector("#ios-install-close").addEventListener("click", close);
    modal.querySelector("#ios-install-ok").addEventListener("click", close);
  }
  scrim.classList.add("open");
  modal.classList.add("open");
}

export function setupInstallButton(buttonEl) {
  if (!buttonEl) return;
  buttonEl.setAttribute("data-install-btn", "1");
  const isIOS = __isIOSDevice();
  if (__isStandaloneApp()) {
    buttonEl.classList.add("hidden");
    return;
  }
  // Show when the browser supports native install prompt OR on iOS Safari
  if (__deferredInstallPrompt || isIOS) {
    buttonEl.classList.remove("hidden");
    if (isIOS) {
      const lbl = buttonEl.querySelector("[data-install-lbl]");
      if (lbl) lbl.textContent = "Add to Home Screen";
    }
  } else {
    buttonEl.classList.add("hidden");
  }
  buttonEl.addEventListener("click", async () => {
    if (__isStandaloneApp()) {
      buttonEl.classList.add("hidden");
      return;
    }
    if (__deferredInstallPrompt) {
      try {
        __deferredInstallPrompt.prompt();
        const choice = await __deferredInstallPrompt.userChoice;
        if (choice?.outcome === "accepted") {
          buttonEl.classList.add("hidden");
        }
      } catch {}
      __deferredInstallPrompt = null;
      return;
    }
    if (isIOS) {
      openIosInstallGuide();
    }
  });
}

export function buildTreemapHtml(entries, sum) {
  const valid = (entries || []).filter((e) => e && Number(e[1] || 0) > 0);
  const total = sum > 0 ? sum : valid.reduce((s, e) => s + Number(e[1] || 0), 0);
  const box = (entry, bg, h, extraStyle = "") => {
    if (!entry) return "";
    const [c, v] = entry;
    const pct = total > 0 ? Math.round((Number(v) / total) * 100) : 0;
    return `<div class="tm-box" style="background:${bg};min-height:${h}px;${extraStyle}"><span>${escapeHtml(c)} · ${pct}%</span><b>₹${Math.round(Number(v)).toLocaleString("en-IN")}</b></div>`;
  };
  if (!valid.length) return `<div style="grid-column:1/-1;font-size:12px;color:var(--ink-3);padding:24px;text-align:center">No expense data yet</div>`;
  if (valid.length === 1) {
    return box(valid[0], "var(--ink)", 118, "grid-column:1 / -1;");
  }
  if (valid.length === 2) {
    return `${box(valid[0], "var(--ink)", 118)}${box(valid[1], "var(--prism)", 118)}`;
  }
  return `
    <div class="tm-col">${box(valid[0], "var(--ink)", 132)}</div>
    <div class="tm-col">${box(valid[1], "var(--prism)", 68)}${box(valid[2], "#0EA5E9", 56)}</div>
  `;
}

export function buildDonutSvg(entries, sum, size = 116) {
  const c = size / 2;
  const r = size * 0.36;
  const pt = (a) => [c + r * Math.cos(a), c + r * Math.sin(a)];
  let ang = -Math.PI / 2;
  let out = `<circle cx="${c}" cy="${c}" r="${r}" fill="none" stroke="#EFECE5" stroke-width="15"/>`;
  entries.forEach(([, val, col]) => {
    const frac = sum > 0 ? val / sum : 0;
    if (frac >= 0.999) {
      out += `<circle cx="${c}" cy="${c}" r="${r}" fill="none" stroke="${col}" stroke-width="15"/>`;
    } else if (frac > 0.005) {
      const end = ang + frac * Math.PI * 2 - 0.04;
      const [x1, y1] = pt(ang);
      const [x2, y2] = pt(end);
      out += `<path d="M ${x1.toFixed(2)} ${y1.toFixed(2)} A ${r} ${r} 0 ${frac > 0.5 ? 1 : 0} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}" fill="none" stroke="${col}" stroke-width="15"/>`;
      ang += frac * Math.PI * 2;
    }
  });
  return out;
}
