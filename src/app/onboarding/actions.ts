"use server";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export async function createWorkspace(formData: FormData) {
  const name = String(formData.get("name") || "").trim();
  if (name.length < 2 || name.length > 120) redirect("/onboarding?error=invalid_name");

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const baseSlug = name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48) || "research-workspace";
  const workspaceSlug = `${baseSlug}-${user.id.replaceAll("-", "").slice(0, 8)}`;

  const workspaceRpc = supabase as unknown as { rpc: (name: "create_workspace", args: { workspace_name: string; workspace_slug: string }) => Promise<{ error: { message: string } | null }> };
  const { error } = await workspaceRpc.rpc("create_workspace", {
    workspace_name: name,
    workspace_slug: workspaceSlug,
  });
  if (error) redirect("/onboarding?error=workspace_failed");
  redirect("/programmes");
}
