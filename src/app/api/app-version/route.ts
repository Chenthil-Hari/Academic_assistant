import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET() {
  const versionCode = 22;
  const versionName = "4.1";
  const apkUrl = "https://hari07.tech/downloads/jarvis.apk";
  const notes = "Cinematic artwork, more resilient Wi-Fi monitoring and Windows drive browsing. Update the Windows agent at https://hari07.tech/downloads/jarvis-agent-4.1.zip.";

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
