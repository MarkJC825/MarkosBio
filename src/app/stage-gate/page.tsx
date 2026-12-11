import { redirect } from "next/navigation";

type Props = {
  searchParams: Promise<{ compoundId?: string; autoprint?: string }>;
};

export default async function StageGateHandoff({ searchParams }: Props) {
  const params = await searchParams;
  const query = new URLSearchParams({ tab: "stage" });
  if (params.compoundId) query.set("compoundId", params.compoundId);
  redirect("/research-governance?" + query.toString());
}
