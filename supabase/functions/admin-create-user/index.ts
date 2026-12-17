import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req) => {
  console.log("[admin-create-user] Request received:", req.method);

  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return reply({ error: "Method not allowed" }, 405);

  try {
    console.log("[admin-create-user] Checking environment");
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !anonKey || !serviceRoleKey) {
      console.error("[admin-create-user] Required environment variable is missing");
      return reply({ error: "The account service is not configured. Contact the system administrator." }, 500);
    }

    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) return reply({ error: "Sign in as an administrator first." }, 401);
    const token = authHeader.slice("Bearer ".length);

    console.log("[admin-create-user] Starting admin session verification");
    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: authData, error: authError } = await userClient.auth.getUser(token);
    if (authError || !authData.user) {
      console.error("[admin-create-user] Admin session verification failed:", authError?.message ?? "No user returned");
      return reply({ error: "Your session is invalid. Sign in again." }, 401);
    }
    console.log("[admin-create-user] Admin session verified");

    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    console.log("[admin-create-user] Checking administrator profile");
    const { data: requester, error: requesterError } = await adminClient
      .from("profiles").select("role, is_active").eq("id", authData.user.id).single();
    if (requesterError || requester?.role !== "admin" || requester.is_active !== true) {
      console.error("[admin-create-user] Administrator profile check failed:", requesterError?.message ?? "Role or active check failed");
      return reply({ error: "Administrator access required." }, 403);
    }
    console.log("[admin-create-user] Administrator profile verified");

    const body = await req.json();
    const fullName = String(body.full_name ?? "").trim();
    const email = String(body.email ?? "").trim().toLowerCase();
    const suppliedPassword = String(body.password ?? "");
    const role = String(body.role ?? "");

    if (!fullName || !email || !["student", "teacher", "admin"].includes(role)) {
      return reply({ error: "Enter a name, email and valid account type." }, 400);
    }

    let password = suppliedPassword;
    let admissionNumber: string | null = null;
    let staffNumber: string | null = null;
    let temporaryPassword: string | null = null;

    if (role === "student") {
      const nameParts = fullName.split(/\s+/).filter(Boolean);
      const surname = nameParts[nameParts.length - 1] ?? "";
      if (surname.length < 3) {
        return reply({ error: "The surname must contain at least three characters to create the student temporary password." }, 400);
      }

      temporaryPassword = surname + "1234";
      password = temporaryPassword;

      const { data: identifier, error: identifierError } = await adminClient.rpc(
        "admin_allocate_account_identifier",
        { p_target_role: "student" },
      );
      if (identifierError || !identifier) {
        console.error("[admin-create-user] Student identifier generation failed:", identifierError?.message);
        return reply({ error: "Could not generate the student admission number. Check the account identifier database function and try again." }, 500);
      }
      admissionNumber = String(identifier);
    } else if (role === "teacher") {
      const nameParts = fullName.split(/\s+/).filter(Boolean);
      const surname = nameParts[nameParts.length - 1] ?? "";
      if (surname.length < 3) {
        return reply({ error: "The teacher's surname must contain at least three characters to create the temporary password." }, 400);
      }
      temporaryPassword = surname + "1234";
      password = temporaryPassword;

      const { data: identifier, error: identifierError } = await adminClient.rpc(
        "admin_allocate_account_identifier",
        { p_target_role: "teacher" },
      );
      if (identifierError || !identifier) {
        console.error("[admin-create-user] Staff identifier generation failed:", identifierError?.message);
        return reply({ error: "Could not generate the staff number. Check the account identifier database function and try again." }, 500);
      }
      staffNumber = String(identifier);
    } else if (!suppliedPassword || suppliedPassword.length < 8) {
      return reply({ error: "Enter a password of at least 8 characters for the administrator." }, 400);
    }

    console.log("[admin-create-user] Starting Auth user creation");
    const { data: created, error: createError } = await adminClient.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: fullName },
    });
    if (createError || !created.user) {
      console.error("[admin-create-user] Auth user creation failed:", createError?.message ?? "No user returned");
      return reply({ error: createError?.message || "Could not create the account." }, 400);
    }
    console.log("[admin-create-user] Auth user created");

    const profileUpdate: Record<string, unknown> = {
      full_name: fullName,
      email,
      role,
      admission_number: role === "student" ? admissionNumber : null,
      staff_number: role === "teacher" ? staffNumber : null,
      is_active: true,
    };

    console.log("[admin-create-user] Starting school profile update");
    const { error: updateError } = await adminClient
      .from("profiles").update(profileUpdate).eq("id", created.user.id);
    if (updateError) {
      console.error("[admin-create-user] School profile update failed:", updateError.message);
      console.log("[admin-create-user] Rolling back Auth user");
      await adminClient.auth.admin.deleteUser(created.user.id);
      return reply({ error: "The school profile could not be completed. The new account was rolled back." }, 500);
    }

    console.log("[admin-create-user] Account creation completed successfully");
    return reply({
      id: created.user.id,
      full_name: fullName,
      email,
      role,
      admission_number: admissionNumber,
      staff_number: staffNumber,
      temporary_password: temporaryPassword,
    }, 200);
  } catch (error) {
    console.error("[admin-create-user] Unexpected error:", error instanceof Error ? error.message : String(error));
    return reply({ error: "Unexpected server error while creating the account. Check the function logs." }, 500);
  }
});

function reply(payload: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}
