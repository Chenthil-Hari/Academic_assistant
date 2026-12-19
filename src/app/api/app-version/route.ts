import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET() {
  const versionCode = 24;
  const versionName = "4.3";
  const apkUrl = "https://hari07.tech/downloads/jarvis.apk";
  const notes = "Browse Pictures, Documents, Music, Videos and all available drives. Move selected items to reversible trash. Update the Windows agent at https://hari07.tech/downloads/jarvis-agent-4.3.zip.";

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
