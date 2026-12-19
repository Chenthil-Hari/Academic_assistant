import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET() {
  const versionCode = Number(process.env.JARVIS_APP_VERSION_CODE || "20");
  const versionName = process.env.JARVIS_APP_VERSION_NAME || "3.4";
  const apkUrl =
    process.env.JARVIS_APP_APK_URL || "https://hari07.tech/downloads/jarvis.apk";
  const notes =
    process.env.JARVIS_APP_RELEASE_NOTES ||
    "Animated 3D voice orb, gallery screenshots, faster voice playback and direct encrypted laptop commands. Update the Windows agent at https://hari07.tech/downloads/jarvis-agent-3.4.zip.";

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
