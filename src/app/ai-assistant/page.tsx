"use client";

import React, { useEffect, useState, useRef, Suspense } from "react";
import { AppLayout } from "@/components/layout/AppLayout";
import { useSearchParams } from "next/navigation";
import { useTheme } from "@/components/layout/ThemeProvider";
import { ElectricBorder } from "@/components/ui/ElectricBorder";
import {
  Sparkles,
  Send,
  Plus,
  Trash2,
  Bot,
  User,
  ShieldCheck,
  History,
  X,
  Smartphone,
  Download,
  CheckCircle2,
  Target,
} from "lucide-react";

interface Message {
  role: "user" | "assistant" | "system";
  content: string;
  timestamp?: string;
  metadata?: {
    toolCallsMade?: string[];
  };
}

const QUICK_PROMPTS = [
  "How many days left for GATE exam & give me motivation",
  "What should I study today for GATE 2027?",
  "Am I on track for the GATE December 31 deadline?",
  "Which GATE subject is falling behind?",
  "Show my GATE PYQ practice stats and mistake notebook",
  "Show all my details and academic profile from the website",
  "What is my roll number and department?",
  "What classes do I have today?",
  "What is my schedule tomorrow?",
  "List all my enrolled subjects and credits",
  "What is my max achievable attendance this semester?",
  "What is my attendance summary?",
  "How many classes can I miss in Compiler Design?",
  "Which subject has the lowest attendance?",
  "What exams and holidays are coming up?",
  "Summarize my academic week.",
];

function renderFormattedMessage(text: string): React.ReactNode {
  const lines = text.split("\n");
  return lines.map((line, lineIdx) => {
    const parts = line.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
    return (
      <React.Fragment key={lineIdx}>
        {parts.map((part, pIdx) => {
          if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
            return <strong key={pIdx} className="font-bold">{part.slice(2, -2)}</strong>;
          }
          if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
            return (
              <code key={pIdx} className="rounded bg-background/80 px-1.5 py-0.5 font-mono text-[11px] border">
                {part.slice(1, -1)}
              </code>
            );
          }
          return <React.Fragment key={pIdx}>{part}</React.Fragment>;
        })}
        {lineIdx < lines.length - 1 && <br />}
      </React.Fragment>
    );
  });
}

function AssistantChat() {
  const { actualTheme } = useTheme();
  const searchParams = useSearchParams();
  const initialQuery = searchParams.get("q") || "";

  const [conversations, setConversations] = useState<any[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([
    {
      role: "assistant",
      content:
        "🤖 **J.A.R.V.I.S. Online — Academic Operating System**\n\nAt your service. I have full live access to your profile, timetable, attendance, CGPA/SGPAs, credits, calendar, and exam planner. You can ask me anything or issue direct commands:\n\n• 📊 **Simulate & Analyze**: *\"If I take leave on 31st Dec, what will my attendance become?\"*\n• 🧮 **Grades & Credits**: *\"Update my Sem 5 SGPA to 8.9 and CGPA to 8.75\"* or *\"Set Distributed Systems credits to 4\"*\n• 📅 **Executive Briefing**: *\"Jarvis, brief me on today\"*\n• 🎯 **Study & Attendance Logs**: *\"Mark today attended\"* or *\"Log 3 hours of DBMS\"*\n\nHow may I assist you?",
    },
  ]);
  const [inputMessage, setInputMessage] = useState("");
  const [loading, setLoading] = useState(false);
  const [showHistoryMobile, setShowHistoryMobile] = useState(false);
  const [showSyncModal, setShowSyncModal] = useState(false);
  const [studyGoal, setStudyGoal] = useState({ completedHours: 2, targetHours: 3 });
  const [syncTasks, setSyncTasks] = useState<any[]>([]);
  const [syncDevices, setSyncDevices] = useState<any[]>([]);
  const [newTaskTime, setNewTaskTime] = useState("8:30 PM");
  const [newTaskTitle, setNewTaskTitle] = useState("");
  const [savingSync, setSavingSync] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const loadJarvisSync = async () => {
    try {
      const res = await fetch("/api/jarvis/sync");
      const data = await res.json();
      if (data.success) {
        if (data.studyGoal) setStudyGoal(data.studyGoal);
        if (Array.isArray(data.tasks)) setSyncTasks(data.tasks);
        if (Array.isArray(data.devices)) setSyncDevices(data.devices);
      }
    } catch {}
  };

  const saveJarvisSync = async (patch: { studyGoal?: any; tasks?: any[]; devices?: any[] }) => {
    setSavingSync(true);
    try {
      const res = await fetch("/api/jarvis/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      const data = await res.json();
      if (data.success) {
        if (data.studyGoal) setStudyGoal(data.studyGoal);
        if (Array.isArray(data.tasks)) setSyncTasks(data.tasks);
        if (Array.isArray(data.devices)) setSyncDevices(data.devices);
      }
    } catch {}
    setSavingSync(false);
  };
  const initialQueryFired = useRef(false); // BUG FIX: prevent double-fire of initial query

  useEffect(() => {
    loadConversations();
  }, []);

  useEffect(() => {
    // BUG FIX: use ref so initialQuery only fires once and doesn't depend on stale `loading`
    if (initialQuery && !initialQueryFired.current) {
      initialQueryFired.current = true;
      sendMessage(initialQuery);
    }
  }, [initialQuery]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const loadConversations = async () => {
    try {
      const res = await fetch("/api/conversations");
      const data = await res.json();
      if (data.success) {
        setConversations(data.conversations || []);
      }
    } catch (err) {}
  };

  const handleSelectConversation = async (convId: string) => {
    setActiveConversationId(convId);
    setShowHistoryMobile(false);
    try {
      const res = await fetch(`/api/conversations/${convId}`);
      const data = await res.json();
      if (data.success && data.conversation?.messages) {
        setMessages(data.conversation.messages);
      }
    } catch (err) {}
  };

  const handleNewChat = () => {
    setActiveConversationId(null);
    setShowHistoryMobile(false);
    setMessages([
      {
        role: "assistant",
        content:
          "👋 Started a fresh academic chat. What would you like to know about your timetable or attendance?",
      },
    ]);
  };

  const handleDeleteConversation = async (e: React.MouseEvent, convId: string) => {
    e.stopPropagation();
    try {
      await fetch(`/api/conversations/${convId}`, { method: "DELETE" });
      if (activeConversationId === convId) {
        handleNewChat();
      }
      loadConversations();
    } catch (err) {}
  };

  const sendMessage = async (text: string) => {
    if (!text.trim() || loading) return;

    const userText = text.trim();
    setInputMessage("");

    // Add user message to UI immediately
    const updatedMessages: Message[] = [
      ...messages,
      { role: "user", content: userText, timestamp: new Date().toISOString() },
    ];
    setMessages(updatedMessages);
    setLoading(true);

    try {
      const res = await fetch("/api/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: userText,
          conversationId: activeConversationId || undefined,
        }),
      });

      const data = await res.json();

      if (data.success) {
        if (!activeConversationId && data.conversationId) {
          setActiveConversationId(data.conversationId);
          loadConversations();
        }

        setMessages([
          ...updatedMessages,
          {
            role: "assistant",
            content: data.response,
            timestamp: new Date().toISOString(),
            metadata: { toolCallsMade: data.toolCallsMade },
          },
        ]);
      } else {
        setMessages([
          ...updatedMessages,
          {
            role: "assistant",
            content: `❌ Error: ${data.message || "Failed to process question."}`,
          },
        ]);
      }
    } catch (err: any) {
      setMessages([
        ...updatedMessages,
        {
          role: "assistant",
          content: "❌ Network error. Please try again.",
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    sendMessage(inputMessage);
  };

  return (
    <div className="relative flex h-[calc(100dvh-175px)] md:h-[calc(100vh-140px)] gap-6 overflow-hidden min-w-0">
      {/* Mobile Drawer Backdrop */}
      {showHistoryMobile && (
        <div
          className="fixed inset-0 z-40 bg-black/60 backdrop-blur-sm md:hidden"
          onClick={() => setShowHistoryMobile(false)}
        />
      )}

      {/* Sidebar: Conversation history (Desktop static, Mobile slide-in drawer) */}
      <div
        className={`fixed inset-y-0 left-0 z-50 w-72 flex-col rounded-r-3xl border-r bg-card p-4 shadow-2xl transition-transform duration-300 ease-in-out md:static md:z-0 md:flex md:rounded-3xl md:border md:bg-card/60 md:shadow-sm md:backdrop-blur-sm ${
          showHistoryMobile ? "flex translate-x-0" : "-translate-x-full md:translate-x-0"
        }`}
      >
        <div className="flex items-center justify-between pb-2 md:hidden">
          <span className="font-bold text-sm text-foreground">Chat History</span>
          <button
            onClick={() => setShowHistoryMobile(false)}
            className="p-1 rounded-lg text-muted-foreground hover:bg-muted"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <button
          onClick={handleNewChat}
          className="flex items-center justify-center gap-2 rounded-2xl bg-primary py-3 text-xs font-bold text-primary-foreground shadow-md shadow-primary/20 hover:bg-primary/90 transition-all"
        >
          <Plus className="h-4 w-4" />
          <span>New Academic Chat</span>
        </button>

        <div className="mt-4 flex-1 overflow-y-auto space-y-1.5 pr-1 text-xs">
          <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
            Previous Conversations
          </div>

          {conversations.length === 0 ? (
            <p className="px-2 py-4 text-center text-muted-foreground text-xs">
              No past conversations.
            </p>
          ) : (
            conversations.map((c) => (
              <div
                key={c.id}
                onClick={() => handleSelectConversation(c.id)}
                className={`group flex items-center justify-between rounded-xl px-3 py-2.5 cursor-pointer transition-colors ${
                  activeConversationId === c.id
                    ? "bg-primary/15 text-primary font-semibold border border-primary/20"
                    : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                }`}
              >
                <div className="truncate pr-2">
                  <div className="truncate">{c.title || "Academic Chat"}</div>
                  <div className="text-[10px] text-muted-foreground/80 mt-0.5">
                    {new Date(c.updatedAt).toLocaleDateString([], { month: "short", day: "numeric" })}
                  </div>
                </div>

                <button
                  onClick={(e) => handleDeleteConversation(e, c.id)}
                  className="opacity-0 group-hover:opacity-100 p-1 text-muted-foreground hover:text-destructive transition-opacity"
                  title="Delete chat"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Main Chat Pane */}
      <div className="flex flex-1 min-w-0 min-h-0 flex-col rounded-3xl border bg-card/80 shadow-sm backdrop-blur-md overflow-hidden">
        {/* Chat Header */}
        <div className="flex items-center justify-between border-b px-4 sm:px-6 py-3.5 sm:py-4">
          <div className="flex items-center gap-2.5 sm:gap-3">
            <div className="flex h-8 w-8 sm:h-9 sm:w-9 items-center justify-center rounded-xl bg-gradient-to-tr from-blue-600 to-indigo-600 text-white shadow-sm">
              <Bot className="h-4 w-4 sm:h-5 sm:w-5" />
            </div>
            <div>
              <div className="flex items-center gap-1.5 sm:gap-2">
                <h2 className="font-extrabold text-xs sm:text-sm text-foreground">
                  J.A.R.V.I.S. Assistant
                </h2>
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[9px] sm:text-[10px] font-bold text-emerald-500">
                  <ShieldCheck className="h-3 w-3" />
                  <span>Grounded in DB</span>
                </span>
              </div>
              <p className="text-[10px] sm:text-[11px] text-muted-foreground line-clamp-1">
                Verified live academic records
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              onClick={() => {
                loadJarvisSync();
                setShowSyncModal(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-1.5 text-[11px] font-bold text-cyan-400 hover:bg-cyan-500/20 transition-colors"
              title="Sync My Day & J.A.R.V.I.S. APK"
            >
              <Smartphone className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">My Day &amp; APK</span>
            </button>

            <div className="flex items-center gap-1.5 md:hidden">
              <button
                onClick={() => setShowHistoryMobile(true)}
                className="rounded-xl border p-2 text-muted-foreground hover:bg-muted"
                title="Chat History"
              >
                <History className="h-4 w-4" />
              </button>
              <button
                onClick={handleNewChat}
                className="rounded-xl bg-primary/10 text-primary border border-primary/20 p-2 hover:bg-primary/20"
                title="New Chat"
              >
                <Plus className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>

        {/* Messages list */}
        <div className="flex-1 overflow-y-auto p-4 md:p-6 space-y-4">
          {messages.map((m, idx) => (
            <div
              key={idx}
              className={`flex gap-3 ${
                m.role === "user" ? "justify-end" : "justify-start"
              }`}
            >
              {m.role === "assistant" && (
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-tr from-blue-600 to-indigo-600 text-white shadow-sm">
                  <Bot className="h-4 w-4" />
                </div>
              )}

              <div
                className={`max-w-[85%] rounded-3xl px-4 py-3 text-xs sm:text-sm leading-relaxed shadow-sm ${
                  m.role === "user"
                    ? "bg-primary text-primary-foreground font-medium rounded-tr-sm"
                    : "border bg-muted/30 text-foreground rounded-tl-sm space-y-2"
                }`}
              >
                {/* Tool call badge */}
                {m.metadata?.toolCallsMade && m.metadata.toolCallsMade.length > 0 && (
                  <div className="flex flex-wrap gap-1 pb-1">
                    {m.metadata.toolCallsMade.map((tool) => (
                      <span
                        key={tool}
                        className="rounded-md bg-primary/10 px-2 py-0.5 text-[10px] font-mono font-semibold text-primary"
                      >
                        Queried: {tool}
                      </span>
                    ))}
                  </div>
                )}

                <div className="break-words">{renderFormattedMessage(m.content)}</div>

                {m.timestamp && (
                  <div
                    className={`text-[9px] pt-1 ${
                      m.role === "user" ? "text-primary-foreground/75" : "text-muted-foreground"
                    }`}
                  >
                    {new Date(m.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                  </div>
                )}
              </div>

              {m.role === "user" && (
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-primary/20 text-primary font-bold text-xs">
                  <User className="h-4 w-4" />
                </div>
              )}
            </div>
          ))}

          {loading && (
            <div className="flex gap-3 items-center">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-tr from-blue-600 to-indigo-600 text-white">
                <Bot className="h-4 w-4" />
              </div>
              <div className="rounded-2xl border bg-muted/40 px-4 py-2.5 text-xs text-muted-foreground flex items-center gap-2">
                <div className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-primary border-t-transparent" />
                <span>Checking MongoDB & calculating deterministically...</span>
              </div>
            </div>
          )}
          <div ref={messagesEndRef} />
        </div>

        {/* Quick Prompts Carousel */}
        <div className="border-t bg-muted/20 px-3 sm:px-4 py-2 flex items-center gap-2 overflow-x-auto min-w-0">
          <span className="text-[10px] font-bold text-muted-foreground uppercase shrink-0">
            Suggestions:
          </span>
          {QUICK_PROMPTS.map((prompt) => (
            <button
              key={prompt}
              onClick={() => sendMessage(prompt)}
              className="shrink-0 rounded-xl border bg-card px-2.5 sm:px-3 py-1 text-[11px] font-medium text-foreground hover:bg-primary hover:text-primary-foreground hover:border-primary transition-all shadow-sm"
            >
              {prompt}
            </button>
          ))}
        </div>

        {/* Chat Input */}
        <form onSubmit={handleSubmit} className="p-3 sm:p-4 border-t bg-card/90">
          <ElectricBorder
            color="#7df9ff"
            glowColor="#3b82f6"
            speed={loading ? 1.6 : 1}
            chaos={0.4}
            spread={0.5}
            strands={3}
            thickness={1.4}
            borderRadius={16}
            theme={actualTheme === "light" ? "light" : "dark"}
            className="w-full"
          >
            <div className="relative flex items-center w-full">
              <input
                type="text"
                value={inputMessage}
                onChange={(e) => setInputMessage(e.target.value)}
                placeholder="Ask Academic AI about your schedule, attendance, or bunk buffer..."
                className="w-full rounded-2xl border border-border/80 bg-background/90 py-2.5 sm:py-3 pl-3 sm:pl-4 pr-11 text-xs sm:text-sm text-foreground placeholder:text-muted-foreground/70 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20 transition-all"
              />
              <button
                type="submit"
                aria-label="Send message"
                disabled={loading || !inputMessage.trim()}
                className="absolute right-1.5 sm:right-2 rounded-xl bg-primary p-2 text-primary-foreground shadow-sm hover:bg-primary/90 transition-all disabled:opacity-40 z-10"
              >
                <Send className="h-4 w-4" />
              </button>
            </div>
          </ElectricBorder>
        </form>
      </div>

      {/* J.A.R.V.I.S. Mobile & My Day Sync Modal */}
      {showSyncModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="w-full max-w-lg rounded-3xl border border-cyan-500/30 bg-[#0B1625] p-5 text-white shadow-2xl max-h-[85vh] overflow-y-auto space-y-4">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div className="flex items-center gap-2">
                <Smartphone className="h-5 w-5 text-cyan-400" />
                <div>
                  <h3 className="text-sm font-bold tracking-wide">J.A.R.V.I.S. Sync Hub</h3>
                  <p className="text-[11px] text-slate-400">2-way synced with your Android APK</p>
                </div>
              </div>
              <button
                onClick={() => setShowSyncModal(false)}
                className="rounded-xl p-1.5 text-slate-400 hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Study Goal */}
            <div className="rounded-2xl border border-[#355675] bg-[#060E1A] p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-2 text-xs font-bold text-cyan-300">
                  <Target className="h-4 w-4" /> Daily Study Goal
                </span>
                <span className="text-xs font-bold">
                  {studyGoal.completedHours} / {studyGoal.targetHours} hrs
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[10px] text-slate-400">Completed Hours</label>
                  <input
                    type="number"
                    step="0.5"
                    min="0"
                    value={studyGoal.completedHours}
                    onChange={(e) =>
                      setStudyGoal({ ...studyGoal, completedHours: Number(e.target.value) })
                    }
                    className="mt-1 w-full rounded-xl border border-[#355675] bg-[#0B1625] px-3 py-1.5 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-slate-400">Target Hours</label>
                  <input
                    type="number"
                    step="0.5"
                    min="0.5"
                    value={studyGoal.targetHours}
                    onChange={(e) =>
                      setStudyGoal({ ...studyGoal, targetHours: Number(e.target.value) })
                    }
                    className="mt-1 w-full rounded-xl border border-[#355675] bg-[#0B1625] px-3 py-1.5 text-xs text-white"
                  />
                </div>
              </div>
              <button
                disabled={savingSync}
                onClick={() => saveJarvisSync({ studyGoal })}
                className="w-full rounded-xl bg-cyan-500/20 border border-cyan-400/40 py-1.5 text-xs font-bold text-cyan-300 hover:bg-cyan-500/30"
              >
                {savingSync ? "Syncing..." : "Save Study Goal to Phone"}
              </button>
            </div>

            {/* Up Next Tasks */}
            <div className="rounded-2xl border border-[#355675] bg-[#060E1A] p-4 space-y-2.5">
              <div className="text-xs font-bold text-cyan-300">Up Next Tasks (My Day)</div>
              <div className="space-y-1.5">
                {syncTasks.map((t) => (
                  <div
                    key={t.id}
                    className="flex items-center justify-between rounded-xl border border-white/10 bg-[#0B1625] px-3 py-2 text-xs"
                  >
                    <button
                      onClick={() => {
                        const updated = syncTasks.map((x) =>
                          x.id === t.id ? { ...x, completed: !x.completed } : x
                        );
                        setSyncTasks(updated);
                        saveJarvisSync({ tasks: updated });
                      }}
                      className="flex items-center gap-2 text-left flex-1"
                    >
                      <CheckCircle2
                        className={`h-4 w-4 ${t.completed ? "text-emerald-400" : "text-slate-500"}`}
                      />
                      <span className="text-cyan-300 font-semibold w-16 shrink-0">{t.time}</span>
                      <span className={t.completed ? "line-through text-slate-500" : "text-white"}>
                        {t.title}
                      </span>
                    </button>
                    <button
                      onClick={() => {
                        const updated = syncTasks.filter((x) => x.id !== t.id);
                        setSyncTasks(updated);
                        saveJarvisSync({ tasks: updated });
                      }}
                      className="text-slate-500 hover:text-red-400 p-1"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
              <div className="flex gap-2 pt-1">
                <input
                  type="text"
                  value={newTaskTime}
                  onChange={(e) => setNewTaskTime(e.target.value)}
                  placeholder="8:30 PM"
                  className="w-24 rounded-xl border border-[#355675] bg-[#0B1625] px-2.5 py-1.5 text-xs text-white"
                />
                <input
                  type="text"
                  value={newTaskTitle}
                  onChange={(e) => setNewTaskTitle(e.target.value)}
                  placeholder="New task..."
                  className="flex-1 rounded-xl border border-[#355675] bg-[#0B1625] px-2.5 py-1.5 text-xs text-white"
                />
                <button
                  onClick={() => {
                    if (!newTaskTitle.trim()) return;
                    const updated = [
                      ...syncTasks,
                      {
                        id: `t_${Date.now()}`,
                        time: newTaskTime.trim() || "9:00 PM",
                        title: newTaskTitle.trim(),
                        iconType: "book",
                        completed: false,
                      },
                    ];
                    setNewTaskTitle("");
                    setSyncTasks(updated);
                    saveJarvisSync({ tasks: updated });
                  }}
                  className="rounded-xl bg-cyan-500 px-3 py-1.5 text-xs font-bold text-slate-950"
                >
                  Add
                </button>
              </div>
            </div>

            {/* Devices & APK Download */}
            <div className="flex items-center justify-between rounded-2xl border border-[#355675] bg-[#060E1A] p-4">
              <div>
                <div className="text-xs font-bold text-white">J.A.R.V.I.S. Android App</div>
                <div className="text-[11px] text-slate-400">
                  {syncDevices.length} configured device(s) synced
                </div>
              </div>
              <a
                href="/downloads/jarvis.apk"
                download
                className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-cyan-400 to-blue-600 px-3.5 py-2 text-xs font-bold text-slate-950 shadow-md"
              >
                <Download className="h-3.5 w-3.5" />
                Download APK
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function AiAssistantPage() {
  return (
    <AppLayout>
      <Suspense fallback={<div className="p-8 text-center text-sm text-muted-foreground">Loading AI Assistant...</div>}>
        <AssistantChat />
      </Suspense>
    </AppLayout>
  );
}
