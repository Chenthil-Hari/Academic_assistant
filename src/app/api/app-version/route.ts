import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET() {
  const versionCode = Number(process.env.JARVIS_APP_VERSION_CODE || "17");
  const versionName = process.env.JARVIS_APP_VERSION_NAME || "3.1";
  const apkUrl =
    process.env.JARVIS_APP_APK_URL || "https://hari07.tech/downloads/jarvis.apk";
  const notes =
    process.env.JARVIS_APP_RELEASE_NOTES ||
    "Fixes laptop pairing on Wi-Fi networks that use globally numbered local addresses. Improved pairing error guidance.";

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
