'use client';
/* eslint-disable @next/next/no-img-element */

import React, { useSyncExternalStore } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  Download,
  FolderOpen,
  HardDrive,
  Monitor,
  ShieldCheck,
  Terminal,
} from 'lucide-react';
import { isTauriRuntime } from '../../lib/workspace/storage';
import { StudioApp } from './StudioApp';

const emptySubscribe = () => () => {};

/**
 * Gates the interactive editor runtime strictly to the Tauri desktop app.
 * Web browsers see download and installation instructions instead of a web editor.
 */
export function DesktopOnlyGate() {
  const inDesktopApp = useSyncExternalStore(
    emptySubscribe,
    () => isTauriRuntime(),
    () => false
  );

  if (inDesktopApp) {
    return <StudioApp />;
  }

  return (
    <div className="min-h-screen bg-[#0b0c10] text-zinc-100 flex flex-col">
      <header className="border-b border-zinc-800/70 bg-[#0d0f15]">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-4 py-4 sm:px-6">
          <Link href="/" className="flex items-center gap-2.5">
            <img
              src="/app-icon.svg"
              alt="Winecut"
              className="h-7 w-7 rounded-lg ring-1 ring-white/15"
            />
            <span className="text-sm font-semibold tracking-tight text-zinc-100">
              Winecut
            </span>
          </Link>

          <Link
            href="/"
            className="inline-flex items-center gap-1.5 rounded-md bg-[#151821] px-3 py-1.5 text-xs text-zinc-300 transition-colors hover:bg-[#1e2330] hover:text-white"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back to Home</span>
          </Link>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center px-4 py-16 sm:px-6">
        <div className="rounded-2xl bg-[#12151c] p-8 shadow-2xl shadow-black/50 ring-1 ring-white/5 space-y-6">
          <div className="inline-flex items-center gap-2 rounded-full bg-[#151821] px-3 py-1 text-[11px] font-medium text-teal-300">
            <Monitor className="h-3.5 w-3.5" />
            <span>Native Desktop Application Only</span>
          </div>

          <div className="space-y-2.5">
            <h1 className="text-2xl font-semibold tracking-tight text-zinc-50 sm:text-3xl">
              Download the Winecut Desktop App to Edit
            </h1>
            <p className="text-sm leading-relaxed text-zinc-400">
              The Winecut editor runs exclusively as a native desktop application so large 4K source videos stream directly from your hard drive without browser memory limits or IndexedDB duplication.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-xl bg-[#0e1016] p-4 space-y-1.5">
              <HardDrive className="h-4 w-4 text-teal-400" />
              <div className="text-xs font-semibold text-zinc-100">Direct OS Media</div>
              <p className="text-[11px] leading-relaxed text-zinc-400">
                Keep original videos in place on your drive and stream chunks on demand.
              </p>
            </div>
            <div className="rounded-xl bg-[#0e1016] p-4 space-y-1.5">
              <FolderOpen className="h-4 w-4 text-teal-400" />
              <div className="text-xs font-semibold text-zinc-100">Managed Workspace</div>
              <p className="text-[11px] leading-relaxed text-zinc-400">
                Store projects, proxies, waveforms, and backups in your chosen folder.
              </p>
            </div>
            <div className="rounded-xl bg-[#0e1016] p-4 space-y-1.5">
              <Terminal className="h-4 w-4 text-teal-400" />
              <div className="text-xs font-semibold text-zinc-100">Native FFmpeg</div>
              <p className="text-[11px] leading-relaxed text-zinc-400">
                Full-precision H.264 / H.265 / ProRes desktop exports without tab throttling.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <Link
              href="/download"
              className="inline-flex h-10 items-center gap-2 rounded-lg bg-zinc-100 px-5 text-xs font-semibold text-zinc-950 transition-colors hover:bg-white"
            >
              <Download className="h-4 w-4" />
              <span>Download Installer</span>
            </Link>
            <Link
              href="/#specs"
              className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#191d27] px-5 text-xs font-medium text-zinc-200 transition-colors hover:bg-[#232836]"
            >
              <ShieldCheck className="h-4 w-4 text-teal-400" />
              <span>View Setup Instructions</span>
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
