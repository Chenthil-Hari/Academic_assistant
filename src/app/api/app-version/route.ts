import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET() {
  const versionCode = 26;
  const versionName = "4.5";
  const apkUrl = "https://hari07.tech/downloads/jarvis.apk";
  const notes = "Minimize and resume the same remote desktop session until its original 15-minute expiry. Update the Windows agent at https://hari07.tech/downloads/jarvis-agent-4.5.zip.";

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
