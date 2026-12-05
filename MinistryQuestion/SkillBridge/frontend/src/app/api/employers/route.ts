import { NextResponse } from "next/server";
import { addEmployer, getEmployers, type NewEmployerInput } from "@/lib/server-store";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json(await getEmployers());
}

interface EmployerBody {
  name?: unknown;
  industry?: unknown;
  openings?: unknown;
  skills_needed?: unknown;
  location?: unknown;
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as EmployerBody | null;
  if (!body) {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  if (typeof body.name !== "string" || body.name.trim().length < 2) {
    return NextResponse.json({ error: "name is required" }, { status: 400 });
  }
  if (typeof body.industry !== "string" || body.industry.trim().length < 2) {
    return NextResponse.json({ error: "industry is required" }, { status: 400 });
  }
  if (typeof body.openings !== "number" || !Number.isFinite(body.openings) || body.openings < 1) {
    return NextResponse.json({ error: "openings must be a positive number" }, { status: 400 });
  }
  if (
    !Array.isArray(body.skills_needed) ||
    body.skills_needed.length === 0 ||
    body.skills_needed.some((skill) => typeof skill !== "string")
  ) {
    return NextResponse.json({ error: "skills_needed must be a non-empty array of strings" }, { status: 400 });
  }
  if (body.location !== undefined && typeof body.location !== "string") {
    return NextResponse.json({ error: "location must be a string" }, { status: 400 });
  }

  const input: NewEmployerInput = {
    name: body.name,
    industry: body.industry,
    openings: body.openings,
    skills_needed: body.skills_needed as string[],
    location: body.location as string | undefined,
  };

  const { legacy } = await addEmployer(input);
  return NextResponse.json({ success: true, employer: legacy }, { status: 201 });
}
