// Trakex Supabase Auth & Account module
// - Uses Supabase's PUBLIC publishable key (safe in browser apps; data is protected
//   by Postgres Row Level Security). NEVER put a service_role secret key here!
// - Passwords are bcrypt-hashed automatically by Supabase Auth inside auth.users.
// - Usernames & emails are synced into public.user_accounts.
// - Users sign in with their Username + Password (via exact-match RPC lookup).

const DEFAULT_SUPABASE_URL = "https://qsjuvcykrieufainibbc.supabase.co";
const DEFAULT_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_jgaYeATDxgS-6gs53Zbj3g_2Y_hUifm";
const REMEMBER_USER_KEY = "trakex_remembered_user";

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
        username: String(parsed.username || parsed.email.split("@")[0])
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
      localStorage.setItem(
        REMEMBER_USER_KEY,
        JSON.stringify({ email: user.email, username })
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
    .select("id, email, username, display_name")
    .eq("id", user.id)
    .maybeSingle();

  if (error) throw error;
  return data;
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
    .update({ username, display_name: username })
    .eq("id", user.id)
    .select("id, email, username, display_name")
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
    account?.display_name ||
    data.user?.user_metadata?.username ||
    (trimmed.includes("@") ? trimmed.split("@")[0] : trimmed);

  return { session: data.session, user: data.user, email, username, account };
}

export async function signUpWithUsername(username, email, password) {
  const client = await getClient();
  if (!client) {
    throw new Error("Unable to connect to Supabase.");
  }

  const cleanUsername = username.trim();
  const cleanEmail = email.trim();

  // Check if username is already taken before creating auth account
  const existingEmail = await resolveEmailFromUsername(cleanUsername).catch(() => null);
  if (existingEmail) {
    throw new Error("That username is already taken. Please choose another.");
  }

  const { data, error } = await client.auth.signUp({
    email: cleanEmail,
    password,
    options: {
      data: { username: cleanUsername }
    }
  });
  if (error) throw error;

  let account = null;
  if (data.session && data.user) {
    try {
      account = await ensureUsernameSaved(data.user, cleanUsername);
    } catch {
      account = await fetchUserAccount(data.user).catch(() => null);
    }
  }

  return {
    session: data.session,
    user: data.user,
    email: cleanEmail,
    username: account?.username || cleanUsername,
    account
  };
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
