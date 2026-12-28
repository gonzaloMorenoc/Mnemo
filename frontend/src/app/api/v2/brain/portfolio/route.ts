import { NextRequest } from "next/server";
import { proxyToBackend } from "@/lib/server/proxy";

export function GET(request: NextRequest) {
  return proxyToBackend(request, `/v2/brain/portfolio${request.nextUrl.search}`, { method: "GET" });
}

export const maxDuration = 60;
