import { NextResponse } from "next/server";
import { registrationInfo } from "@/lib/server/users";

export const dynamic = "force-dynamic";

/** GET /api/auth/status → бүртгэлийн хуудсанд: анхны хэрэглэгч эсэх, урилгын код хэрэгтэй эсэх */
export async function GET() {
  return NextResponse.json(await registrationInfo(), { headers: { "cache-control": "no-store" } });
}
