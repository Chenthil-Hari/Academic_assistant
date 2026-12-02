import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET() {
  const versionCode = Number(process.env.JARVIS_APP_VERSION_CODE || "1");
  const versionName = process.env.JARVIS_APP_VERSION_NAME || "1.0";
  const apkUrl = process.env.JARVIS_APP_APK_URL || "";
  const notes =
    process.env.JARVIS_APP_RELEASE_NOTES ||
    "Performance improvements and new J.A.R.V.I.S. capabilities.";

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
