// Trakex My Accounts API module
// - UPI ID: encrypted/decrypted strictly server-side via the `my-account` Edge Function
//   using AES-256-GCM (random 96-bit IV + 128-bit auth tag + user_id-bound AAD).
// - Cards: bank_name + card_name nickname ONLY (never card numbers/expiry/CVV),
//   strictly isolated per user via Postgres RLS on public.user_cards.

import { getClient, getConfig } from "./auth.js?v=58";

const UPI_REGEX = /^[a-zA-Z0-9._-]{2,256}@[a-zA-Z]{2,64}$/;

export function isValidUpiId(value) {
  return UPI_REGEX.test(String(value || "").trim());
}

async function callMyAccountEndpoint(method, body, { isRetry = false, query = "" } = {}) {
  const { url, anonKey } = getConfig();
  const client = await getClient();
  if (!client) throw new Error("Unable to connect to Supabase.");

  const { data: sessionData } = await client.auth.getSession();
  const accessToken = sessionData?.session?.access_token;
  if (!accessToken) {
    const err = new Error("Your session expired. Please sign in again.");
    err.status = 401;
    throw err;
  }

  const response = await fetch(`${url}/functions/v1/my-account${query}`, {
    method,
    cache: "no-store",
    headers: {
      apikey: anonKey,
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json"
    },
    body: body ? JSON.stringify(body) : undefined
  });

  if (response.status === 401 && !isRetry && query !== "?target=account") {
    const { data: refreshed, error: refreshErr } = await client.auth.refreshSession();
    if (!refreshErr && refreshed?.session?.access_token) {
      return callMyAccountEndpoint(method, body, { isRetry: true, query });
    }
  }

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const err = new Error(payload.error || `Account request failed (${response.status}).`);
    err.status = response.status;
    throw err;
  }
  return payload;
}

/* --------------------------------------------------------------------------
   Encrypted UPI ID (via my-account Edge Function — AES-256-GCM)
   -------------------------------------------------------------------------- */
export async function fetchDecryptedUpi() {
  return callMyAccountEndpoint("GET");
}

export async function saveEncryptedUpi(upiId) {
  const clean = String(upiId || "").trim().toLowerCase();
  if (!isValidUpiId(clean)) {
    throw new Error("Please enter a valid UPI ID (e.g. name@okaxis or 9876543210@ybl).");
  }
  return callMyAccountEndpoint("PUT", { upiId: clean });
}

export async function deleteUpi() {
  return callMyAccountEndpoint("DELETE");
}

export async function deleteMyAccount(currentPassword) {
  if (!currentPassword) {
    throw new Error("Please enter your current password to delete your account.");
  }
  return callMyAccountEndpoint("DELETE", { currentPassword }, { query: "?target=account" });
}

export async function buildTripUpiPayLink({ tripId, toUserId, amount, tripName, tripDate }) {
  return callMyAccountEndpoint(
    "POST",
    { tripId, toUserId, amount, tripName, tripDate },
    { query: "?action=trip-pay-link" }
  );
}

/* --------------------------------------------------------------------------
   User Cards (public.user_cards via RLS)
   -------------------------------------------------------------------------- */
export async function fetchUserCards() {
  const client = await getClient();
  if (!client) throw new Error("Unable to connect to Supabase.");

  const { data, error } = await client
    .from("user_cards")
    .select("id, bank_name, card_name, card_type, statement_day, due_day, created_at, updated_at")
    .order("created_at", { ascending: false });

  if (error) throw error;
  return data || [];
}

function buildCardPayload({ bank_name, card_name, card_type = "debit", statement_day = null, due_day = null }) {
  const type = card_type === "credit" ? "credit" : "debit";
  const payload = {
    bank_name: String(bank_name || "").trim(),
    card_name: String(card_name || "").trim(),
    card_type: type,
    statement_day: null,
    due_day: null
  };

  if (type === "credit") {
    const stmt = Number(statement_day);
    const due = Number(due_day);
    if (!Number.isInteger(stmt) || stmt < 1 || stmt > 31) {
      throw new Error("Statement generation date must be between 1 and 31.");
    }
    if (!Number.isInteger(due) || due < 1 || due > 31) {
      throw new Error("Bill due date must be between 1 and 31.");
    }
    payload.statement_day = stmt;
    payload.due_day = due;
  }

  return payload;
}

export async function createUserCard(input) {
  const client = await getClient();
  if (!client) throw new Error("Unable to connect to Supabase.");

  const { data, error } = await client
    .from("user_cards")
    .insert(buildCardPayload(input))
    .select("id, bank_name, card_name, card_type, statement_day, due_day, created_at, updated_at")
    .single();

  if (error) throw error;
  return data;
}

export async function updateUserCard(id, input) {
  const client = await getClient();
  if (!client) throw new Error("Unable to connect to Supabase.");

  const { data, error } = await client
    .from("user_cards")
    .update(buildCardPayload(input))
    .eq("id", id)
    .select("id, bank_name, card_name, card_type, statement_day, due_day, created_at, updated_at")
    .single();

  if (error) throw error;
  return data;
}

export async function deleteUserCard(id) {
  const client = await getClient();
  if (!client) throw new Error("Unable to connect to Supabase.");

  const { error } = await client.from("user_cards").delete().eq("id", id);
  if (error) throw error;
}

/* --------------------------------------------------------------------------
   Friends / Connections (mobile no, email, or username exact-match search)
   -------------------------------------------------------------------------- */
export async function searchUserForFriend(query) {
  const clean = String(query || "").trim();
  if (clean.length < 2) {
    throw new Error("Enter at least 2 characters of a username, email, or mobile number.");
  }
  const client = await getClient();
  if (!client) throw new Error("Unable to connect to Supabase.");

  const { data, error } = await client.rpc("search_user_for_friend", {
    p_query: clean
  });
  if (error) throw error;
  return data || [];
}

export async function fetchMyFriends() {
  const client = await getClient();
  if (!client) throw new Error("Unable to connect to Supabase.");

  const { data, error } = await client.rpc("list_my_friends");
  if (error) throw error;
  return data || [];
}

export async function addFriend(friendId) {
  const client = await getClient();
  if (!client) throw new Error("Unable to connect to Supabase.");

  const { data, error } = await client.rpc("add_friend", {
    p_friend_id: friendId
  });
  if (error) throw error;
  return data;
}

export async function removeFriend(friendId) {
  const client = await getClient();
  if (!client) throw new Error("Unable to connect to Supabase.");

  const { error } = await client.rpc("remove_friend", {
    p_friend_id: friendId
  });
  if (error) throw error;
}
