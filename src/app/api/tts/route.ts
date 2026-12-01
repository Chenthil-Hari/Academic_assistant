import { NextRequest, NextResponse } from "next/server";
import { authenticateRequest } from "@/lib/auth/middleware-utils";

export const dynamic = "force-dynamic";

function cleanForSpeech(text: string): string {
  return text
    .replace(/[*`#_~>|•]/g, " ")
    .replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 1200);
}

function splitIntoChunks(text: string, maxLen = 175): string[] {
  const words = text.split(" ");
  const chunks: string[] = [];
  let current = "";
  for (const w of words) {
    if ((current + " " + w).trim().length > maxLen) {
      if (current) chunks.push(current.trim());
      current = w;
    } else {
      current = current ? `${current} ${w}` : w;
    }
  }
  if (current) chunks.push(current.trim());
  return chunks;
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

    // Optional Priority 1: ElevenLabs (if ELEVENLABS_API_KEY is set, 10k chars/mo free)
    const elevenKey = process.env.ELEVENLABS_API_KEY;
    if (elevenKey) {
      const voiceId = process.env.ELEVENLABS_VOICE_ID || "onwK4e9ZLuTAKqWW03F9"; // Daniel (British Male)
      const elRes = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voiceId}`, {
        method: "POST",
        headers: {
          "xi-api-key": elevenKey,
          "Content-Type": "application/json",
          Accept: "audio/mpeg",
        },
        body: JSON.stringify({
          text: cleaned,
          model_id: "eleven_turbo_v2_5",
          voice_settings: { stability: 0.5, similarity_boost: 0.75 },
        }),
      });
      if (elRes.ok) {
        const buf = await elRes.arrayBuffer();
        return new NextResponse(buf, {
          status: 200,
          headers: {
            "Content-Type": "audio/mpeg",
            "Cache-Control": "no-store",
            "X-TTS-Provider": "elevenlabs",
          },
        });
      }
    }

    // Optional Priority 2: Deepgram Aura-2 (if DEEPGRAM_API_KEY is set, $200 free credit)
    const deepgramKey = process.env.DEEPGRAM_API_KEY;
    if (deepgramKey) {
      const dgModel = process.env.DEEPGRAM_TTS_MODEL || "aura-2-draco-en"; // British Male Baritone
      const dgRes = await fetch(
        `https://api.deepgram.com/v1/speak?model=${encodeURIComponent(dgModel)}&encoding=mp3`,
        {
          method: "POST",
          headers: {
            Authorization: `Token ${deepgramKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ text: cleaned }),
        }
      );
      if (dgRes.ok) {
        const buf = await dgRes.arrayBuffer();
        return new NextResponse(buf, {
          status: 200,
          headers: {
            "Content-Type": "audio/mpeg",
            "Cache-Control": "no-store",
            "X-TTS-Provider": "deepgram",
          },
        });
      }
    }

    // Fallback (100% Free, Zero API Key): Google en-GB TTS chunked into MP3
    const chunks = splitIntoChunks(cleaned, 175);
    const buffers = await Promise.all(
      chunks.map(async (chunk) => {
        const url = `https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=en-GB&q=${encodeURIComponent(chunk)}`;
        const res = await fetch(url, {
          headers: {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
          },
        });
        if (!res.ok) throw new Error(`Google TTS HTTP ${res.status}`);
        return Buffer.from(await res.arrayBuffer());
      })
    );

    const combined = Buffer.concat(buffers);
    return new NextResponse(combined, {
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
