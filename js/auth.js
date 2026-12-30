// Trakex Supabase Auth & Account module
// - Uses Supabase's PUBLIC publishable key (safe in browser apps; data is protected
//   by Postgres Row Level Security). NEVER put a service_role secret key here!
// - Passwords are bcrypt-hashed automatically by Supabase Auth inside auth.users.
// - Usernames & emails are synced into public.user_accounts.
// - Users sign in with their Username + Password (via exact-match RPC lookup).

const DEFAULT_SUPABASE_URL = "https://qsjuvcykrieufainibbc.supabase.co";
const DEFAULT_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_jgaYeATDxgS-6gs53Zbj3g_2Y_hUifm";
const REMEMBER_USER_KEY = "trakex_remembered_user";
const USERNAME_REGEX = /^[A-Za-z0-9]{3,30}$/;

/* --------------------------------------------------------------------------
   Shared Strict Validation Helpers (Username & Password)
   -------------------------------------------------------------------------- */
export function validateUsername(raw) {
  const value = String(raw ?? "");
  if (!value) return "Please enter a username.";
  if (/\s/.test(value)) return "Username cannot contain spaces.";
  if (value.length < 3 || value.length > 30) {
    return "Username must be between 3 and 30 characters.";
  }
  if (!USERNAME_REGEX.test(value)) {
    return "Username can only contain letters (A-Z, a-z) and numbers (0-9).";
  }
  return null;
}

export function getPasswordChecks(raw) {
  const value = String(raw ?? "");
  return {
    length: value.length >= 8,
    hasLetter: /[A-Za-z]/.test(value),
    hasNumber: /\d/.test(value),
    hasSpecial: /[^A-Za-z0-9\s]/.test(value),
    noSpaces: value.length > 0 && !/\s/.test(value)
  };
}

export function validatePassword(raw) {
  const value = String(raw ?? "");
  if (!value) return "Please enter a password.";
  if (/\s/.test(value)) return "Password cannot contain spaces.";
  if (value.length < 8) return "Password must be at least 8 characters long.";
  if (!/[A-Za-z]/.test(value) || !/\d/.test(value)) {
    return "Password must include both letters and numbers.";
  }
  if (!/[^A-Za-z0-9\s]/.test(value)) {
    return "Password must include at least one special character (e.g. !@#$%^&*).";
  }
  return null;
}

export function resolveDisplayName(account, user) {
  const fullName = typeof account?.full_name === "string" ? account.full_name.trim() : "";
  if (fullName) return fullName;
  const username =
    (typeof account?.username === "string" && account.username.trim()) ||
    (typeof user?.user_metadata?.username === "string" && user.user_metadata.username.trim()) ||
    "";
  if (username) return username;
  return user?.email?.split("@")[0] || "Signed in";
}

let supabaseClientPromise = null;

export function getConfig() {
  const override = window.TRAKEX_CONFIG || {};
  const url = (override.supabaseUrl || DEFAULT_SUPABASE_URL).trim();
  const anonKey = (override.supabaseAnonKey || DEFAULT_SUPABASE_PUBLISHABLE_KEY).trim();
  const isConfigured =
    Boolean(url && anonKey) &&
    !url.includes("YOUR_PROJECT_REF") &&
    !anonKey.includes("YOUR_SUPABASE_ANON_PUBLIC_KEY");

  return { url, anonKey, isConfigured };
}

async function loadSupabaseModule() {
  try {
    return await import("https://esm.sh/@supabase/supabase-js@2");
  } catch {
    return await import("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm");
  }
}

export async function getClient() {
  const { url, anonKey, isConfigured } = getConfig();
  if (!isConfigured) return null;

  if (!supabaseClientPromise) {
    supabaseClientPromise = loadSupabaseModule()
      .then(({ createClient }) =>
        createClient(url, anonKey, {
          auth: {
            persistSession: true,
            autoRefreshToken: true,
            detectSessionInUrl: true
          }
        })
      )
      .catch((err) => {
        supabaseClientPromise = null;
        throw err;
      });
  }
  return supabaseClientPromise;
}

/* --------------------------------------------------------------------------
   Remembered User ({ username, email }) for password-only returning sign-in
   -------------------------------------------------------------------------- */
export function getRememberedUser() {
  try {
    const raw = localStorage.getItem(REMEMBER_USER_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && parsed.email) {
      return {
        email: String(parsed.email),
        username: String(parsed.username || parsed.email.split("@")[0]),
        fullName: parsed.fullName ? String(parsed.fullName).trim() : ""
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function setRememberedUser(user, remember) {
  try {
    if (remember && user?.email) {
      const username = (user.username || user.email.split("@")[0]).trim();
      const fullName = typeof user.fullName === "string" ? user.fullName.trim() : "";
      localStorage.setItem(
        REMEMBER_USER_KEY,
        JSON.stringify({ email: user.email, username, fullName })
      );
    } else {
      localStorage.removeItem(REMEMBER_USER_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

/* --------------------------------------------------------------------------
   Account Profile Helpers (public.user_accounts)
   -------------------------------------------------------------------------- */
export async function fetchUserAccount(user) {
  if (!user?.id) return null;
  const client = await getClient();
  if (!client) return null;

  const { data, error } = await client
    .from("user_accounts")
    .select("id, email, username, full_name")
    .eq("id", user.id)
    .maybeSingle();

  if (error) throw error;
  return data;
}

export async function isUsernameAvailable(username) {
  const err = validateUsername(username);
  if (err) throw new Error(err);

  const client = await getClient();
  if (!client) throw new Error("Supabase is not configured.");

  const { data, error } = await client.rpc("is_username_available", {
    p_username: username
  });

  // Fallback to existing RPC if migration 05 hasn't been run yet
  if (error) {
    const existing = await resolveEmailFromUsername(username);
    return !existing;
  }
  return Boolean(data);
}

async function resolveEmailFromUsername(username) {
  const client = await getClient();
  if (!client) throw new Error("Supabase is not configured.");

  const { data, error } = await client.rpc("resolve_login_email", {
    p_username: username.trim()
  });

  if (error) throw error;
  return data || null;
}

async function ensureUsernameSaved(user, username) {
  const client = await getClient();
  if (!client || !user?.id || !username) return null;

  const { data, error } = await client
    .from("user_accounts")
    .update({ username })
    .eq("id", user.id)
    .select("id, email, username")
    .single();

  if (error) throw error;
  return data;
}

/* --------------------------------------------------------------------------
   Auth Actions
   -------------------------------------------------------------------------- */
export async function getCurrentSession() {
  const client = await getClient();
  if (!client) return null;
  const { data, error } = await client.auth.getSession();
  if (error) throw error;
  return data.session;
}

export async function onAuthChange(callback) {
  const client = await getClient();
  if (!client) return () => {};
  const { data } = client.auth.onAuthStateChange((_event, session) => {
    callback(session);
  });
  return () => data.subscription.unsubscribe();
}

export async function signInWithIdentifier(identifier, password) {
  const client = await getClient();
  if (!client) {
    throw new Error("Unable to connect to Supabase.");
  }

  const trimmed = identifier.trim();
  let email = trimmed;

  // If the user typed a username (no '@'), resolve its registered email via RPC.
  if (!trimmed.includes("@")) {
    const resolved = await resolveEmailFromUsername(trimmed);
    if (!resolved) {
      throw new Error("Invalid username or password.");
    }
    email = resolved;
  }

  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error) {
    if (/invalid login credentials/i.test(error.message)) {
      throw new Error("Invalid username or password.");
    }
    throw error;
  }

  let account = null;
  try {
    account = await fetchUserAccount(data.user);
  } catch {
    // Non-fatal fallback
  }

  const username =
    account?.username ||
    data.user?.user_metadata?.username ||
    (trimmed.includes("@") ? trimmed.split("@")[0] : trimmed);
  const fullName = typeof account?.full_name === "string" ? account.full_name.trim() : "";
  const displayName = resolveDisplayName(account, data.user);

  return { session: data.session, user: data.user, email, username, fullName, displayName, account };
}

export async function signUpWithUsername(username, email, password) {
  const client = await getClient();
  if (!client) {
    throw new Error("Unable to connect to Supabase.");
  }

  const rawUsername = String(username ?? "");
  const usernameErr = validateUsername(rawUsername);
  if (usernameErr) throw new Error(usernameErr);

  const passwordErr = validatePassword(password);
  if (passwordErr) throw new Error(passwordErr);

  const cleanEmail = email.trim();

  // Check if username is already taken before creating auth account
  const available = await isUsernameAvailable(rawUsername);
  if (!available) {
    throw new Error("That username is already taken. Please choose another.");
  }

  const { data, error } = await client.auth.signUp({
    email: cleanEmail,
    password,
    options: {
      data: { username: rawUsername }
    }
  });
  if (error) throw error;

  let account = null;
  if (data.session && data.user) {
    try {
      account = await ensureUsernameSaved(data.user, rawUsername);
    } catch {
      account = await fetchUserAccount(data.user).catch(() => null);
    }
  }

  return {
    session: data.session,
    user: data.user,
    email: cleanEmail,
    username: account?.username || rawUsername,
    fullName: typeof account?.full_name === "string" ? account.full_name.trim() : "",
    displayName: resolveDisplayName(account, data.user),
    account
  };
}

export async function verifyCurrentPassword({ email, currentPassword }) {
  const client = await getClient();
  if (!client) {
    throw new Error("Unable to connect to Supabase.");
  }
  if (!email) {
    throw new Error("Could not determine your account email. Please sign in again.");
  }
  if (!currentPassword) {
    throw new Error("Please enter your current password.");
  }

  const { error } = await client.auth.signInWithPassword({
    email,
    password: currentPassword
  });
  if (error) {
    if (/invalid login credentials/i.test(error.message)) {
      throw new Error("Current password is incorrect.");
    }
    throw error;
  }
  return true;
}

export async function updateAccountPassword({ newPassword, currentPassword = "" }) {
  const client = await getClient();
  if (!client) {
    throw new Error("Unable to connect to Supabase.");
  }
  const passwordErr = validatePassword(newPassword);
  if (passwordErr) throw new Error(passwordErr);
  if (currentPassword && currentPassword === newPassword) {
    throw new Error("New password must be different from your current password.");
  }

  const { error } = await client.auth.updateUser({ password: newPassword });
  if (error) throw error;
}

export async function changeUserPassword({ email, currentPassword, newPassword }) {
  await verifyCurrentPassword({ email, currentPassword });
  await updateAccountPassword({ newPassword, currentPassword });
}

export async function sendPasswordReset(identifier) {
  const client = await getClient();
  if (!client) {
    throw new Error("Unable to connect to Supabase.");
  }

  const trimmed = identifier.trim();
  let email = trimmed;
  if (!trimmed.includes("@")) {
    const resolved = await resolveEmailFromUsername(trimmed);
    if (!resolved) {
      throw new Error("No account found with that username.");
    }
    email = resolved;
  }

  const redirectTo = `${window.location.origin}${window.location.pathname}`;
  const { error } = await client.auth.resetPasswordForEmail(email, { redirectTo });
  if (error) throw error;
}

export function isAdminUser(user) {
  return user?.app_metadata?.role === "admin";
}

async function callAdminEndpoint(method, body, { isRetry = false } = {}) {
  const { url, anonKey } = getConfig();
  const client = await getClient();
  if (!client) throw new Error("Unable to connect to Supabase.");

  const { data: sessionData } = await client.auth.getSession();
  let accessToken = sessionData?.session?.access_token;
  if (!accessToken) {
    const err = new Error("Your session expired. Please sign in again.");
    err.status = 401;
    throw err;
  }

  const response = await fetch(`${url}/functions/v1/admin-users`, {
    method,
    cache: "no-store",
    headers: {
      apikey: anonKey,
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json"
    },
    body: body ? JSON.stringify(body) : undefined
  });

  // If the JWT was stale or refreshed, try refreshing once before failing.
  if (response.status === 401 && !isRetry) {
    const { data: refreshed, error: refreshErr } = await client.auth.refreshSession();
    if (!refreshErr && refreshed?.session?.access_token) {
      return callAdminEndpoint(method, body, { isRetry: true });
    }
  }

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const err = new Error(payload.error || `Admin request failed (${response.status}).`);
    err.status = response.status;
    throw err;
  }
  return payload;
}

export async function adminListUsers() {
  return callAdminEndpoint("GET");
}

export async function adminCreateUser({ username, email, password, role }) {
  return callAdminEndpoint("POST", { username, email, password, role });
}

export async function adminResetUserPassword(userId, password) {
  return callAdminEndpoint("PATCH", { userId, password });
}

export async function adminConfirmUserEmail(userId) {
  return callAdminEndpoint("PATCH", { userId, confirmEmail: true });
}

export async function adminDeleteUser(userId) {
  return callAdminEndpoint("DELETE", { userId });
}

export async function signOutUser() {
  const client = await getClient();
  if (!client) return;
  const { error } = await client.auth.signOut();
  if (error) throw error;
}
