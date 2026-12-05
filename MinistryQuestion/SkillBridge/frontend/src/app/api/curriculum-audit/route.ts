import { NextResponse } from "next/server";
import { runCurriculumAudit } from "@/lib/server-store";

export const dynamic = "force-dynamic";

interface AuditBody {
  course_name?: unknown;
  target_job_role?: unknown;
  syllabus_text?: unknown;
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as AuditBody | null;
  if (!body) {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  if (typeof body.course_name !== "string" || body.course_name.trim().length < 2) {
    return NextResponse.json({ error: "course_name is required" }, { status: 400 });
  }
  if (typeof body.target_job_role !== "string" || body.target_job_role.trim().length < 2) {
    return NextResponse.json({ error: "target_job_role is required" }, { status: 400 });
  }
  if (typeof body.syllabus_text !== "string" || body.syllabus_text.trim().length < 10) {
    return NextResponse.json({ error: "syllabus_text must be at least 10 characters" }, { status: 400 });
  }

  const result = await runCurriculumAudit({
    course_name: body.course_name,
    target_job_role: body.target_job_role,
    syllabus_text: body.syllabus_text,
  });

  return NextResponse.json(result);
}
