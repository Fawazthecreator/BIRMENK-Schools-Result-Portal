import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return reply({ error: "Method not allowed" }, 405);

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !anonKey || !serviceRoleKey) {
      return reply({ error: "The account service is not configured." }, 500);
    }

    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return reply({ error: "Sign in as an administrator first." }, 401);
    }

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: authData, error: authError } =
      await userClient.auth.getUser(authHeader.slice(7));
    if (authError || !authData.user) {
      return reply({ error: "Your session is invalid. Sign in again." }, 401);
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data: requester, error: requesterError } = await adminClient
      .from("profiles")
      .select("role, is_active")
      .eq("id", authData.user.id)
      .single();

    if (requesterError || requester?.role !== "admin" || requester.is_active !== true) {
      return reply({ error: "Administrator access required." }, 403);
    }

    const body = await req.json();
    const targetUserId = String(body.user_id ?? "").trim();
    if (!targetUserId) return reply({ error: "Select an account to reactivate." }, 400);
    if (targetUserId === authData.user.id) {
      return reply({ error: "Your administrator account is already active." }, 400);
    }

    const { data: target, error: targetError } = await adminClient
      .from("profiles")
      .select("id, role, is_active, full_name")
      .eq("id", targetUserId)
      .single();

    if (targetError || !target) {
      return reply({ error: "The selected account could not be found." }, 404);
    }
    if (target.role === "admin") {
      return reply({ error: "Administrator accounts cannot be changed here." }, 403);
    }
    if (target.is_active === true) {
      return reply({ error: "This account is already active." }, 400);
    }

    const { error: updateError } = await adminClient
      .from("profiles")
      .update({ is_active: true })
      .eq("id", targetUserId);

    if (updateError) {
      console.error("[admin-reactivate-user] Profile update failed:", updateError.message);
      return reply({ error: "Could not reactivate this account." }, 500);
    }

    return reply({
      success: true,
      user_id: targetUserId,
      full_name: target.full_name
    }, 200);
  } catch (error) {
    console.error("[admin-reactivate-user] Unexpected error:", error instanceof Error ? error.message : String(error));
    return reply({ error: "Unexpected server error while reactivating the account." }, 500);
  }
});

function reply(payload: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}
