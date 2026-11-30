import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export async function requireAuthenticatedUser() {
  try {
    const supabase = await createClient();
    const { data: { user }, error } = await supabase.auth.getUser();
    if (error || !user) {
      return {
        supabase: null,
        user: null,
        response: NextResponse.json(
          { error: "Authentication is required to use molecular informatics." },
          { status: 401 }
        ),
      };
    }
    return { supabase, user, response: null };
  } catch {
    return {
      supabase: null,
      user: null,
      response: NextResponse.json(
        { error: "Authentication could not be verified." },
        { status: 401 }
      ),
    };
  }
}
