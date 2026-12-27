// Trakex Supabase Auth & Account module
// - Passwords are NEVER stored in plaintext or GitHub: Supabase Auth bcrypt-hashes
//   them in auth.users.
// - Usernames & emails are synced into public.user_accounts (protected by RLS).

const REMEMBER_USER_KEY = "trakex_remembered_user";

let supabaseClientPromise = null;

export function getConfig() {
  const cfg = window.TRAKEX_CONFIG || {};
  const url = (cfg.supabaseUrl || "").trim();
  const anonKey = (cfg.supabaseAnonKey || "").trim();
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

async function getClient() {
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
   Account Profile Sync (public.user_accounts)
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

export async function signInWithEmail(email, password) {
  const client = await getClient();
  if (!client) {
    throw new Error("Supabase is not configured. Check config.js.");
  }
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error) throw error;

  let account = null;
  try {
    account = await fetchUserAccount(data.user);
  } catch {
    // Non-fatal; fallback to auth metadata
  }

  const username =
    account?.username ||
    account?.display_name ||
    data.user?.user_metadata?.username ||
    email.split("@")[0];

  return { session: data.session, user: data.user, username, account };
}

export async function signUpWithUsername(username, email, password) {
  const client = await getClient();
  if (!client) {
    throw new Error("Supabase is not configured. Check config.js.");
  }

  const cleanUsername = username.trim();
  const { data, error } = await client.auth.signUp({
    email,
    password,
    options: {
      data: { username: cleanUsername }
    }
  });
  if (error) throw error;

  // When email confirmation is off, Supabase returns an active session immediately.
  // Confirm the profile row in public.user_accounts is saved with the chosen username.
  let account = null;
  if (data.session && data.user) {
    try {
      account = await ensureUsernameSaved(data.user, cleanUsername);
    } catch {
      // Trigger already creates the row with username from raw_user_meta_data
      account = await fetchUserAccount(data.user).catch(() => null);
    }
  }

  return {
    session: data.session,
    user: data.user,
    username: account?.username || cleanUsername,
    account
  };
}

export async function sendPasswordReset(email) {
  const client = await getClient();
  if (!client) {
    throw new Error("Supabase is not configured. Check config.js.");
  }
  const redirectTo = `${window.location.origin}${window.location.pathname}`;
  const { error } = await client.auth.resetPasswordForEmail(email, { redirectTo });
  if (error) throw error;
}

export async function signOutUser() {
  const client = await getClient();
  if (!client) return;
  const { error } = await client.auth.signOut();
  if (error) throw error;
}
