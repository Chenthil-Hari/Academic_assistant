import { NextRequest, NextResponse } from "next/server";
import { authenticateRequest } from "@/lib/auth/middleware-utils";
import { EdgeTTS } from "edge-tts-universal";

export const dynamic = "force-dynamic";

function cleanForSpeech(text: string): string {
  return text
    .replace(/[*`#_~>|•]/g, " ")
    .replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 1500);
}

export async function POST(req: NextRequest) {
  try {
    const { user, errorResponse } = await authenticateRequest(req);
    if (errorResponse || !user) return errorResponse;

    const body = await req.json();
    const rawText = String(body?.text || "").trim();
    const cleaned = cleanForSpeech(rawText);

    if (!cleaned) {
      return NextResponse.json({ success: false, message: "Text is required." }, { status: 400 });
    }

    const tts = new EdgeTTS(cleaned, "en-GB-RyanNeural", {
      rate: "+4%",
      pitch: "-2Hz",
    });

    const result = await tts.synthesize();
    const audioBuffer = await result.audio.arrayBuffer();

    return new NextResponse(audioBuffer, {
      status: 200,
      headers: {
        "Content-Type": "audio/mpeg",
        "Cache-Control": "no-store",
      },
    });
  } catch (error: any) {
    console.error("TTS error:", error);
    return NextResponse.json(
      { success: false, message: error?.message || "TTS synthesis failed." },
      { status: 500 }
    );
  }
}
