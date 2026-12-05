import { NextResponse } from "next/server";
import { getCourses } from "@/lib/server-store";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const search = searchParams.get("search") ?? undefined;
  const status = searchParams.get("status") ?? undefined;

  return NextResponse.json(await getCourses(search, status));
}
