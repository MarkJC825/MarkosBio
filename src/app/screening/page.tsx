import { redirect } from "next/navigation";

export default async function LegacyScreeningPage({
  searchParams,
}: {
  searchParams: Promise<{ targetId?: string; targetName?: string; structureAccession?: string }>;
}) {
  const params = await searchParams;
  const query = new URLSearchParams();
  if (params.targetId) query.set("targetId", params.targetId);
  if (params.targetName) query.set("targetName", params.targetName);
  if (params.structureAccession) query.set("structureAccession", params.structureAccession);
  redirect("/docking" + (query.size ? "?" + query.toString() : ""));
}
