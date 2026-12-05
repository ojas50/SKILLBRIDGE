import { NextResponse } from "next/server";
import { isAllowedCourseStatus, updateCourse } from "@/lib/server-store";

export const dynamic = "force-dynamic";

interface UpdateBody {
  status?: unknown;
  alignment?: unknown;
  added_skills?: unknown;
}

export async function POST(request: Request, { params }: { params: { id: string } }) {
  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return NextResponse.json({ error: "Invalid course id" }, { status: 400 });
  }

  const body = (await request.json().catch(() => null)) as UpdateBody | null;
  if (!body) {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  if (typeof body.status !== "string" || !isAllowedCourseStatus(body.status)) {
    return NextResponse.json(
      { error: "status must be one of: Aligned, Update Needed, Oversupplied, Emerging" },
      { status: 400 }
    );
  }

  if (typeof body.alignment !== "number" || !Number.isFinite(body.alignment)) {
    return NextResponse.json({ error: "alignment must be a number" }, { status: 400 });
  }

  if (
    body.added_skills !== undefined &&
    (!Array.isArray(body.added_skills) ||
      body.added_skills.some((skill) => typeof skill !== "string"))
  ) {
    return NextResponse.json({ error: "added_skills must be an array of strings" }, { status: 400 });
  }

  const course = await updateCourse(id, {
    status: body.status,
    alignment: body.alignment,
    added_skills: (body.added_skills as string[] | undefined) ?? [],
  });

  if (!course) {
    return NextResponse.json({ error: "Course not found" }, { status: 404 });
  }

  return NextResponse.json({ success: true, course });
}
