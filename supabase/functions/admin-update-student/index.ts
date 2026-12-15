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
    if (!authHeader?.startsWith("Bearer ")) return reply({ error: "Sign in as an administrator first." }, 401);
    const token = authHeader.slice("Bearer ".length);
    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: authData, error: authError } = await userClient.auth.getUser(token);
    if (authError || !authData.user) return reply({ error: "Your session is invalid. Sign in again." }, 401);

    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: requester, error: requesterError } = await adminClient
      .from("profiles").select("role, is_active").eq("id", authData.user.id).single();
    if (requesterError || requester?.role !== "admin" || requester.is_active !== true) {
      return reply({ error: "Administrator access required." }, 403);
    }

    const body = await req.json();
    const studentId = String(body.student_id ?? "").trim();
    const fullName = String(body.full_name ?? "").trim();
    const email = String(body.email ?? "").trim().toLowerCase();
    const admissionNumber = body.admission_number ? String(body.admission_number).trim() : null;
    if (!studentId || !fullName || !email || !/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email)) {
      return reply({ error: "Enter a valid student ID, full name and email address." }, 400);
    }

    const { data: student, error: studentError } = await adminClient
      .from("profiles").select("id, role, email").eq("id", studentId).single();
    if (studentError || !student || student.role !== "student") {
      return reply({ error: "The selected student account could not be found." }, 404);
    }

    const { error: authUpdateError } = await adminClient.auth.admin.updateUserById(studentId, {
      email,
      email_confirm: true,
      user_metadata: { full_name: fullName },
    });
    if (authUpdateError) return reply({ error: authUpdateError.message }, 400);

    const { error: profileUpdateError } = await adminClient.from("profiles").update({
      full_name: fullName,
      email,
      admission_number: admissionNumber,
    }).eq("id", studentId);
    if (profileUpdateError) {
      await adminClient.auth.admin.updateUserById(studentId, {
        email: student.email,
        email_confirm: true,
      });
      return reply({ error: "The student profile could not be updated. The email change was rolled back." }, 500);
    }

    return reply({ id: studentId, full_name: fullName, email, admission_number: admissionNumber });
  } catch (error) {
    console.error("[admin-update-student] Unexpected error:", error instanceof Error ? error.message : String(error));
    return reply({ error: "Unexpected server error while updating the student account." }, 500);
  }
});

function reply(payload: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}
