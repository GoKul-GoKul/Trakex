import {
  adminConfirmUserEmail,
  adminCreateUser,
  adminDeleteUser,
  adminListUsers,
  adminResetUserPassword,
  fetchUserAccount,
  getConfig,
  getCurrentSession,
  getPasswordChecks,
  getRememberedUser,
  isAdminUser,
  isUsernameAvailable,
  onAuthChange,
  resolveDisplayName,
  sendPasswordReset,
  setRememberedUser,
  signInWithIdentifier,
  signOutUser,
  signUpWithUsername,
  validatePassword,
  validateUsername
} from "./auth.js?v=15";

import { createTrakexController } from "./trakex-ui.js?v=51";
import { createTripexController } from "./tripex.js?v=51";
import { createAccountController } from "./account-ui.js?v=32";

const THEME_STORAGE_KEY = "trakex_theme";
const VALID_THEMES = ["teal-amber", "royal-violet", "crimson-gold"];
const DEFAULT_THEME = "teal-amber";

const appStage = document.querySelector(".app-stage");
const appCard = document.querySelector(".app-card");
const screens = {
  welcome: document.getElementById("screen-welcome"),
  auth: document.getElementById("screen-auth"),
  home: document.getElementById("screen-home"),
  admin: document.getElementById("screen-admin"),
  account: document.getElementById("screen-account")
};

// Auth DOM
const authHeading = document.getElementById("auth-heading");
const authForm = document.getElementById("auth-form");
const authNotice = document.getElementById("auth-notice");
const greetingCard = document.getElementById("greeting-card");
const greetingAvatar = document.getElementById("greeting-avatar");
const greetingHello = document.getElementById("greeting-hello");
const greetingSub = document.getElementById("greeting-email");
const btnSwitchAccount = document.getElementById("btn-switch-account");
const fieldUsername = document.getElementById("field-username");
const labelUsername = document.getElementById("label-username");
const inputUsername = document.getElementById("input-username");
const usernameHint = document.getElementById("username-hint");
const fieldEmail = document.getElementById("field-email");
const inputEmail = document.getElementById("input-email");
const fieldPassword = document.getElementById("field-password");
const inputPassword = document.getElementById("input-password");
const passwordRulesEl = document.getElementById("password-rules");
const pwRuleEls = document.querySelectorAll("[data-pw-rule]");
const fieldConfirm = document.getElementById("field-confirm");
const inputConfirm = document.getElementById("input-confirm");
const formMeta = document.getElementById("form-meta");
const inputRemember = document.getElementById("input-remember");
const btnSubmit = document.getElementById("btn-submit");
const authSwitchPrompt = document.getElementById("auth-switch-prompt");
const btnSwitchMode = document.getElementById("btn-switch-mode");
const userDisplayPill = document.getElementById("user-display-pill");
const userDisplayName = document.getElementById("user-display-name");
const btnGoAdmin = document.getElementById("btn-go-admin");
const btnAdminRefresh = document.getElementById("btn-admin-refresh");
const themeSwatches = document.querySelectorAll("[data-set-theme]");

// Admin DOM
const adminNotice = document.getElementById("admin-notice");
const statTotalUsers = document.getElementById("stat-total-users");
const statActiveUsers = document.getElementById("stat-active-users");
const statConfirmedUsers = document.getElementById("stat-confirmed-users");
const adminSearch = document.getElementById("admin-search");
const adminUsersTbody = document.getElementById("admin-users-tbody");

// Admin Modals
const modalAddUser = document.getElementById("modal-add-user");
const formAddUser = document.getElementById("form-add-user");
const addUserError = document.getElementById("add-user-error");
const btnSubmitAddUser = document.getElementById("btn-submit-add-user");

const modalResetPass = document.getElementById("modal-reset-password");
const formResetPass = document.getElementById("form-reset-password");
const resetUserDesc = document.getElementById("reset-user-desc");
const resetPassError = document.getElementById("reset-pass-error");
const resetNewPassword = document.getElementById("reset-new-password");
const btnSubmitResetPass = document.getElementById("btn-submit-reset-pass");

const modalDeleteUser = document.getElementById("modal-delete-user");
const deleteUserDesc = document.getElementById("delete-user-desc");
const deleteUserError = document.getElementById("delete-user-error");
const btnConfirmDeleteUser = document.getElementById("btn-confirm-delete-user");

let authMode = "signin"; // "signin" | "signup" | "forgot"
let rememberedUser = null;
let useRememberedSignIn = false;
let currentUserId = null;
let currentUser = null;
let currentDisplayName = "Signed in";
let cachedAdminUsers = [];
let targetUserForAction = null;
let isLoadingAdmin = false;

const { isConfigured } = getConfig();
const tripexUI = createTripexController();
const trakexUI = createTrakexController({
  onOpenTripex: () => tripexUI.onEnter(currentUserId),
  onResetTripex: () => tripexUI.resetState()
});
const accountUI = createAccountController({
  onBackHome: () => enterHomeScreen(),
  onSignOut: () => handleSignOut(),
  onAccountDeleted: () => {
    setRememberedUser(null, false);
    rememberedUser = null;
    useRememberedSignIn = false;
    handleSignOut({
      notice: "Your account and all associated data have been permanently deleted.",
      noticeType: "success"
    });
  },
  onProfileUpdated: ({ username, fullName, email }) => {
    const display = (fullName || "").trim() || username || email?.split("@")[0] || "Signed in";
    currentDisplayName = display;
    userDisplayName.textContent = display;
    if (getRememberedUser()) {
      setRememberedUser({ email, username, fullName }, true);
    }
  }
});

/* --------------------------------------------------------------------------
   Dynamic Theme Helper
   -------------------------------------------------------------------------- */
function applyTheme(themeName) {
  const next = VALID_THEMES.includes(themeName) ? themeName : DEFAULT_THEME;
  document.documentElement.setAttribute("data-theme", next);

  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    const primary = getComputedStyle(document.documentElement)
      .getPropertyValue("--color-primary")
      .trim();
    if (primary) metaTheme.setAttribute("content", primary);
  }

  themeSwatches.forEach((btn) => {
    btn.setAttribute("aria-pressed", String(btn.dataset.setTheme === next));
  });

  try {
    localStorage.setItem(THEME_STORAGE_KEY, next);
  } catch {
    // Ignore storage errors
  }
}

window.TrakexTheme = {
  set: applyTheme,
  get: () => document.documentElement.getAttribute("data-theme") || DEFAULT_THEME
};

/* --------------------------------------------------------------------------
   Screen Navigation & Notices
   -------------------------------------------------------------------------- */
function showScreen(name) {
  hideAllPasswordFields();
  Object.entries(screens).forEach(([key, el]) => {
    el.classList.toggle("is-active", key === name);
  });
  appStage.dataset.screen = name;
  appCard.classList.toggle("is-wide", name === "admin");
  appCard.classList.toggle("is-home", name === "home" || name === "account");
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

function showNotice(message, type = "info") {
  setNotice(authNotice, message, type);
}

function showAdminNotice(message, type = "info") {
  setNotice(adminNotice, message, type);
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatDate(iso) {
  if (!iso) return "Never";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short"
  });
}

/* --------------------------------------------------------------------------
   Auth UI State
   -------------------------------------------------------------------------- */
function setUsernameHint(text = "", type = "") {
  if (!text) {
    usernameHint.textContent = "";
    usernameHint.className = "rule-hint";
    usernameHint.hidden = true;
    return;
  }
  usernameHint.textContent = text;
  usernameHint.className = `rule-hint${type ? ` is-${type}` : ""}`;
  usernameHint.hidden = false;
}

function updateSignupPasswordChecklist() {
  const checks = getPasswordChecks(inputPassword.value);
  pwRuleEls.forEach((el) => {
    const key = el.dataset.pwRule;
    el.classList.toggle("is-ok", Boolean(checks[key]));
  });
}

function updateRememberedGreetingUI() {
  const showGreeting = authMode === "signin" && useRememberedSignIn && Boolean(rememberedUser);
  greetingCard.hidden = !showGreeting;

  if (showGreeting) {
    const loginName = rememberedUser.username || rememberedUser.email.split("@")[0];
    const displayName = rememberedUser.fullName || loginName;
    greetingAvatar.textContent = displayName.charAt(0).toUpperCase() || "U";
    greetingHello.textContent = `Welcome back, ${displayName}`;
    greetingSub.textContent = "Enter your password to continue";
    fieldUsername.hidden = true;
    inputUsername.required = false;
    inputUsername.value = loginName;
  } else if (authMode === "signin") {
    fieldUsername.hidden = false;
    inputUsername.required = true;
  }
}

function setAuthMode(mode, { keepNotice = false } = {}) {
  hideAllPasswordFields();
  authMode = mode;
  rememberedUser = getRememberedUser();
  useRememberedSignIn = mode === "signin" && Boolean(rememberedUser);

  if (!keepNotice) {
    showNotice("");
  }

  if (mode === "signin") {
    authHeading.textContent = "Sign in";
    labelUsername.textContent = "Username";
    inputUsername.placeholder = "Enter your username";
    fieldUsername.hidden = false;
    inputUsername.required = true;
    fieldEmail.hidden = true;
    inputEmail.required = false;
    fieldPassword.hidden = false;
    inputPassword.required = true;
    inputPassword.autocomplete = "current-password";
    inputPassword.placeholder = "Enter your password";
    fieldConfirm.hidden = true;
    inputConfirm.required = false;
    formMeta.hidden = false;
    btnSubmit.textContent = "Sign in";
    authSwitchPrompt.textContent = "Don't have an Account?";
    btnSwitchMode.textContent = "Sign up";
    passwordRulesEl.hidden = true;
    setUsernameHint("");
    updateRememberedGreetingUI();
  } else if (mode === "signup") {
    authHeading.textContent = "Sign up";
    greetingCard.hidden = true;
    labelUsername.textContent = "Username";
    inputUsername.placeholder = "Letters & numbers, no spaces";
    fieldUsername.hidden = false;
    inputUsername.required = true;
    fieldEmail.hidden = false;
    inputEmail.required = true;
    fieldPassword.hidden = false;
    inputPassword.required = true;
    inputPassword.autocomplete = "new-password";
    inputPassword.placeholder = "Create a strong password";
    fieldConfirm.hidden = false;
    inputConfirm.required = true;
    formMeta.hidden = true;
    btnSubmit.textContent = "Create account";
    authSwitchPrompt.textContent = "Already have an Account?";
    btnSwitchMode.textContent = "Sign in";
    passwordRulesEl.hidden = false;
    updateSignupPasswordChecklist();
    setUsernameHint("3–30 characters: letters and numbers only, no spaces.");
  } else {
    authHeading.textContent = "Reset password";
    greetingCard.hidden = true;
    labelUsername.textContent = "Username or Email";
    inputUsername.placeholder = "Enter your username or email";
    fieldUsername.hidden = false;
    inputUsername.required = true;
    fieldEmail.hidden = true;
    inputEmail.required = false;
    fieldPassword.hidden = true;
    inputPassword.required = false;
    fieldConfirm.hidden = true;
    inputConfirm.required = false;
    formMeta.hidden = true;
    btnSubmit.textContent = "Send reset link";
    authSwitchPrompt.textContent = "Remembered your password?";
    btnSwitchMode.textContent = "Sign in";
    passwordRulesEl.hidden = true;
    setUsernameHint("");
  }
}

function enterHomeScreen() {
  userDisplayName.textContent = currentDisplayName || "Signed in";
  btnGoAdmin.hidden = !isAdminUser(currentUser);
  showScreen("home");
  trakexUI.onEnterHome();
}

function enterSignedInDestination(user, displayLabel) {
  currentUser = user || null;
  currentUserId = user?.id || null;
  currentDisplayName = displayLabel || user?.email?.split("@")[0] || "Signed in";
  userDisplayName.textContent = currentDisplayName;
  btnGoAdmin.hidden = !isAdminUser(currentUser);

  if (isAdminUser(user)) {
    showScreen("admin");
    loadAdminDashboard();
  } else {
    showScreen("home");
    trakexUI.onEnterHome();
  }
}

function focusFirstAuthField() {
  if (authMode === "signin" && useRememberedSignIn) {
    inputPassword.focus();
  } else {
    inputUsername.focus();
  }
}

/* --------------------------------------------------------------------------
   Admin Dashboard Logic
   -------------------------------------------------------------------------- */
function openModal(modal) {
  modal.hidden = false;
}

function closeModal(modal) {
  modal.hidden = true;
}

function renderAdminUsers() {
  const query = adminSearch.value.trim().toLowerCase();
  const filtered = cachedAdminUsers.filter((u) => {
    if (!query) return true;
    return (
      u.username.toLowerCase().includes(query) ||
      (u.full_name || "").toLowerCase().includes(query) ||
      u.email.toLowerCase().includes(query) ||
      u.id.toLowerCase().includes(query)
    );
  });

  if (filtered.length === 0) {
    adminUsersTbody.innerHTML = `<tr><td colspan="7" class="users-empty">${
      query ? "No accounts match your search." : "No user accounts found."
    }</td></tr>`;
    return;
  }

  adminUsersTbody.innerHTML = filtered
    .map((u) => {
      const displayName = u.full_name || u.display_name || u.username || u.email || "User";
      const initial = displayName.charAt(0).toUpperCase();
      const shortId = `${u.id.slice(0, 8)}…`;
      const isSelf = u.id === currentUserId;
      const rolePill =
        u.role === "admin"
          ? `<span class="pill pill--admin">Admin</span>`
          : `<span class="pill pill--user">User</span>`;
      const confirmPill = u.email_confirmed
        ? `<span class="pill pill--ok">Confirmed</span>`
        : `<span class="pill pill--pending">Pending</span>`;

      return `
        <tr>
          <td data-label="User">
            <div class="user-cell">
              <div class="user-cell__avatar" aria-hidden="true">${escapeHtml(initial)}</div>
              <div>
                <div class="user-cell__name">${escapeHtml(displayName)}${
                  u.full_name ? ` <span style="font-weight:600;color:var(--color-text-muted);font-size:0.74rem">@${escapeHtml(u.username)}</span>` : ""
                }</div>
                <div class="user-cell__meta">${rolePill}${confirmPill}</div>
              </div>
            </div>
          </td>
          <td data-label="Email">${escapeHtml(u.email)}</td>
          <td data-label="User ID">
            <button type="button" class="id-chip" data-copy-id="${escapeHtml(u.id)}" title="Click to copy full ID: ${escapeHtml(u.id)}">
              ${escapeHtml(shortId)}
            </button>
          </td>
          <td data-label="Password">
            <div class="pass-cell">
              <button
                type="button"
                class="pill pill--user pill--btn"
                data-explain-encrypted="${escapeHtml(u.username)}"
                title="One-way bcrypt hash — click for details"
              >
                Encrypted
              </button>
              <button type="button" class="btn-xs" data-reset-user="${escapeHtml(u.id)}">Reset</button>
            </div>
          </td>
          <td data-label="Created">${escapeHtml(formatDate(u.created_at))}</td>
          <td data-label="Last used">${escapeHtml(formatDate(u.last_sign_in_at))}</td>
          <td data-label="Actions">
            <div class="row-actions">
              ${
                !u.email_confirmed
                  ? `<button type="button" class="btn-xs" data-confirm-user="${escapeHtml(u.id)}">Confirm</button>`
                  : ""
              }
              <button type="button" class="btn-xs btn-xs--danger" data-delete-user="${escapeHtml(u.id)}" ${
                isSelf ? 'disabled title="Cannot delete active admin"' : ""
              }>Delete</button>
            </div>
          </td>
        </tr>
      `;
    })
    .join("");
}

async function loadAdminDashboard({ quietSuccess = false, showRefreshed = false } = {}) {
  if (isLoadingAdmin) return;
  isLoadingAdmin = true;

  if (!quietSuccess) {
    showAdminNotice("");
  }
  btnAdminRefresh.disabled = true;
  btnAdminRefresh.textContent = "Refreshing...";
  if (cachedAdminUsers.length === 0) {
    adminUsersTbody.innerHTML = `<tr><td colspan="7" class="users-empty">Loading accounts...</td></tr>`;
  }
  try {
    const data = await adminListUsers();
    cachedAdminUsers = data.users || [];
    statTotalUsers.textContent = String(data.summary?.totalUsers ?? cachedAdminUsers.length);
    statActiveUsers.textContent = String(data.summary?.activeLast7Days ?? 0);
    statConfirmedUsers.textContent = String(data.summary?.confirmedUsers ?? 0);
    renderAdminUsers();
    if (showRefreshed) {
      showAdminNotice(`Refreshed — ${cachedAdminUsers.length} account(s) loaded.`, "success");
    }
  } catch (err) {
    if (err?.status === 401) {
      await handleSignOut({
        notice: "Your admin session expired (for example after a password reset). Please sign in again.",
        noticeType: "info"
      });
      return;
    }
    showAdminNotice(err?.message || "Failed to load accounts.", "error");
    if (cachedAdminUsers.length === 0) {
      adminUsersTbody.innerHTML = `<tr><td colspan="7" class="users-empty">Unable to load accounts.</td></tr>`;
    }
  } finally {
    isLoadingAdmin = false;
    btnAdminRefresh.disabled = false;
    btnAdminRefresh.textContent = "Refresh";
  }
}

/* --------------------------------------------------------------------------
   Event Wiring
   -------------------------------------------------------------------------- */
themeSwatches.forEach((btn) => {
  btn.addEventListener("click", () => applyTheme(btn.dataset.setTheme));
});

document.getElementById("btn-continue").addEventListener("click", () => {
  setAuthMode("signin");
  showScreen("auth");
  focusFirstAuthField();
});

document.getElementById("btn-back-welcome").addEventListener("click", () => {
  showScreen("welcome");
});

btnSwitchMode.addEventListener("click", () => {
  setAuthMode(authMode === "signin" ? "signup" : "signin");
  focusFirstAuthField();
});

btnSwitchAccount.addEventListener("click", () => {
  setRememberedUser(null, false);
  rememberedUser = null;
  useRememberedSignIn = false;
  inputUsername.value = "";
  inputPassword.value = "";
  updateRememberedGreetingUI();
  inputUsername.focus();
});

const PW_AUTO_HIDE_MS = 5000;
const pwHideTimers = new Map();

function hidePasswordField(btn) {
  const targetId = btn?.dataset?.togglePassword;
  if (!targetId) return;
  const existing = pwHideTimers.get(targetId);
  if (existing) {
    clearTimeout(existing);
    pwHideTimers.delete(targetId);
  }
  const target = document.getElementById(targetId);
  if (target) target.type = "password";
  btn.setAttribute("aria-pressed", "false");
  btn.setAttribute("aria-label", "Show password");
}

function hideAllPasswordFields() {
  document.querySelectorAll("[data-toggle-password]").forEach((btn) => {
    hidePasswordField(btn);
  });
}

document.querySelectorAll("[data-toggle-password]").forEach((btn) => {
  const targetId = btn.dataset.togglePassword;
  btn.addEventListener("click", () => {
    const target = document.getElementById(targetId);
    if (!target) return;
    if (target.type === "password") {
      target.type = "text";
      btn.setAttribute("aria-pressed", "true");
      btn.setAttribute("aria-label", "Hide password");
      const prev = pwHideTimers.get(targetId);
      if (prev) clearTimeout(prev);
      pwHideTimers.set(
        targetId,
        setTimeout(() => hidePasswordField(btn), PW_AUTO_HIDE_MS)
      );
    } else {
      hidePasswordField(btn);
    }
  });
});

document.addEventListener("visibilitychange", () => {
  if (document.hidden) hideAllPasswordFields();
});

document.addEventListener("submit", () => {
  hideAllPasswordFields();
});

// Live password rules & debounced username availability check (Sign up mode)
let usernameCheckTimer = null;
let usernameCheckSeq = 0;

inputUsername.addEventListener("input", () => {
  if (authMode !== "signup") return;
  const raw = inputUsername.value;
  clearTimeout(usernameCheckTimer);

  if (!raw) {
    setUsernameHint("3–30 characters: letters and numbers only, no spaces.");
    return;
  }
  const formatErr = validateUsername(raw);
  if (formatErr) {
    setUsernameHint(formatErr, "error");
    return;
  }
  if (!isConfigured) return;

  const seq = ++usernameCheckSeq;
  setUsernameHint("Checking availability...");
  usernameCheckTimer = setTimeout(async () => {
    try {
      const available = await isUsernameAvailable(raw);
      if (seq !== usernameCheckSeq || authMode !== "signup") return;
      if (available) {
        setUsernameHint(`"${raw}" is available!`, "ok");
      } else {
        setUsernameHint(`"${raw}" is already taken.`, "error");
      }
    } catch {
      if (seq !== usernameCheckSeq) return;
      setUsernameHint("");
    }
  }, 350);
});

inputPassword.addEventListener("input", () => {
  if (authMode === "signup") {
    updateSignupPasswordChecklist();
  }
});

authForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  showNotice("");

  const rawUsername =
    authMode === "signin" && useRememberedSignIn && rememberedUser
      ? rememberedUser.username
      : inputUsername.value;
  const username = authMode === "signup" ? rawUsername : rawUsername.trim();
  const email = inputEmail.value.trim();
  const password = inputPassword.value;
  const confirmPassword = inputConfirm.value;

  if (authMode === "signup") {
    const usernameErr = validateUsername(username);
    if (usernameErr) {
      showNotice(usernameErr, "error");
      inputUsername.focus();
      return;
    }
  } else if (username.length < 2) {
    showNotice("Please enter your username.", "error");
    inputUsername.focus();
    return;
  }

  if (authMode === "signup" && (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
    showNotice("Please enter a valid email address.", "error");
    inputEmail.focus();
    return;
  }

  if (authMode === "signup") {
    const passwordErr = validatePassword(password);
    if (passwordErr) {
      showNotice(passwordErr, "error");
      inputPassword.focus();
      return;
    }
  } else if (authMode === "signin" && password.length < 1) {
    showNotice("Please enter your password.", "error");
    inputPassword.focus();
    return;
  }

  if (authMode === "signup" && password !== confirmPassword) {
    showNotice("Passwords do not match. Please re-enter them.", "error");
    inputConfirm.focus();
    return;
  }

  if (!isConfigured) {
    showNotice("Unable to connect to Supabase.", "error");
    return;
  }

  btnSubmit.disabled = true;
  const originalLabel = btnSubmit.textContent;
  btnSubmit.textContent = authMode === "signup" ? "Saving..." : "Signing in...";

  try {
    if (authMode === "signin") {
      const identifier =
        useRememberedSignIn && rememberedUser ? rememberedUser.email : username;
      const result = await signInWithIdentifier(identifier, password);
      setRememberedUser(
        { email: result.email, username: result.username, fullName: result.fullName },
        inputRemember.checked
      );
      inputPassword.value = "";
      enterSignedInDestination(result.user, result.displayName || result.username);
    } else if (authMode === "signup") {
      const result = await signUpWithUsername(username, email, password);
      setRememberedUser(
        { email: result.email, username: result.username, fullName: result.fullName },
        true
      );
      inputPassword.value = "";
      inputConfirm.value = "";
      updateSignupPasswordChecklist();

      if (result.session) {
        enterSignedInDestination(result.user, result.displayName || result.username);
      } else {
        setAuthMode("signin", { keepNotice: true });
        showNotice(
          "Account saved! An admin can confirm it right away (or disable 'Confirm email' in Supabase Auth settings).",
          "info"
        );
      }
    } else {
      await sendPasswordReset(username);
      showNotice("Password reset link sent to your account's email address.", "success");
    }
  } catch (err) {
    const msg = err?.message || "Something went wrong. Please try again.";
    if (/email not confirmed/i.test(msg)) {
      showNotice(
        "Your account is saved, waiting for confirmation. Ask admin to confirm it or disable 'Confirm email' in Supabase Auth settings.",
        "info"
      );
    } else {
      showNotice(msg, "error");
    }
  } finally {
    btnSubmit.disabled = false;
    btnSubmit.textContent = originalLabel;
  }
});

async function handleSignOut({ notice = "", noticeType = "info" } = {}) {
  try {
    await signOutUser();
  } catch {
    // Still return user to sign-in screen
  }
  currentUser = null;
  currentUserId = null;
  currentDisplayName = "Signed in";
  cachedAdminUsers = [];
  trakexUI.resetState();
  accountUI.reset();
  btnGoAdmin.hidden = true;
  inputPassword.value = "";
  inputConfirm.value = "";
  setAuthMode("signin", { keepNotice: Boolean(notice) });
  if (notice) showNotice(notice, noticeType);
  showScreen("auth");
  focusFirstAuthField();
}

// Clicking any "Trakex" brand button returns to Home (if signed in) or Welcome (if signed out)
document.querySelectorAll("[data-go-home]").forEach((btn) => {
  btn.addEventListener("click", () => {
    if (currentUserId) {
      enterHomeScreen();
    } else {
      showScreen("welcome");
    }
  });
});

// Clicking the user ID pill on Home signs out the current account
userDisplayPill.addEventListener("click", () => handleSignOut());

// Open User Account / Profile page
document.getElementById("btn-go-account").addEventListener("click", () => {
  if (!currentUser) return;
  showScreen("account");
  accountUI.load(currentUser);
});

// Admin can jump back to Admin Dashboard from Home
btnGoAdmin.addEventListener("click", () => {
  if (isAdminUser(currentUser)) {
    showScreen("admin");
    loadAdminDashboard();
  }
});

document.getElementById("btn-admin-signout").addEventListener("click", () => handleSignOut());
btnAdminRefresh.addEventListener("click", () => loadAdminDashboard({ showRefreshed: true }));
adminSearch.addEventListener("input", renderAdminUsers);

// Admin Modals close buttons & Escape key
document.querySelectorAll("[data-close-modal]").forEach((btn) => {
  btn.addEventListener("click", () => {
    const modal = document.getElementById(btn.dataset.closeModal);
    if (modal) closeModal(modal);
  });
});

document.querySelectorAll(".modal-backdrop").forEach((backdrop) => {
  backdrop.addEventListener("click", (e) => {
    if (e.target === backdrop) closeModal(backdrop);
  });
});

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    document.querySelectorAll(".modal-backdrop:not([hidden])").forEach(closeModal);
  }
});

// Open Add User Modal
document.getElementById("btn-open-add-user").addEventListener("click", () => {
  formAddUser.reset();
  setNotice(addUserError, "");
  openModal(modalAddUser);
  document.getElementById("add-username").focus();
});

formAddUser.addEventListener("submit", async (e) => {
  e.preventDefault();
  setNotice(addUserError, "");

  const username = document.getElementById("add-username").value;
  const email = document.getElementById("add-email").value.trim();
  const password = document.getElementById("add-password").value;
  const role = document.getElementById("add-role").value;

  const usernameErr = validateUsername(username);
  if (usernameErr) {
    setNotice(addUserError, usernameErr, "error");
    return;
  }
  const passwordErr = validatePassword(password);
  if (passwordErr) {
    setNotice(addUserError, passwordErr, "error");
    return;
  }

  btnSubmitAddUser.disabled = true;
  btnSubmitAddUser.textContent = "Creating...";
  try {
    await adminCreateUser({ username, email, password, role });
    closeModal(modalAddUser);
    showAdminNotice(`Account "${username}" created and ready to sign in.`, "success");
    await loadAdminDashboard({ quietSuccess: true });
  } catch (err) {
    setNotice(addUserError, err?.message || "Could not create user.", "error");
  } finally {
    btnSubmitAddUser.disabled = false;
    btnSubmitAddUser.textContent = "Create user";
  }
});

// Table row delegated actions (copy ID, explain encryption, confirm, reset password, delete)
adminUsersTbody.addEventListener("click", async (e) => {
  const explainBtn = e.target.closest("[data-explain-encrypted]");
  if (explainBtn) {
    const uname = explainBtn.dataset.explainEncrypted;
    showAdminNotice(
      `"${uname}"'s password is stored as a one-way bcrypt hash in Supabase Auth — it cannot be decrypted or viewed by anyone. Click "Reset" to set a new password.`,
      "info"
    );
    return;
  }

  const copyBtn = e.target.closest("[data-copy-id]");
  if (copyBtn) {
    const fullId = copyBtn.dataset.copyId;
    try {
      await navigator.clipboard.writeText(fullId);
      showAdminNotice(`Copied User ID: ${fullId}`, "success");
    } catch {
      showAdminNotice(`User ID: ${fullId}`, "info");
    }
    return;
  }

  const confirmBtn = e.target.closest("[data-confirm-user]");
  if (confirmBtn) {
    const userId = confirmBtn.dataset.confirmUser;
    confirmBtn.disabled = true;
    try {
      await adminConfirmUserEmail(userId);
      showAdminNotice("User account confirmed.", "success");
      await loadAdminDashboard({ quietSuccess: true });
    } catch (err) {
      showAdminNotice(err?.message || "Could not confirm user.", "error");
    }
    return;
  }

  const resetBtn = e.target.closest("[data-reset-user]");
  if (resetBtn) {
    const user = cachedAdminUsers.find((u) => u.id === resetBtn.dataset.resetUser);
    if (!user) return;
    targetUserForAction = user;
    resetUserDesc.textContent = `Set a new encrypted password for "${user.username}" (${user.email}).`;
    resetNewPassword.value = "";
    setNotice(resetPassError, "");
    openModal(modalResetPass);
    resetNewPassword.focus();
    return;
  }

  const deleteBtn = e.target.closest("[data-delete-user]");
  if (deleteBtn && !deleteBtn.disabled) {
    const user = cachedAdminUsers.find((u) => u.id === deleteBtn.dataset.deleteUser);
    if (!user) return;
    targetUserForAction = user;
    deleteUserDesc.textContent = `Permanently delete "${user.username}" (${user.email})? This cannot be undone.`;
    setNotice(deleteUserError, "");
    openModal(modalDeleteUser);
  }
});

formResetPass.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!targetUserForAction) return;
  setNotice(resetPassError, "");

  const passwordErr = validatePassword(resetNewPassword.value);
  if (passwordErr) {
    setNotice(resetPassError, passwordErr, "error");
    return;
  }

  btnSubmitResetPass.disabled = true;
  btnSubmitResetPass.textContent = "Saving...";
  try {
    await adminResetUserPassword(targetUserForAction.id, resetNewPassword.value);
    closeModal(modalResetPass);
    showAdminNotice(`Password updated for "${targetUserForAction.username}".`, "success");
  } catch (err) {
    setNotice(resetPassError, err?.message || "Could not reset password.", "error");
  } finally {
    btnSubmitResetPass.disabled = false;
    btnSubmitResetPass.textContent = "Save password";
  }
});

btnConfirmDeleteUser.addEventListener("click", async () => {
  if (!targetUserForAction) return;
  setNotice(deleteUserError, "");

  btnConfirmDeleteUser.disabled = true;
  btnConfirmDeleteUser.textContent = "Deleting...";
  try {
    await adminDeleteUser(targetUserForAction.id);
    closeModal(modalDeleteUser);
    showAdminNotice(`Deleted account "${targetUserForAction.username}".`, "success");
    await loadAdminDashboard({ quietSuccess: true });
  } catch (err) {
    setNotice(deleteUserError, err?.message || "Could not delete account.", "error");
  } finally {
    btnConfirmDeleteUser.disabled = false;
    btnConfirmDeleteUser.textContent = "Delete account";
  }
});

/* --------------------------------------------------------------------------
   Boot
   -------------------------------------------------------------------------- */
async function init() {
  let savedTheme = DEFAULT_THEME;
  try {
    const stored = localStorage.getItem(THEME_STORAGE_KEY);
    if (VALID_THEMES.includes(stored)) savedTheme = stored;
  } catch {
    // Ignore storage errors
  }
  applyTheme(savedTheme);

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js?v=55").catch(() => {});
  }

  if (isConfigured) {
    try {
      const session = await getCurrentSession();
      if (session?.user) {
        let username =
          session.user.user_metadata?.username ||
          session.user.email?.split("@")[0] ||
          "Signed in";
        let fullName = "";
        let displayName = username;
        try {
          const account = await fetchUserAccount(session.user);
          if (account?.username) username = account.username;
          fullName = typeof account?.full_name === "string" ? account.full_name.trim() : "";
          displayName = resolveDisplayName(account, session.user);
        } catch {
          // Keep metadata fallback
        }
        setRememberedUser({ email: session.user.email, username, fullName }, true);
        enterSignedInDestination(session.user, displayName);
      }

      await onAuthChange(async (nextSession) => {
        if (
          nextSession?.user &&
          !screens.home.classList.contains("is-active") &&
          !screens.admin.classList.contains("is-active") &&
          !screens.account.classList.contains("is-active")
        ) {
          let displayName =
            nextSession.user.user_metadata?.username ||
            nextSession.user.email?.split("@")[0] ||
            "Signed in";
          try {
            const account = await fetchUserAccount(nextSession.user);
            displayName = resolveDisplayName(account, nextSession.user);
          } catch {
            // Keep metadata fallback
          }
          enterSignedInDestination(nextSession.user, displayName);
        }
      });
    } catch {
      // Stay on Welcome screen safely
    }
  }
}

init();
