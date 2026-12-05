import { NextResponse } from "next/server";
import { authorizePolicy } from "@/lib/server-store";

export const dynamic = "force-dynamic";

interface AuthorizeBody {
  approved?: unknown;
}

export async function POST(request: Request, { params }: { params: { id: string } }) {
  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return NextResponse.json({ error: "Invalid policy action id" }, { status: 400 });
  }

  const body = (await request.json().catch(() => null)) as AuthorizeBody | null;
  if (body?.approved !== undefined && typeof body.approved !== "boolean") {
    return NextResponse.json({ error: "approved must be a boolean" }, { status: 400 });
  }

  const action = await authorizePolicy(id, body?.approved as boolean | undefined);
  if (!action) {
    return NextResponse.json({ error: "Policy action not found" }, { status: 404 });
  }

  return NextResponse.json({ success: true, action });
}
