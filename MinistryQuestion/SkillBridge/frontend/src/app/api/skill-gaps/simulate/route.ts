import { NextResponse } from "next/server";
import { simulateSkillGap } from "@/lib/server-store";

export const dynamic = "force-dynamic";

interface SimulateBody {
  skill_id?: unknown;
  added_capacity_seats?: unknown;
  curriculum_upgrade?: unknown;
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as SimulateBody | null;
  if (!body) {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  if (typeof body.skill_id !== "number" || !Number.isInteger(body.skill_id)) {
    return NextResponse.json({ error: "skill_id must be an integer" }, { status: 400 });
  }
  if (
    typeof body.added_capacity_seats !== "number" ||
    !Number.isFinite(body.added_capacity_seats) ||
    body.added_capacity_seats < 0
  ) {
    return NextResponse.json({ error: "added_capacity_seats must be a non-negative number" }, { status: 400 });
  }
  if (body.curriculum_upgrade !== undefined && typeof body.curriculum_upgrade !== "boolean") {
    return NextResponse.json({ error: "curriculum_upgrade must be a boolean" }, { status: 400 });
  }

  const result = await simulateSkillGap({
    skill_id: body.skill_id,
    added_capacity_seats: body.added_capacity_seats,
    curriculum_upgrade: body.curriculum_upgrade as boolean | undefined,
  });

  if (!result) {
    return NextResponse.json({ error: "Skill gap ID not found" }, { status: 404 });
  }

  return NextResponse.json(result);
}
