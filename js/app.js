import {
  fetchUserAccount,
  getConfig,
  getCurrentSession,
  getRememberedUser,
  onAuthChange,
  sendPasswordReset,
  setRememberedUser,
  signInWithEmail,
  signOutUser,
  signUpWithUsername
} from "./auth.js";

const THEME_STORAGE_KEY = "trakex_theme";
const VALID_THEMES = ["teal-amber", "royal-violet", "terracotta-slate"];
const DEFAULT_THEME = "teal-amber";

const screens = {
  welcome: document.getElementById("screen-welcome"),
  auth: document.getElementById("screen-auth"),
  home: document.getElementById("screen-home")
};

const authHeading = document.getElementById("auth-heading");
const authForm = document.getElementById("auth-form");
const authNotice = document.getElementById("auth-notice");

const greetingCard = document.getElementById("greeting-card");
const greetingAvatar = document.getElementById("greeting-avatar");
const greetingHello = document.getElementById("greeting-hello");
const greetingEmail = document.getElementById("greeting-email");
const btnSwitchAccount = document.getElementById("btn-switch-account");

const fieldUsername = document.getElementById("field-username");
const inputUsername = document.getElementById("input-username");
const fieldEmail = document.getElementById("field-email");
const inputEmail = document.getElementById("input-email");
const fieldPassword = document.getElementById("field-password");
const inputPassword = document.getElementById("input-password");
const fieldConfirm = document.getElementById("field-confirm");
const inputConfirm = document.getElementById("input-confirm");

const formMeta = document.getElementById("form-meta");
const inputRemember = document.getElementById("input-remember");
const btnForgot = document.getElementById("btn-forgot");
const btnSubmit = document.getElementById("btn-submit");
const authSwitchPrompt = document.getElementById("auth-switch-prompt");
const btnSwitchMode = document.getElementById("btn-switch-mode");
const userDisplayPill = document.getElementById("user-display-pill");
const themeSwatches = document.querySelectorAll("[data-set-theme]");

let authMode = "signin"; // "signin" | "signup" | "forgot"
let rememberedUser = null; // { username, email } when active on Sign in
let useRememberedSignIn = false;

const { isConfigured } = getConfig();

/* --------------------------------------------------------------------------
   Dynamic Theme Helper (exposed globally as window.TrakexTheme)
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
  Object.entries(screens).forEach(([key, el]) => {
    el.classList.toggle("is-active", key === name);
  });
}

function showNotice(message, type = "info") {
  if (!message) {
    authNotice.textContent = "";
    authNotice.className = "notice";
    return;
  }
  authNotice.textContent = message;
  authNotice.className = `notice is-visible notice--${type}`;
}

function showConfigWarningIfNeeded() {
  if (!isConfigured) {
    showNotice(
      "Database isn't connected yet. Add your Supabase Project URL and publishable key in config.js.",
      "error"
    );
  }
}

function updateRememberedGreetingUI() {
  const showGreeting = authMode === "signin" && useRememberedSignIn && Boolean(rememberedUser);
  greetingCard.hidden = !showGreeting;

  if (showGreeting) {
    const name = rememberedUser.username || rememberedUser.email.split("@")[0];
    greetingAvatar.textContent = name.charAt(0).toUpperCase() || "U";
    greetingHello.textContent = `Welcome back, ${name}`;
    greetingEmail.textContent = rememberedUser.email;
    fieldEmail.hidden = true;
    inputEmail.required = false;
    inputEmail.value = rememberedUser.email;
  } else if (authMode !== "forgot") {
    fieldEmail.hidden = false;
    inputEmail.required = true;
  }
}

function setAuthMode(mode, { keepNotice = false } = {}) {
  authMode = mode;
  rememberedUser = getRememberedUser();
  useRememberedSignIn = mode === "signin" && Boolean(rememberedUser);

  if (!keepNotice) {
    showNotice("");
    showConfigWarningIfNeeded();
  }

  if (mode === "signin") {
    authHeading.textContent = "Sign in";
    fieldUsername.hidden = true;
    inputUsername.required = false;
    fieldEmail.hidden = false;
    inputEmail.required = true;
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
    updateRememberedGreetingUI();
  } else if (mode === "signup") {
    authHeading.textContent = "Sign up";
    greetingCard.hidden = true;
    fieldUsername.hidden = false;
    inputUsername.required = true;
    fieldEmail.hidden = false;
    inputEmail.required = true;
    fieldPassword.hidden = false;
    inputPassword.required = true;
    inputPassword.autocomplete = "new-password";
    inputPassword.placeholder = "Create a password (min 6 chars)";
    fieldConfirm.hidden = false;
    inputConfirm.required = true;
    formMeta.hidden = true;
    btnSubmit.textContent = "Create account";
    authSwitchPrompt.textContent = "Already have an Account?";
    btnSwitchMode.textContent = "Sign in";
  } else {
    authHeading.textContent = "Reset password";
    greetingCard.hidden = true;
    fieldUsername.hidden = true;
    inputUsername.required = false;
    fieldEmail.hidden = false;
    inputEmail.required = true;
    if (rememberedUser?.email && !inputEmail.value) {
      inputEmail.value = rememberedUser.email;
    }
    fieldPassword.hidden = true;
    inputPassword.required = false;
    fieldConfirm.hidden = true;
    inputConfirm.required = false;
    formMeta.hidden = true;
    btnSubmit.textContent = "Send reset link";
    authSwitchPrompt.textContent = "Remembered your password?";
    btnSwitchMode.textContent = "Sign in";
  }
}

function enterHomeScreen(displayLabel) {
  userDisplayPill.textContent = displayLabel || "Signed in";
  showScreen("home");
}

function focusFirstAuthField() {
  if (authMode === "signin" && useRememberedSignIn) {
    inputPassword.focus();
  } else if (authMode === "signup") {
    inputUsername.focus();
  } else {
    inputEmail.focus();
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
  if (authMode === "signin") {
    setAuthMode("signup");
  } else {
    setAuthMode("signin");
  }
  focusFirstAuthField();
});

btnForgot.addEventListener("click", () => {
  setAuthMode("forgot");
  inputEmail.focus();
});

btnSwitchAccount.addEventListener("click", () => {
  setRememberedUser(null, false);
  rememberedUser = null;
  useRememberedSignIn = false;
  inputEmail.value = "";
  inputPassword.value = "";
  updateRememberedGreetingUI();
  inputEmail.focus();
});

document.querySelectorAll("[data-toggle-password]").forEach((btn) => {
  btn.addEventListener("click", () => {
    const target = document.getElementById(btn.dataset.togglePassword);
    if (!target) return;
    const isHidden = target.type === "password";
    target.type = isHidden ? "text" : "password";
    btn.setAttribute("aria-pressed", String(isHidden));
    btn.setAttribute("aria-label", isHidden ? "Hide password" : "Show password");
  });
});

authForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  showNotice("");

  const username = inputUsername.value.trim();
  const email = (useRememberedSignIn && rememberedUser ? rememberedUser.email : inputEmail.value).trim();
  const password = inputPassword.value;
  const confirmPassword = inputConfirm.value;

  if (authMode === "signup" && username.length < 2) {
    showNotice("Please enter a username (at least 2 characters).", "error");
    inputUsername.focus();
    return;
  }

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    showNotice("Please enter a valid email address.", "error");
    inputEmail.focus();
    return;
  }

  if (authMode !== "forgot" && password.length < 6) {
    showNotice("Password must be at least 6 characters long.", "error");
    inputPassword.focus();
    return;
  }

  if (authMode === "signup" && password !== confirmPassword) {
    showNotice("Passwords do not match. Please re-enter them.", "error");
    inputConfirm.focus();
    return;
  }

  if (!isConfigured) {
    showNotice(
      "Cannot save account: Supabase is not connected yet. Check config.js.",
      "error"
    );
    return;
  }

  btnSubmit.disabled = true;
  const originalLabel = btnSubmit.textContent;
  btnSubmit.textContent = "Saving...";

  try {
    if (authMode === "signin") {
      const result = await signInWithEmail(email, password);
      setRememberedUser({ email, username: result.username }, inputRemember.checked);
      inputPassword.value = "";
      enterHomeScreen(result.username);
    } else if (authMode === "signup") {
      const result = await signUpWithUsername(username, email, password);
      setRememberedUser({ email, username: result.username }, true);
      inputPassword.value = "";
      inputConfirm.value = "";

      if (result.session) {
        enterHomeScreen(result.username);
      } else {
        setAuthMode("signin", { keepNotice: true });
        showNotice(
          "Account saved in Supabase! Confirm the link sent to your email, then sign in with your password.",
          "success"
        );
      }
    } else {
      await sendPasswordReset(email);
      showNotice(
        "Password reset link sent. Check your inbox (and spam folder).",
        "success"
      );
    }
  } catch (err) {
    const msg = err?.message || "Something went wrong. Please try again.";
    if (/email not confirmed/i.test(msg)) {
      showNotice(
        "Please confirm your email address first (or disable 'Confirm email' in Supabase Auth settings).",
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

document.getElementById("btn-signout").addEventListener("click", async () => {
  try {
    await signOutUser();
  } catch {
    // Still return user to sign-in screen
  }
  inputPassword.value = "";
  inputConfirm.value = "";
  setAuthMode("signin");
  showScreen("auth");
  focusFirstAuthField();
});

/* --------------------------------------------------------------------------
   Boot
   -------------------------------------------------------------------------- */
async function init() {
  // Restore saved theme (only if it is one of the 3 current palettes)
  let savedTheme = DEFAULT_THEME;
  try {
    const stored = localStorage.getItem(THEME_STORAGE_KEY);
    if (VALID_THEMES.includes(stored)) savedTheme = stored;
  } catch {
    // Ignore storage errors
  }
  applyTheme(savedTheme);

  // Register service worker (network-first for code so updates load right away)
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js?v=2").catch(() => {});
  }

  // Restore active Supabase session (real database login ONLY — no preview bypass)
  if (isConfigured) {
    try {
      const session = await getCurrentSession();
      if (session?.user) {
        let displayName =
          session.user.user_metadata?.username ||
          session.user.email?.split("@")[0] ||
          "Signed in";
        try {
          const account = await fetchUserAccount(session.user);
          if (account?.username) displayName = account.username;
        } catch {
          // Keep metadata fallback
        }
        setRememberedUser({ email: session.user.email, username: displayName }, true);
        enterHomeScreen(displayName);
      }

      await onAuthChange(async (nextSession) => {
        if (nextSession?.user && !screens.home.classList.contains("is-active")) {
          const displayName =
            nextSession.user.user_metadata?.username ||
            nextSession.user.email?.split("@")[0] ||
            "Signed in";
          enterHomeScreen(displayName);
        }
      });
    } catch {
      // Stay on Welcome screen safely
    }
  } else {
    showConfigWarningIfNeeded();
  }
}

init();
