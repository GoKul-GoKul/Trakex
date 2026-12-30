import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

/**
 * Trakex My Account Edge Function — Encrypted UPI ID Vault
 *
 * Encryption standard:
 *  - Algorithm: AES-256-GCM (Authenticated Encryption with Associated Data)
 *  - Key size:  256 bits (32 bytes base64-encoded in UPI_ENCRYPTION_KEY secret)
 *  - IV/Nonce:  96 bits (12 bytes), freshly generated via crypto.getRandomValues per write
 *  - Auth tag:  128 bits (built into Web Crypto AES-GCM output)
 *  - AAD:       UTF-8("trakex:upi:v1:<user_id>") — prevents swapping ciphertext across users
 *  - Format:    v<keyVersion>.<base64url(iv)>.<base64url(ciphertext_and_tag)>
 *
 * Key rotation support:
 *  - Set UPI_ENCRYPTION_KEY (current active version, default v1)
 *  - Optional UPI_KEY_VERSION (integer, e.g. 2)
 *  - Optional UPI_ENCRYPTION_KEY_PREV (previous 32-byte base64 key for reading older rows)
 */

const UPI_REGEX = /^[a-zA-Z0-9._-]{2,256}@[a-zA-Z]{2,64}$/;
const IV_LENGTH_BYTES = 12;
const KEY_LENGTH_BYTES = 32;
const TAG_LENGTH_BITS = 128;

function getCorsHeaders(req: Request): Record<string, string> {
  const allowedRaw = (Deno.env.get("ALLOWED_ORIGINS") || "").trim();
  const origin = req.headers.get("Origin") || "";
  let allowOrigin = "*";

  if (allowedRaw) {
    const allowed = allowedRaw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    allowOrigin = allowed.includes(origin) ? origin : allowed[0] || "*";
  }

  return {
    "Access-Control-Allow-Origin": allowOrigin,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
    "Cache-Control": "no-store, no-cache, must-revalidate, private",
    Pragma: "no-cache"
  };
}

function jsonResponse(req: Request, body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...getCorsHeaders(req),
      "Content-Type": "application/json"
    }
  });
}

function base64ToBytes(b64: string): Uint8Array {
  const normalized = b64.replace(/-/g, "+").replace(/_/g, "/");
  const padLen = (4 - (normalized.length % 4)) % 4;
  const padded = normalized + "=".repeat(padLen);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

async function importAesKey(base64Key: string): Promise<CryptoKey> {
  const raw = base64ToBytes(base64Key.trim());
  if (raw.byteLength !== KEY_LENGTH_BYTES) {
    throw new Error(
      `UPI encryption key must decode to exactly ${KEY_LENGTH_BYTES} bytes (256 bits).`
    );
  }
  return crypto.subtle.importKey(
    "raw",
    toArrayBuffer(raw),
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

function buildAad(userId: string, keyVersion: number): Uint8Array {
  return new TextEncoder().encode(`trakex:upi:v${keyVersion}:${userId}`);
}

function maskUpiId(upiId: string): string {
  const [local, handle] = upiId.split("@");
  if (!local || !handle) return "••••";
  if (local.length <= 2) {
    return `${local.charAt(0)}•••@${handle}`;
  }
  const head = local.slice(0, 2);
  const tail = local.length > 4 ? local.slice(-1) : "";
  return `${head}•••${tail}@${handle}`;
}

async function encryptUpiId(
  plaintext: string,
  userId: string,
  key: CryptoKey,
  keyVersion: number
): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(IV_LENGTH_BYTES));
  const encoded = new TextEncoder().encode(plaintext);
  const aad = buildAad(userId, keyVersion);

  const cipherBuffer = await crypto.subtle.encrypt(
    {
      name: "AES-GCM",
      iv: toArrayBuffer(iv),
      additionalData: toArrayBuffer(aad),
      tagLength: TAG_LENGTH_BITS
    },
    key,
    toArrayBuffer(encoded)
  );

  const cipherBytes = new Uint8Array(cipherBuffer);
  return `v${keyVersion}.${bytesToBase64Url(iv)}.${bytesToBase64Url(cipherBytes)}`;
}

async function decryptUpiId(
  payload: string,
  userId: string,
  activeVersion: number,
  activeKey: CryptoKey,
  prevKey: CryptoKey | null
): Promise<string> {
  const parts = payload.split(".");
  if (parts.length !== 3 || !parts[0].startsWith("v")) {
    throw new Error("Stored UPI ciphertext has an unrecognized format.");
  }

  const version = Number(parts[0].slice(1));
  if (!Number.isInteger(version) || version < 1) {
    throw new Error("Invalid encryption key version.");
  }

  const iv = base64ToBytes(parts[1]);
  const cipherBytes = base64ToBytes(parts[2]);
  if (iv.byteLength !== IV_LENGTH_BYTES) {
    throw new Error("Invalid encryption IV length.");
  }

  const key =
    version === activeVersion ? activeKey : prevKey;
  if (!key) {
    throw new Error(`No decryption key configured for version v${version}.`);
  }

  const aad = buildAad(userId, version);
  const plainBuffer = await crypto.subtle.decrypt(
    {
      name: "AES-GCM",
      iv: toArrayBuffer(iv),
      additionalData: toArrayBuffer(aad),
      tagLength: TAG_LENGTH_BITS
    },
    key,
    toArrayBuffer(cipherBytes)
  );

  return new TextDecoder().decode(plainBuffer);
}

function getErrMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (err && typeof err === "object" && "message" in err) {
    return String((err as { message: unknown }).message);
  }
  return String(err || "Unexpected server error.");
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: getCorsHeaders(req) });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const activeKeyRaw = Deno.env.get("UPI_ENCRYPTION_KEY");
  const prevKeyRaw = Deno.env.get("UPI_ENCRYPTION_KEY_PREV");
  const activeVersion = Math.max(1, Number(Deno.env.get("UPI_KEY_VERSION") || "1") || 1);

  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return jsonResponse(req, { error: "Server environment is misconfigured." }, 500);
  }
  if (!activeKeyRaw) {
    return jsonResponse(
      req,
      {
        error:
          "UPI encryption key is not configured. Set the UPI_ENCRYPTION_KEY secret in Supabase Edge Functions."
      },
      500
    );
  }

  const authHeader = req.headers.get("Authorization");
  if (!authHeader) {
    return jsonResponse(req, { error: "Missing Authorization header." }, 401);
  }

  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false, autoRefreshToken: false }
  });

  const {
    data: { user: caller },
    error: callerErr
  } = await userClient.auth.getUser();

  if (callerErr || !caller) {
    return jsonResponse(req, { error: "Unauthorized. Please sign in again." }, 401);
  }

  let activeKey: CryptoKey;
  let prevKey: CryptoKey | null = null;
  try {
    activeKey = await importAesKey(activeKeyRaw);
    if (prevKeyRaw) {
      prevKey = await importAesKey(prevKeyRaw);
    }
  } catch (err) {
    return jsonResponse(req, { error: getErrMessage(err) }, 500);
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false }
  });

  try {
    if (req.method === "GET") {
      const { data: row, error } = await adminClient
        .from("user_upi_details")
        .select("upi_id_encrypted, upi_masked, key_version, updated_at")
        .eq("user_id", caller.id)
        .maybeSingle();

      if (error) throw error;
      if (!row) {
        return jsonResponse(req, {
          hasUpi: false,
          upiId: null,
          upiMasked: null,
          updatedAt: null,
          algorithm: "AES-256-GCM"
        });
      }

      const upiId = await decryptUpiId(
        row.upi_id_encrypted,
        caller.id,
        activeVersion,
        activeKey,
        prevKey
      );

      return jsonResponse(req, {
        hasUpi: true,
        upiId,
        upiMasked: row.upi_masked || maskUpiId(upiId),
        keyVersion: row.key_version,
        updatedAt: row.updated_at,
        algorithm: "AES-256-GCM"
      });
    }

    if (req.method === "PUT" || req.method === "POST") {
      const url = new URL(req.url);
      const action = url.searchParams.get("action");

      // Build a safe NPCI UPI payment link for a Tripex settlement transfer
      if (action === "trip-pay-link") {
        const body = await req.json().catch(() => ({}));
        const tripId = String(body.tripId || "").trim();
        const toUserId = String(body.toUserId || "").trim();
        const amountNum = Number(body.amount || 0);
        const rawTripName = String(body.tripName || "Trip").trim();
        const rawTripDate = String(body.tripDate || "").trim();

        if (!tripId || !toUserId || !Number.isFinite(amountNum) || amountNum <= 0) {
          return jsonResponse(req, { error: "Valid tripId, toUserId, and amount are required." }, 400);
        }

        // Verify BOTH caller and receiver belong to this trip
        const { data: memberships, error: memErr } = await adminClient
          .from("trip_members")
          .select("user_id")
          .eq("trip_id", tripId)
          .in("user_id", [caller.id, toUserId]);
        if (memErr) throw memErr;

        const memberIds = new Set((memberships || []).map((m: { user_id: string }) => m.user_id));
        if (!memberIds.has(caller.id) || !memberIds.has(toUserId)) {
          return jsonResponse(req, { error: "Forbidden: Both users must be members of this trip." }, 403);
        }

        const { data: targetRow, error: upiErr } = await adminClient
          .from("user_upi_details")
          .select("upi_id_encrypted, key_version")
          .eq("user_id", toUserId)
          .maybeSingle();
        if (upiErr) throw upiErr;

        if (!targetRow) {
          return jsonResponse(req, { hasUpi: false, upiPayUrl: null });
        }

        const receiverUpi = await decryptUpiId(
          targetRow.upi_id_encrypted,
          toUserId,
          activeVersion,
          activeKey,
          prevKey
        );

        const { data: targetAcc } = await adminClient
          .from("user_accounts")
          .select("full_name, username")
          .eq("id", toUserId)
          .maybeSingle();

        const receiverName =
          (typeof targetAcc?.full_name === "string" && targetAcc.full_name.trim()) ||
          targetAcc?.username ||
          "Trakex User";

        // Build short UPI-safe transaction note: "<Trip Name> <DDMon>"
        // (alphanumeric + spaces, max 45 chars, %20-encoded so UPI apps never show "+")
        const cleanTrip = rawTripName
          .replace(/[^a-zA-Z0-9 ]+/g, " ")
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, 38);
        let shortDate = "";
        if (/^\d{4}-\d{2}-\d{2}$/.test(rawTripDate)) {
          const [yy, mm, dd] = rawTripDate.split("-").map(Number);
          const mon = new Date(yy, mm - 1, dd).toLocaleString("en-US", { month: "short" });
          shortDate = `${String(dd).padStart(2, "0")}${mon}`;
        }
        const note = `${cleanTrip || "Trip"}${shortDate ? ` ${shortDate}` : ""}`.slice(0, 45);

        const query = [
          `pa=${encodeURIComponent(receiverUpi)}`,
          `pn=${encodeURIComponent(receiverName.slice(0, 40))}`,
          `am=${encodeURIComponent(amountNum.toFixed(2))}`,
          `cu=INR`,
          `tn=${encodeURIComponent(note)}`
        ].join("&");

        return jsonResponse(req, {
          hasUpi: true,
          upiPayUrl: `upi://pay?${query}`,
          note,
          receiverName
        });
      }

      const body = await req.json().catch(() => ({}));
      const rawUpi = String(body.upiId ?? "").trim().toLowerCase();

      if (!rawUpi || !UPI_REGEX.test(rawUpi)) {
        return jsonResponse(
          req,
          { error: "Please enter a valid UPI ID (for example: name@okaxis or 9876543210@ybl)." },
          400
        );
      }

      const encrypted = await encryptUpiId(rawUpi, caller.id, activeKey, activeVersion);
      const masked = maskUpiId(rawUpi);

      const { data: saved, error } = await adminClient
        .from("user_upi_details")
        .upsert(
          {
            user_id: caller.id,
            upi_id_encrypted: encrypted,
            upi_masked: masked,
            key_version: activeVersion
          },
          { onConflict: "user_id" }
        )
        .select("upi_masked, key_version, updated_at")
        .single();

      if (error) throw error;

      return jsonResponse(req, {
        ok: true,
        hasUpi: true,
        upiId: rawUpi,
        upiMasked: saved.upi_masked,
        keyVersion: saved.key_version,
        updatedAt: saved.updated_at,
        algorithm: "AES-256-GCM"
      });
    }

    if (req.method === "DELETE") {
      const url = new URL(req.url);
      const target = url.searchParams.get("target");

      if (target === "account") {
        const body = await req.json().catch(() => ({}));
        const currentPassword = String(body.currentPassword ?? "");
        if (!currentPassword) {
          return jsonResponse(req, { error: "Please enter your current password to confirm deletion." }, 400);
        }
        if (!caller.email) {
          return jsonResponse(req, { error: "Could not verify account email." }, 400);
        }

        // Re-verify caller's current password server-side before permanent deletion
        const verifyClient = createClient(supabaseUrl, anonKey, {
          auth: { persistSession: false, autoRefreshToken: false }
        });
        const { error: verifyErr } = await verifyClient.auth.signInWithPassword({
          email: caller.email,
          password: currentPassword
        });
        if (verifyErr) {
          return jsonResponse(req, { error: "Current password is incorrect." }, 401);
        }

        // Deletes auth.users row; cascades to user_accounts, transactions,
        // user_upi_details, user_cards, and Tripex records automatically.
        const { error: deleteErr } = await adminClient.auth.admin.deleteUser(caller.id);
        if (deleteErr) throw deleteErr;

        return jsonResponse(req, { ok: true, deleted: true });
      }

      const { error } = await adminClient
        .from("user_upi_details")
        .delete()
        .eq("user_id", caller.id);

      if (error) throw error;

      return jsonResponse(req, {
        ok: true,
        hasUpi: false,
        upiId: null,
        upiMasked: null
      });
    }

    return jsonResponse(req, { error: "Method not allowed." }, 405);
  } catch (err) {
    return jsonResponse(req, { error: getErrMessage(err) }, 500);
  }
});
