import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET() {
  const versionCode = 25;
  const versionName = "4.4";
  const apkUrl = "https://hari07.tech/downloads/jarvis.apk";
  const notes = "Remote desktop approval, session cleanup and error reporting improvements. Update the Windows agent at https://hari07.tech/downloads/jarvis-agent-4.4.zip.";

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
