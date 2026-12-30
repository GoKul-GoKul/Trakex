// Trakex Transactions, Categories, and SVG Charts module
// Uses ONE single-round-trip RPC (get_trakex_snapshot) to load totals,
// filtered transactions, category breakdown, daily series, categories,
// and available historical months in a single API request.

import { getClient } from "./auth.js?v=15";

const inrFormatter = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2
});

const inrCompactFormatter = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 0
});

export function formatINR(value) {
  const num = Number(value || 0);
  return inrFormatter.format(Number.isFinite(num) ? num : 0);
}

export function formatINRCompact(value) {
  const num = Number(value || 0);
  if (!Number.isFinite(num)) return "₹0";
  if (Math.abs(num) >= 100000) return `₹${(num / 100000).toFixed(1)}L`;
  if (Math.abs(num) >= 1000) return `₹${(num / 1000).toFixed(1)}k`;
  return inrCompactFormatter.format(num);
}

/* --------------------------------------------------------------------------
   Date Utilities (local-timezone safe YYYY-MM-DD strings)
   -------------------------------------------------------------------------- */
export function toISODate(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function getMonthKey(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

export function getMonthBoundsFromKey(monthKey) {
  const [yStr, mStr] = monthKey.split("-");
  const y = Number(yStr);
  const m = Number(mStr) - 1; // 0-indexed
  const start = new Date(y, m, 1);
  const end = new Date(y, m + 1, 0);
  return {
    startDate: toISODate(start),
    endDate: toISODate(end)
  };
}

export function formatMonthShort(monthKey) {
  const [yStr, mStr] = monthKey.split("-");
  const d = new Date(Number(yStr), Number(mStr) - 1, 1);
  return {
    month: d.toLocaleString("en-US", { month: "short" }),
    year: String(d.getFullYear())
  };
}

export function formatDisplayDate(isoDate) {
  if (!isoDate) return "";
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric"
  });
}

export function buildMonthStripKeys(availableMonths = []) {
  const now = new Date();
  const keys = new Set();

  // Always show previous 2 months and current month (current month last)
  for (let offset = -2; offset <= 0; offset += 1) {
    keys.add(getMonthKey(new Date(now.getFullYear(), now.getMonth() + offset, 1)));
  }

  // Include all historical months that have data in the DB
  for (const mk of availableMonths) {
    if (/^\d{4}-\d{2}$/.test(mk)) keys.add(mk);
  }

  return Array.from(keys).sort();
}

export function daysBetweenInclusive(startISO, endISO) {
  const [sy, sm, sd] = startISO.split("-").map(Number);
  const [ey, em, ed] = endISO.split("-").map(Number);
  const s = Date.UTC(sy, sm - 1, sd);
  const e = Date.UTC(ey, em - 1, ed);
  return Math.max(1, Math.round((e - s) / 86400000) + 1);
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/* --------------------------------------------------------------------------
   Supabase Data API (strictly scoped by RLS to the logged-in user)
   -------------------------------------------------------------------------- */
export async function fetchSnapshot(startDate, endDate) {
  const client = await getClient();
  if (!client) throw new Error("Unable to connect to Supabase.");

  const { data, error } = await client.rpc("get_trakex_snapshot", {
    p_start_date: startDate,
    p_end_date: endDate,
    p_as_of_date: toISODate(new Date())
  });
  if (error) throw error;
  return data;
}

export async function fetchCreditCardCycles(cardId) {
  const client = await getClient();
  if (!client) throw new Error("Unable to connect to Supabase.");

  const { data, error } = await client.rpc("get_cc_card_cycles", {
    p_card_id: cardId,
    p_as_of_date: toISODate(new Date())
  });
  if (error) throw error;
  return data;
}

export async function markCreditCardBillPaid({ cardId, cycleStart, cycleEnd }) {
  const client = await getClient();
  if (!client) throw new Error("Unable to connect to Supabase.");

  const { data, error } = await client.rpc("mark_cc_bill_paid", {
    p_card_id: cardId,
    p_cycle_start: cycleStart,
    p_cycle_end: cycleEnd,
    p_paid_date: toISODate(new Date())
  });
  if (error) throw error;
  return data;
}

// Calls deduplicated global RPC: returns the existing category if another user
// already added it (case-insensitive), or creates it once with an auto-assigned color.
export async function getOrCreateCategory(name) {
  const client = await getClient();
  if (!client) throw new Error("Unable to connect to Supabase.");

  const { data, error } = await client.rpc("get_or_create_category", {
    p_name: name.trim()
  });

  if (error) throw error;
  return data;
}

export async function createTransaction({
  description,
  category_id,
  type,
  amount,
  spent_date,
  payment_type = "cash",
  card_id = null
}) {
  const client = await getClient();
  if (!client) throw new Error("Unable to connect to Supabase.");

  const safePayType = ["cash", "upi", "card"].includes(payment_type) ? payment_type : "cash";

  const { data, error } = await client
    .from("transactions")
    .insert({
      description: description.trim(),
      category_id: category_id || null,
      type,
      amount: Number(amount),
      spent_date,
      payment_type: safePayType,
      card_id: safePayType === "card" ? card_id || null : null
    })
    .select("id")
    .single();

  if (error) throw error;
  return data;
}

export async function updateTransaction(
  id,
  { description, category_id, type, amount, spent_date, payment_type = "cash", card_id = null }
) {
  const client = await getClient();
  if (!client) throw new Error("Unable to connect to Supabase.");

  const safePayType = ["cash", "upi", "card"].includes(payment_type) ? payment_type : "cash";

  const { data, error } = await client
    .from("transactions")
    .update({
      description: description.trim(),
      category_id: category_id || null,
      type,
      amount: Number(amount),
      spent_date,
      payment_type: safePayType,
      card_id: safePayType === "card" ? card_id || null : null
    })
    .eq("id", id)
    .select("id")
    .single();

  if (error) throw error;
  return data;
}

export async function deleteTransaction(id) {
  const client = await getClient();
  if (!client) throw new Error("Unable to connect to Supabase.");

  const { error } = await client.from("transactions").delete().eq("id", id);
  if (error) throw error;
}

/* --------------------------------------------------------------------------
   Crisp Zero-Dependency SVG Charts (Pie/Donut + Daily Credit/Debit Bars)
   -------------------------------------------------------------------------- */
export function renderCategoryPie(svgContainer, legendContainer, byCategory = [], mode = "debit") {
  const modeLabel = mode === "credit" ? "Income" : mode === "cc" ? "CC Spends" : "Expense";
  const rows = (byCategory || [])
    .map((item) => ({
      name: item.category_name || "Misc",
      color: item.category_color || "#64748b",
      value: Number(mode === "credit" ? item.credit : item.debit) || 0,
      count: Number(item.tx_count || 0)
    }))
    .filter((r) => r.value > 0)
    .sort((a, b) => b.value - a.value);

  const total = rows.reduce((sum, r) => sum + r.value, 0);

  if (total <= 0) {
    svgContainer.innerHTML = `
      <div class="chart-empty-ring">
        <span>No ${escapeHtml(modeLabel.toLowerCase())} yet</span>
      </div>
    `;
    legendContainer.innerHTML = `<p class="chart-empty-note">Add a ${escapeHtml(modeLabel.toLowerCase())} entry in this range to see the breakdown.</p>`;
    return;
  }

  const size = 180;
  const cx = size / 2;
  const cy = size / 2;
  const r = 64;
  const circumference = 2 * Math.PI * r;
  let offset = 0;

  const slices = rows
    .map((row) => {
      const fraction = row.value / total;
      const dash = fraction * circumference;
      const seg = `
        <circle
          cx="${cx}"
          cy="${cy}"
          r="${r}"
          fill="none"
          stroke="${escapeHtml(row.color)}"
          stroke-width="28"
          stroke-dasharray="${dash.toFixed(2)} ${(circumference - dash).toFixed(2)}"
          stroke-dashoffset="${(-offset).toFixed(2)}"
          transform="rotate(-90 ${cx} ${cy})"
        >
          <title>${escapeHtml(row.name)}: ${escapeHtml(formatINR(row.value))} (${(fraction * 100).toFixed(1)}%)</title>
        </circle>
      `;
      offset += dash;
      return seg;
    })
    .join("");

  svgContainer.innerHTML = `
    <svg class="pie-svg" viewBox="0 0 ${size} ${size}" role="img" aria-label="${mode} by category pie chart">
      <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="var(--color-surface-subtle)" stroke-width="28" />
      ${slices}
      <text x="${cx}" y="${cy - 4}" text-anchor="middle" class="pie-center-label">${escapeHtml(modeLabel)}</text>
      <text x="${cx}" y="${cy + 14}" text-anchor="middle" class="pie-center-value">${escapeHtml(formatINRCompact(total))}</text>
    </svg>
  `;

  legendContainer.innerHTML = rows
    .map((row) => {
      const pct = ((row.value / total) * 100).toFixed(0);
      return `
        <div class="legend-row">
          <span class="legend-swatch" style="background:${escapeHtml(row.color)}"></span>
          <div class="legend-info">
            <div class="legend-top">
              <span class="legend-name">${escapeHtml(row.name)}</span>
              <span class="legend-pct">${pct}%</span>
            </div>
            <div class="legend-val">${escapeHtml(formatINR(row.value))}</div>
          </div>
        </div>
      `;
    })
    .join("");
}

export function renderDailyBars(container, dailySeries = []) {
  const rows = (dailySeries || []).map((d) => ({
    date: d.date,
    credit: Number(d.credit || 0),
    debit: Number(d.debit || 0)
  }));

  if (rows.length === 0) {
    container.innerHTML = `<div class="chart-empty-bar">No daily activity in the selected date range yet.</div>`;
    return;
  }

  // Cap visible bars to the latest 14 active days so labels stay crisp on phones
  const visible = rows.slice(-14);
  const maxVal = Math.max(
    1,
    ...visible.map((r) => Math.max(r.credit, r.debit))
  );

  const width = Math.max(300, visible.length * 42);
  const height = 164;
  const padTop = 18;
  const padBottom = 34;
  const plotH = height - padTop - padBottom;
  const groupW = width / visible.length;
  const barW = Math.min(12, Math.max(6, groupW * 0.28));

  const gridLines = [0, 0.5, 1]
    .map((frac) => {
      const y = padTop + plotH * (1 - frac);
      return `<line x1="0" y1="${y.toFixed(1)}" x2="${width}" y2="${y.toFixed(1)}" stroke="var(--color-border)" stroke-dasharray="${frac === 0 ? "0" : "3 4"}" stroke-width="1" />`;
    })
    .join("");

  const bars = visible
    .map((row, idx) => {
      const cx = idx * groupW + groupW / 2;
      const creditH = row.credit > 0 ? Math.max(3, (row.credit / maxVal) * plotH) : 0;
      const debitH = row.debit > 0 ? Math.max(3, (row.debit / maxVal) * plotH) : 0;
      const [, m, d] = row.date.split("-");
      const label = `${Number(d)}/${Number(m)}`;

      return `
        <g>
          ${
            creditH > 0
              ? `<rect x="${(cx - barW - 1.5).toFixed(1)}" y="${(padTop + plotH - creditH).toFixed(1)}" width="${barW}" height="${creditH.toFixed(1)}" rx="3" fill="var(--color-credit)">
                   <title>${escapeHtml(formatDisplayDate(row.date))} — Income: ${escapeHtml(formatINR(row.credit))}</title>
                 </rect>`
              : ""
          }
          ${
            debitH > 0
              ? `<rect x="${(cx + 1.5).toFixed(1)}" y="${(padTop + plotH - debitH).toFixed(1)}" width="${barW}" height="${debitH.toFixed(1)}" rx="3" fill="var(--color-debit)">
                   <title>${escapeHtml(formatDisplayDate(row.date))} — Expense: ${escapeHtml(formatINR(row.debit))}</title>
                 </rect>`
              : ""
          }
          <text x="${cx.toFixed(1)}" y="${height - 12}" text-anchor="middle" class="bar-axis-label">${label}</text>
        </g>
      `;
    })
    .join("");

  container.innerHTML = `
    <div class="bar-scroll">
      <svg class="bar-svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="Daily income and expense bar chart">
        ${gridLines}
        ${bars}
      </svg>
    </div>
    <div class="bar-key">
      <span><i style="background:var(--color-credit)"></i>Income</span>
      <span><i style="background:var(--color-debit)"></i>Expense</span>
      <span class="bar-key__max">Peak ${escapeHtml(formatINRCompact(maxVal))}</span>
    </div>
  `;
}

export function renderCycleTrendBars(container, items = []) {
  const rows = (items || []).slice(-12);
  if (!rows.length) {
    container.innerHTML = `<div class="chart-empty-bar">No statement cycles to compare yet.</div>`;
    return;
  }

  const maxVal = Math.max(1, ...rows.map((r) => Math.max(0, Number(r.value || 0))));
  const width = Math.max(280, rows.length * 56);
  const height = 156;
  const padTop = 22;
  const padBottom = 34;
  const plotH = height - padTop - padBottom;
  const groupW = width / rows.length;
  const barW = Math.min(26, Math.max(14, groupW * 0.48));

  const gridLines = [0, 0.5, 1]
    .map((frac) => {
      const y = padTop + plotH * (1 - frac);
      return `<line x1="0" y1="${y.toFixed(1)}" x2="${width}" y2="${y.toFixed(1)}" stroke="var(--color-border)" stroke-dasharray="${frac === 0 ? "0" : "3 4"}" stroke-width="1" />`;
    })
    .join("");

  const bars = rows
    .map((row, idx) => {
      const val = Math.max(0, Number(row.value || 0));
      const cx = idx * groupW + groupW / 2;
      const barH = val > 0 ? Math.max(4, (val / maxVal) * plotH) : 0;
      const color = row.isCurrent
        ? "var(--color-accent)"
        : row.isPaid
          ? "var(--color-credit)"
          : val > 0
            ? "var(--color-debit)"
            : "var(--color-border)";
      return `
        <g>
          ${
            barH > 0
              ? `<rect x="${(cx - barW / 2).toFixed(1)}" y="${(padTop + plotH - barH).toFixed(1)}" width="${barW}" height="${barH.toFixed(1)}" rx="5" fill="${color}">
                   <title>${escapeHtml(row.fullLabel)}: ${escapeHtml(formatINR(val))}</title>
                 </rect>
                 <text x="${cx.toFixed(1)}" y="${(padTop + plotH - barH - 5).toFixed(1)}" text-anchor="middle" class="bar-axis-label">${escapeHtml(formatINRCompact(val))}</text>`
              : ""
          }
          <text x="${cx.toFixed(1)}" y="${height - 12}" text-anchor="middle" class="bar-axis-label">${escapeHtml(row.label)}</text>
        </g>
      `;
    })
    .join("");

  container.innerHTML = `
    <div class="bar-scroll">
      <svg class="bar-svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="Credit card statement cycle trend">
        ${gridLines}
        ${bars}
      </svg>
    </div>
    <div class="bar-key">
      <span><i style="background:var(--color-accent)"></i>Current</span>
      <span><i style="background:var(--color-debit)"></i>Unpaid</span>
      <span><i style="background:var(--color-credit)"></i>Paid</span>
    </div>
  `;
}
