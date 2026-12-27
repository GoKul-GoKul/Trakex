// Trakex Supabase Auth module
// Handles Sign in, Sign up, Password Reset, Remember Me, and Session state.
// Passwords are NEVER stored in plaintext or in GitHub — Supabase Auth hashes
// them securely with bcrypt inside the database's built-in auth.users table.

const REMEMBER_EMAIL_KEY = "trakex_remembered_email";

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

async function getClient() {
  const { url, anonKey, isConfigured } = getConfig();
  if (!isConfigured) return null;

  if (!supabaseClientPromise) {
    supabaseClientPromise = import("https://esm.sh/@supabase/supabase-js@2")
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

export function getRememberedEmail() {
  try {
    return localStorage.getItem(REMEMBER_EMAIL_KEY) || "";
  } catch {
    return "";
  }
}

export function setRememberedEmail(email, remember) {
  try {
    if (remember && email) {
      localStorage.setItem(REMEMBER_EMAIL_KEY, email);
    } else {
      localStorage.removeItem(REMEMBER_EMAIL_KEY);
    }
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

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
    throw new Error("Supabase is not configured yet. Add your URL and anon key to config.js.");
  }
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return data;
}

export async function signUpWithEmail(email, password) {
  const client = await getClient();
  if (!client) {
    throw new Error("Supabase is not configured yet. Add your URL and anon key to config.js.");
  }
  const { data, error } = await client.auth.signUp({ email, password });
  if (error) throw error;
  return data;
}

export async function sendPasswordReset(email) {
  const client = await getClient();
  if (!client) {
    throw new Error("Supabase is not configured yet. Add your URL and anon key to config.js.");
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
