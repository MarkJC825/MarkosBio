import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const maxDuration = 30;

export async function POST(request: Request) {
  const upstream = process.env.CHEMINFORMATICS_SERVICE_URL;\n  const token = process.env.CHEMINFORMATICS_SERVICE_TOKEN;
  if (!upstream || !token) {
    return NextResponse.json(
      { error: "The cheminformatics engine has not been connected yet. Configure CHEMINFORMATICS_SERVICE_URL and CHEMINFORMATICS_SERVICE_TOKEN after deploying the RDKit service." },
      { status: 503 }
    );
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }
  try {
    const response = await fetch(new URL("/v1/chemistry/standardise", upstream), {
      method: "POST",
      headers: { "Content-Type": "application/json", "Authorization": `Bearer ${token}` },
      body: JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(25000),
    });
    const payload = await response.json();
    return NextResponse.json(payload, { status: response.status });
  } catch {
    return NextResponse.json(
      { error: "The cheminformatics service could not be reached. Check its deployment and server-side URL." },
      { status: 502 }
    );
  }
}
