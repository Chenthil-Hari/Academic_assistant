import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { authenticateRequest } from "@/lib/auth/middleware-utils";
import connectToDatabase from "@/lib/db/connection";
import { JarvisSync } from "@/lib/db/models/JarvisSync";

export const dynamic = "force-dynamic";

const DEFAULT_TASKS = [
  { id: "t1", time: "8:30 PM", title: "GATE revision", iconType: "book", completed: false },
  { id: "t2", time: "9:30 PM", title: "Cloud assignment", iconType: "laptop", completed: false },
];

const DEFAULT_DEVICES = [
  { id: "d_lamp", name: "Desk lamp", type: "lamp", endpoint: "", isOn: false },
  { id: "d_laptop", name: "Laptop", type: "laptop", endpoint: "", isOn: false },
  { id: "d_esp", name: "ESP32 Room Node", type: "esp32", endpoint: "", isOn: false },
];

export async function GET(req: NextRequest) {
  try {
    const { user, errorResponse } = await authenticateRequest(req);
    if (errorResponse || !user) return errorResponse;

    await connectToDatabase();
    const userObjectId = new mongoose.Types.ObjectId(user.userId);

    let doc: any = await JarvisSync.findOne({ userId: userObjectId }).lean();
    if (!doc) {
      doc = await JarvisSync.create({
        userId: userObjectId,
        studyGoal: { completedHours: 2, targetHours: 3 },
        tasks: DEFAULT_TASKS,
        devices: DEFAULT_DEVICES,
      });
    }

    return NextResponse.json(
      {
        success: true,
        studyGoal: doc?.studyGoal || { completedHours: 2, targetHours: 3 },
        tasks: doc?.tasks || [],
        devices: doc?.devices || [],
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error: any) {
    console.error("GET /api/jarvis/sync error:", error);
    return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const { user, errorResponse } = await authenticateRequest(req);
    if (errorResponse || !user) return errorResponse;

    await connectToDatabase();
    const userObjectId = new mongoose.Types.ObjectId(user.userId);
    const body = await req.json();

    const update: Record<string, any> = {};
    if (body.studyGoal && typeof body.studyGoal === "object") {
      update.studyGoal = {
        completedHours: Math.max(0, Number(body.studyGoal.completedHours ?? 0)),
        targetHours: Math.max(0.5, Number(body.studyGoal.targetHours ?? 3)),
      };
    }
    if (Array.isArray(body.tasks)) {
      update.tasks = body.tasks.map((t: any, idx: number) => ({
        id: String(t.id || `t_${Date.now()}_${idx}`),
        time: String(t.time || "9:00 PM"),
        title: String(t.title || "Task"),
        iconType: t.iconType === "laptop" ? "laptop" : "book",
        completed: Boolean(t.completed),
      }));
    }
    if (Array.isArray(body.devices)) {
      update.devices = body.devices.map((d: any, idx: number) => ({
        id: String(d.id || `d_${Date.now()}_${idx}`),
        name: String(d.name || "Device"),
        type: d.type === "lamp" || d.type === "laptop" ? d.type : "esp32",
        endpoint: String(d.endpoint || ""),
        isOn: Boolean(d.isOn),
      }));
    }

    const doc: any = await JarvisSync.findOneAndUpdate(
      { userId: userObjectId },
      { $set: update },
      { new: true, upsert: true, setDefaultsOnInsert: true }
    ).lean();

    return NextResponse.json({
      success: true,
      studyGoal: doc?.studyGoal,
      tasks: doc?.tasks || [],
      devices: doc?.devices || [],
    });
  } catch (error: any) {
    console.error("POST /api/jarvis/sync error:", error);
    return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  }
}
