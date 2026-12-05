import { NextResponse } from "next/server";
import { getCourseById } from "@/lib/server-store";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: { id: string } }) {
  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return NextResponse.json({ error: "Invalid course id" }, { status: 400 });
  }

  const data = await getCourseById(id);
  if (!data) {
    return NextResponse.json({ error: "Course not found" }, { status: 404 });
  }

  return NextResponse.json({
    source: data.source,
    generated_at: data.generated_at,
    course: data.course,
  });
}
