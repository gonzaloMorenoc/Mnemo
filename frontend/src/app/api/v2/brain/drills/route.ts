import { NextRequest } from "next/server";
import { proxyToBackend } from "@/lib/server/proxy";

export async function POST(request: NextRequest) {
  return proxyToBackend(request, `/v2/brain/drills${request.nextUrl.search}`, {
    method: "POST", body: await request.text(), contentType: "application/json",
  });
}

export const maxDuration = 60;
