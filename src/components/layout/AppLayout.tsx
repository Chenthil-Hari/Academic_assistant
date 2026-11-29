"use client";

import React, { useState, useEffect } from "react";
import { Sidebar } from "./Sidebar";
import { Header } from "./Header";
import { MobileNav } from "./MobileNav";
import { useRouter } from "next/navigation";

let cachedUser: any = null;
let cachedAt = 0;
const AUTH_CACHE_TTL_MS = 60 * 1000;

export function clearAuthCache() {
  cachedUser = null;
  cachedAt = 0;
}

export function AppLayout({ children }: { children: React.ReactNode }) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [currentUser, setCurrentUser] = useState<any>(() =>
    cachedUser && Date.now() - cachedAt < AUTH_CACHE_TTL_MS ? cachedUser : null
  );
  const [isCheckingAuth, setIsCheckingAuth] = useState<boolean>(
    !(cachedUser && Date.now() - cachedAt < AUTH_CACHE_TTL_MS)
  );
  const router = useRouter();

  useEffect(() => {
    const controller = new AbortController();
    // Single shared /api/auth/me check (revalidates in background if cached)
    fetch("/api/auth/me", { signal: controller.signal })
      .then((res) => res.json())
      .then((data) => {
        if (!data.success || !data.user) {
          clearAuthCache();
          router.push("/auth/login");
        } else {
          cachedUser = data.user;
          cachedAt = Date.now();
          setCurrentUser(data.user);
          setIsCheckingAuth(false);
        }
      })
      .catch((err) => {
        if (err?.name === "AbortError") return;
        clearAuthCache();
        router.push("/auth/login");
      });

    // Register service worker if available
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker
        .register("/sw.js")
        .catch(() => {});
    }

    return () => controller.abort();
  }, [router]);

  if (isCheckingAuth) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <div className="flex flex-col items-center gap-3">
          <div className="h-10 w-10 animate-spin rounded-full border-4 border-primary border-t-transparent" />
          <p className="text-sm text-muted-foreground animate-pulse font-medium">
            Loading Academic AI...
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen bg-background">
      <Sidebar isOpen={sidebarOpen} onClose={() => setSidebarOpen(false)} user={currentUser} />
      <div className="flex flex-1 flex-col overflow-hidden min-w-0">
        <Header onToggleSidebar={() => setSidebarOpen(!sidebarOpen)} user={currentUser} />
        <main className="flex-1 overflow-y-auto p-3 sm:p-5 md:p-8 pb-24 md:pb-8 min-w-0">
          <div className="mx-auto max-w-7xl min-w-0 w-full">{children}</div>
        </main>
        <MobileNav onOpenMenu={() => setSidebarOpen(true)} />
      </div>
    </div>
  );
}
