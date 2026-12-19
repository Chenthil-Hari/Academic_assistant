import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET() {
  const versionCode = Number(process.env.JARVIS_APP_VERSION_CODE || "18");
  const versionName = process.env.JARVIS_APP_VERSION_NAME || "3.2";
  const apkUrl =
    process.env.JARVIS_APP_APK_URL || "https://hari07.tech/downloads/jarvis.apk";
  const notes =
    process.env.JARVIS_APP_RELEASE_NOTES ||
    "New cinematic Voice artwork and a Chat welcome illustration. Chat artwork hides when conversations begin.";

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
