import mongoose, { Schema, Document } from "mongoose";

export interface IJarvisTask {
  id: string;
  time: string;
  title: string;
  iconType: "book" | "laptop";
  completed: boolean;
}

export interface IJarvisDevice {
  id: string;
  name: string;
  type: "lamp" | "laptop" | "esp32";
  endpoint: string;
  isOn: boolean;
}

export interface IJarvisSync extends Document {
  userId: mongoose.Types.ObjectId;
  studyGoal: {
    date?: string;
    completedHours: number;
    targetHours: number;
  };
  tasks: IJarvisTask[];
  devices: IJarvisDevice[];
  laptopStatus?: {
    agentId?: string;
    hostname: string;
    localIp: string;
    macAddress: string;
    agentPort: number;
    batteryPct: number | null;
    isCharging: boolean;
    ramUsedPct: number;
    lastHeartbeat: Date;
  };
  updatedAt: Date;
}

const JarvisSyncSchema = new Schema<IJarvisSync>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, unique: true },
    studyGoal: {
      date: { type: String, default: "" },
      completedHours: { type: Number, default: 0 },
      targetHours: { type: Number, default: 3 },
    },
    tasks: [
      {
        id: { type: String, required: true },
        time: { type: String, required: true },
        title: { type: String, required: true },
        iconType: { type: String, enum: ["book", "laptop"], default: "book" },
        completed: { type: Boolean, default: false },
      },
    ],
    devices: [
      {
        id: { type: String, required: true },
        name: { type: String, required: true },
        type: { type: String, enum: ["lamp", "laptop", "esp32"], default: "esp32" },
        endpoint: { type: String, default: "" },
        isOn: { type: Boolean, default: false },
      },
    ],
    laptopStatus: {
      agentId: { type: String, default: "" },
      hostname: { type: String, default: "" },
      localIp: { type: String, default: "" },
      macAddress: { type: String, default: "" },
      agentPort: { type: Number, default: 7777 },
      batteryPct: { type: Number, default: null },
      isCharging: { type: Boolean, default: false },
      ramUsedPct: { type: Number, default: 0 },
      lastHeartbeat: { type: Date, default: null },
    },
  },
  { timestamps: true }
);

export const JarvisSync =
  mongoose.models.JarvisSync || mongoose.model<IJarvisSync>("JarvisSync", JarvisSyncSchema);
