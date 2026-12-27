import {
  fetchUserAccount,
  getConfig,
  getCurrentSession,
  getRememberedUser,
  onAuthChange,
  sendPasswordReset,
  setRememberedUser,
  signInWithIdentifier,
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
const greetingSub = document.getElementById("greeting-email");
const btnSwitchAccount = document.getElementById("btn-switch-account");

const fieldUsername = document.getElementById("field-username");
const labelUsername = document.getElementById("label-username");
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
let rememberedUser = null;
let useRememberedSignIn = false;

const { isConfigured } = getConfig();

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

function updateRememberedGreetingUI() {
  const showGreeting = authMode === "signin" && useRememberedSignIn && Boolean(rememberedUser);
  greetingCard.hidden = !showGreeting;

  if (showGreeting) {
    const name = rememberedUser.username || rememberedUser.email.split("@")[0];
    greetingAvatar.textContent = name.charAt(0).toUpperCase() || "U";
    greetingHello.textContent = `Welcome back, ${name}`;
    greetingSub.textContent = "Enter your password to continue";
    fieldUsername.hidden = true;
    inputUsername.required = false;
    inputUsername.value = name;
  } else if (authMode === "signin") {
    fieldUsername.hidden = false;
    inputUsername.required = true;
  }
}

function setAuthMode(mode, { keepNotice = false } = {}) {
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
    updateRememberedGreetingUI();
  } else if (mode === "signup") {
    authHeading.textContent = "Sign up";
    greetingCard.hidden = true;
    labelUsername.textContent = "Username";
    inputUsername.placeholder = "Choose a username";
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
  }
}

function enterHomeScreen(displayLabel) {
  userDisplayPill.textContent = displayLabel || "Signed in";
  showScreen("home");
}

function focusFirstAuthField() {
  if (authMode === "signin" && useRememberedSignIn) {
    inputPassword.focus();
  } else {
    inputUsername.focus();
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

btnForgot.addEventListener("click", () => {
  setAuthMode("forgot");
  inputUsername.focus();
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

  const username = (
    authMode === "signin" && useRememberedSignIn && rememberedUser
      ? rememberedUser.username
      : inputUsername.value
  ).trim();
  const email = inputEmail.value.trim();
  const password = inputPassword.value;
  const confirmPassword = inputConfirm.value;

  if (username.length < 2) {
    showNotice("Please enter your username (at least 2 characters).", "error");
    inputUsername.focus();
    return;
  }

  if (authMode === "signup" && (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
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
        { email: result.email, username: result.username },
        inputRemember.checked
      );
      inputPassword.value = "";
      enterHomeScreen(result.username);
    } else if (authMode === "signup") {
      const result = await signUpWithUsername(username, email, password);
      setRememberedUser({ email: result.email, username: result.username }, true);
      inputPassword.value = "";
      inputConfirm.value = "";

      if (result.session) {
        enterHomeScreen(result.username);
      } else {
        setAuthMode("signin", { keepNotice: true });
        showNotice(
          "Account saved in Supabase! Turn off 'Confirm email' in Supabase Dashboard → Authentication → Providers → Email to sign in immediately without confirmation email.",
          "info"
        );
      }
    } else {
      await sendPasswordReset(username);
      showNotice(
        "Password reset link sent to your account's email address.",
        "success"
      );
    }
  } catch (err) {
    const msg = err?.message || "Something went wrong. Please try again.";
    if (/email not confirmed/i.test(msg)) {
      showNotice(
        "Your account is saved, but Supabase still requires email confirmation. Turn off 'Confirm email' in Supabase Dashboard → Authentication → Providers → Email.",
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
  let savedTheme = DEFAULT_THEME;
  try {
    const stored = localStorage.getItem(THEME_STORAGE_KEY);
    if (VALID_THEMES.includes(stored)) savedTheme = stored;
  } catch {
    // Ignore storage errors
  }
  applyTheme(savedTheme);

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js?v=3").catch(() => {});
  }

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
  }
}

init();
