import {
  getConfig,
  getCurrentSession,
  getRememberedEmail,
  onAuthChange,
  sendPasswordReset,
  setRememberedEmail,
  signInWithEmail,
  signOutUser,
  signUpWithEmail
} from "./auth.js";

const THEME_STORAGE_KEY = "trakex_theme";
const DEFAULT_THEME = "emerald-gold";

const screens = {
  welcome: document.getElementById("screen-welcome"),
  auth: document.getElementById("screen-auth"),
  home: document.getElementById("screen-home")
};

const authHeading = document.getElementById("auth-heading");
const authForm = document.getElementById("auth-form");
const authNotice = document.getElementById("auth-notice");
const inputEmail = document.getElementById("input-email");
const fieldPassword = document.getElementById("field-password");
const inputPassword = document.getElementById("input-password");
const fieldConfirm = document.getElementById("field-confirm");
const inputConfirm = document.getElementById("input-confirm");
const formMeta = document.getElementById("form-meta");
const inputRemember = document.getElementById("input-remember");
const btnForgot = document.getElementById("btn-forgot");
const btnSubmit = document.getElementById("btn-submit");
const btnPreviewHome = document.getElementById("btn-preview-home");
const authSwitchPrompt = document.getElementById("auth-switch-prompt");
const btnSwitchMode = document.getElementById("btn-switch-mode");
const userEmailPill = document.getElementById("user-email-pill");
const themeSwatches = document.querySelectorAll("[data-set-theme]");

let authMode = "signin"; // "signin" | "signup" | "forgot"
let isPreviewSession = false;

const { isConfigured } = getConfig();

/* --------------------------------------------------------------------------
   Dynamic Theme Helper (exposed globally as window.TrakexTheme)
   -------------------------------------------------------------------------- */
function applyTheme(themeName) {
  const valid = ["emerald-gold", "navy-gold", "teal-amber"];
  const next = valid.includes(themeName) ? themeName : DEFAULT_THEME;
  document.documentElement.setAttribute("data-theme", next);

  // Keep mobile browser address bar synced with primary color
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

function showUnconfiguredNoticeIfNeeded() {
  if (!isConfigured) {
    showNotice(
      "Supabase isn't connected yet. Copy config.example.js to config.js and add your Project URL & anon key to save accounts securely.",
      "info"
    );
    btnPreviewHome.classList.add("is-visible");
  } else {
    btnPreviewHome.classList.remove("is-visible");
  }
}

function setAuthMode(mode, { keepNotice = false } = {}) {
  authMode = mode;
  if (!keepNotice) {
    showNotice("");
    showUnconfiguredNoticeIfNeeded();
  }

  if (mode === "signin") {
    authHeading.textContent = "Sign in";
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
  } else if (mode === "signup") {
    authHeading.textContent = "Sign up";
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

function enterHomeScreen(emailLabel) {
  userEmailPill.textContent = emailLabel || "Signed in";
  showScreen("home");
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
  inputEmail.focus();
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
});

btnForgot.addEventListener("click", () => {
  setAuthMode("forgot");
});

btnPreviewHome.addEventListener("click", () => {
  isPreviewSession = true;
  enterHomeScreen("Preview mode");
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

  const email = inputEmail.value.trim();
  const password = inputPassword.value;
  const confirmPassword = inputConfirm.value;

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
      "Cannot reach Supabase yet. Copy config.example.js to config.js with your Project URL & anon key, or click 'Preview blank home page'.",
      "info"
    );
    return;
  }

  btnSubmit.disabled = true;
  const originalLabel = btnSubmit.textContent;
  btnSubmit.textContent = "Please wait...";

  try {
    if (authMode === "signin") {
      const { user } = await signInWithEmail(email, password);
      setRememberedEmail(email, inputRemember.checked);
      isPreviewSession = false;
      enterHomeScreen(user?.email || email);
    } else if (authMode === "signup") {
      const { session, user } = await signUpWithEmail(email, password);
      setRememberedEmail(email, true);
      if (session) {
        isPreviewSession = false;
        enterHomeScreen(user?.email || email);
      } else {
        setAuthMode("signin", { keepNotice: true });
        showNotice(
          "Account created! Check your email to confirm your address, then sign in.",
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
    showNotice(err?.message || "Something went wrong. Please try again.", "error");
  } finally {
    btnSubmit.disabled = false;
    btnSubmit.textContent = originalLabel;
  }
});

document.getElementById("btn-signout").addEventListener("click", async () => {
  if (isPreviewSession) {
    isPreviewSession = false;
    setAuthMode("signin");
    showScreen("auth");
    return;
  }
  try {
    await signOutUser();
  } catch {
    // Still return user to sign-in screen
  }
  inputPassword.value = "";
  inputConfirm.value = "";
  setAuthMode("signin");
  showScreen("auth");
});

/* --------------------------------------------------------------------------
   Boot
   -------------------------------------------------------------------------- */
async function init() {
  // Restore saved theme
  let savedTheme = DEFAULT_THEME;
  try {
    savedTheme = localStorage.getItem(THEME_STORAGE_KEY) || DEFAULT_THEME;
  } catch {
    // Ignore storage errors
  }
  applyTheme(savedTheme);

  // Restore remembered email
  const remembered = getRememberedEmail();
  if (remembered) {
    inputEmail.value = remembered;
    inputRemember.checked = true;
  }

  // Register service worker for PWA installation on phone/tablet/desktop
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }

  // Check existing Supabase session (if configured)
  if (isConfigured) {
    try {
      const session = await getCurrentSession();
      if (session?.user) {
        enterHomeScreen(session.user.email);
      }
      await onAuthChange((nextSession) => {
        if (nextSession?.user && !isPreviewSession) {
          enterHomeScreen(nextSession.user.email);
        }
      });
    } catch {
      // Fall back to welcome screen gracefully
    }
  } else {
    showUnconfiguredNoticeIfNeeded();
  }
}

init();
