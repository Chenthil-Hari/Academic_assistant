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

function pcmToWav(pcm: Buffer, sampleRate = 24000, channels = 1, bitDepth = 16): Buffer {
  const header = Buffer.alloc(44);
  const byteRate = (sampleRate * channels * bitDepth) / 8;
  const blockAlign = (channels * bitDepth) / 8;

  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16); // PCM chunk size
  header.writeUInt16LE(1, 20); // PCM format
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitDepth, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcm.length, 40);

  return Buffer.concat([header, pcm]);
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
      const dgModel = process.env.DEEPGRAM_TTS_MODEL || "aura-2-helios-en"; // British Male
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

    // Priority 3 (Active by default): Gemini 2.5 Flash Neural TTS using existing GEMINI_API_KEY
    const geminiKey = process.env.GEMINI_API_KEY;
    if (geminiKey && geminiKey !== "your_gemini_api_key_here") {
      try {
        const geminiTtsModel = process.env.GEMINI_TTS_MODEL || "gemini-2.5-flash-preview-tts";
        const geminiVoice = process.env.GEMINI_TTS_VOICE || "Charon";
        const gemRes = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${geminiTtsModel}:generateContent?key=${geminiKey}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              contents: [{ parts: [{ text: cleaned }] }],
              generationConfig: {
                responseModalities: ["AUDIO"],
                speechConfig: {
                  voiceConfig: {
                    prebuiltVoiceConfig: { voiceName: geminiVoice },
                  },
                },
              },
            }),
          }
        );

        if (gemRes.ok) {
          const gemJson = await gemRes.json();
          const inlineData = gemJson?.candidates?.[0]?.content?.parts?.[0]?.inlineData;
          if (inlineData?.data) {
            const pcmBuffer = Buffer.from(inlineData.data, "base64");
            const rateMatch = String(inlineData.mimeType || "").match(/rate=(\d+)/);
            const sampleRate = rateMatch ? Number(rateMatch[1]) : 24000;
            const wavBuffer = pcmToWav(pcmBuffer, sampleRate, 1, 16);
            return new NextResponse(new Uint8Array(wavBuffer), {
              status: 200,
              headers: {
                "Content-Type": "audio/wav",
                "Cache-Control": "no-store",
                "X-TTS-Provider": "gemini",
              },
            });
          }
        }
      } catch (gemErr) {
        console.warn("Gemini TTS fallback triggered:", gemErr);
      }
    }

    // Fallback (Safety Net): Google en-GB TTS chunked into MP3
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
