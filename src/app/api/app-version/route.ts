import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET() {
  const versionCode = 28;
  const versionName = "4.7";
  const apkUrl = "https://hari07.tech/downloads/jarvis.apk";
  const notes = "Clear Windows agent update guidance for file browsing and corrected battery reporting. Update the Windows agent at https://hari07.tech/downloads/jarvis-agent-4.7.zip.";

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
