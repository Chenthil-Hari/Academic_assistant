import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET() {
  const versionCode = Number(process.env.JARVIS_APP_VERSION_CODE || "6");
  const versionName = process.env.JARVIS_APP_VERSION_NAME || "2.0";
  const apkUrl =
    process.env.JARVIS_APP_APK_URL || "https://hari07.tech/downloads/jarvis.apk";
  const notes =
    process.env.JARVIS_APP_RELEASE_NOTES ||
    "Complete J.A.R.V.I.S. 2.0 redesign: 3D Holographic Particle Orb, animated waveform, My Day dashboard, Devices & Chat tabs.";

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
