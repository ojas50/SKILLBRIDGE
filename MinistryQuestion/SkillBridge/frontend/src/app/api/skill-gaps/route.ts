import { NextResponse } from "next/server";
import { getSkillGaps } from "@/lib/server-store";

export const dynamic = "force-dynamic";

export async function GET() {
  const data = await getSkillGaps();
  return NextResponse.json({
    source: data.source,
    generated_at: data.generated_at,
    skill_gaps: data.skills,
    total: data.total,
  });
}
