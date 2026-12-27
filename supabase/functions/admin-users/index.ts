import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS"
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json"
    }
  });
}

function getErrMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (err && typeof err === "object" && "message" in err) {
    return String((err as { message: unknown }).message);
  }
  return String(err || "Unexpected server error.");
}

function sanitizeEmail(rawEmail: string, username: string): string {
  const trimmed = rawEmail.trim().toLowerCase();
  if (trimmed) return trimmed;
  const slug =
    username
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9._-]+/g, "-")
      .replace(/^-+|-+$/g, "") || "user";
  return `${slug}@trakex.local`;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return jsonResponse({ error: "Server environment is misconfigured." }, 500);
  }

  const authHeader = req.headers.get("Authorization");
  if (!authHeader) {
    return jsonResponse({ error: "Missing Authorization header." }, 401);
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
    return jsonResponse({ error: "Unauthorized. Please sign in again." }, 401);
  }

  if (caller.app_metadata?.role !== "admin") {
    return jsonResponse({ error: "Forbidden: Admin access required." }, 403);
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false }
  });

  try {
    if (req.method === "GET") {
      const { data: listData, error: listErr } = await adminClient.auth.admin.listUsers({
        page: 1,
        perPage: 1000
      });
      if (listErr) throw listErr;

      const { data: accountsData, error: accErr } = await adminClient
        .from("user_accounts")
        .select("id, username, display_name, email, created_at, updated_at");
      if (accErr) throw accErr;

      const accountMap = new Map(
        (accountsData || []).map((row: { id: string; username?: string; display_name?: string; email?: string }) => [
          row.id,
          row
        ])
      );
      const nowMs = Date.now();
      const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;

      const users = (listData?.users || [])
        .map((u) => {
          const acc = accountMap.get(u.id);
          const role = u.app_metadata?.role === "admin" ? "admin" : "user";
          const username =
            acc?.username ||
            acc?.display_name ||
            (typeof u.user_metadata?.username === "string" ? u.user_metadata.username : null) ||
            (u.email ? u.email.split("@")[0] : "user");
          return {
            id: u.id,
            username,
            email: u.email || acc?.email || "",
            role,
            created_at: u.created_at,
            last_sign_in_at: u.last_sign_in_at || null,
            email_confirmed: Boolean(u.email_confirmed_at),
            password_status: "Encrypted (bcrypt)"
          };
        })
        .sort(
          (a, b) =>
            new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
        );

      const confirmedUsers = users.filter((u) => u.email_confirmed).length;
      const activeLast7Days = users.filter(
        (u) => u.last_sign_in_at && nowMs - new Date(u.last_sign_in_at).getTime() <= sevenDaysMs
      ).length;

      return jsonResponse({
        summary: {
          totalUsers: users.length,
          confirmedUsers,
          activeLast7Days
        },
        users
      });
    }

    if (req.method === "POST") {
      const body = await req.json();
      const username = String(body.username || "").trim();
      const password = String(body.password || "");
      const role = body.role === "admin" ? "admin" : "user";
      const email = sanitizeEmail(String(body.email || ""), username);

      if (username.length < 2 || username.length > 30) {
        return jsonResponse({ error: "Username must be 2 to 30 characters." }, 400);
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return jsonResponse({ error: "Please enter a valid email address." }, 400);
      }
      if (password.length < 6) {
        return jsonResponse({ error: "Password must be at least 6 characters." }, 400);
      }

      const { data: existingUsername } = await adminClient
        .from("user_accounts")
        .select("id")
        .ilike("username", username)
        .maybeSingle();

      if (existingUsername) {
        return jsonResponse({ error: `Username "${username}" is already taken.` }, 409);
      }

      const { data: created, error: createErr } = await adminClient.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { username },
        app_metadata: { role }
      });

      if (createErr) throw createErr;

      if (created.user?.id) {
        await adminClient.from("user_accounts").upsert(
          {
            id: created.user.id,
            email,
            username,
            display_name: username
          },
          { onConflict: "id" }
        );
      }

      return jsonResponse(
        {
          ok: true,
          user: {
            id: created.user.id,
            username,
            email,
            role,
            created_at: created.user.created_at,
            last_sign_in_at: null,
            email_confirmed: true,
            password_status: "Encrypted (bcrypt)"
          }
        },
        201
      );
    }

    if (req.method === "PATCH") {
      const body = await req.json();
      const userId = String(body.userId || "").trim();
      const newPassword = body.password !== undefined ? String(body.password) : undefined;
      const confirmEmail = body.confirmEmail === true;

      if (!userId) {
        return jsonResponse({ error: "userId is required." }, 400);
      }

      const updates: Record<string, unknown> = {};
      if (newPassword !== undefined) {
        if (newPassword.length < 6) {
          return jsonResponse({ error: "New password must be at least 6 characters." }, 400);
        }
        updates.password = newPassword;
      }
      if (confirmEmail) {
        updates.email_confirm = true;
      }

      if (Object.keys(updates).length === 0) {
        return jsonResponse({ error: "No updates provided." }, 400);
      }

      const { error: updateErr } = await adminClient.auth.admin.updateUserById(userId, updates);
      if (updateErr) throw updateErr;

      return jsonResponse({ ok: true });
    }

    if (req.method === "DELETE") {
      const body = await req.json();
      const userId = String(body.userId || "").trim();

      if (!userId) {
        return jsonResponse({ error: "userId is required." }, 400);
      }
      if (userId === caller.id) {
        return jsonResponse({ error: "You cannot delete your own active admin account." }, 400);
      }

      const { error: deleteErr } = await adminClient.auth.admin.deleteUser(userId);
      if (deleteErr) throw deleteErr;

      return jsonResponse({ ok: true });
    }

    return jsonResponse({ error: "Method not allowed." }, 405);
  } catch (err) {
    return jsonResponse({ error: getErrMessage(err) }, 400);
  }
});
