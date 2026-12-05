import { NextResponse } from "next/server";
import { getPlacementAnalytics } from "@/lib/server-store";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json(await getPlacementAnalytics());
}
