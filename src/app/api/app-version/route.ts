import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET() {
  const versionCode = Number(process.env.JARVIS_APP_VERSION_CODE || "7");
  const versionName = process.env.JARVIS_APP_VERSION_NAME || "2.1";
  const apkUrl =
    process.env.JARVIS_APP_APK_URL || "https://hari07.tech/downloads/jarvis.apk";
  const notes =
    process.env.JARVIS_APP_RELEASE_NOTES ||
    "2-way cloud sync between J.A.R.V.I.S. APK and hari07.tech (Study Goal, Up Next tasks & Devices).";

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
