import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET() {
  const versionCode = 27;
  const versionName = "4.6";
  const apkUrl = "https://hari07.tech/downloads/jarvis.apk";
  const notes = "Optional Tailscale internet access, adaptive remote desktop, file previews and search, and automatic connection recovery. Update the Windows agent at https://hari07.tech/downloads/jarvis-agent-4.6.zip.";

  return NextResponse.json(
    {
      versionCode,
      versionName,
      apkUrl,
      notes,
    },
    {
      headers: {
        "Cache-Control": "no-store",
      },
    }
  );
}
