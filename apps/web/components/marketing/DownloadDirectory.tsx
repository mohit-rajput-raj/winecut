'use client';
/* eslint-disable @next/next/no-img-element */

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Download, ExternalLink, RefreshCw } from 'lucide-react';
import { Button } from '../ui/button';
import {
  fetchLatestRelease,
  filterInstallerAssets,
  formatBytes,
  getPlatformLabel,
  RELEASES_URL,
  type GitHubRelease,
} from '../../lib/releases';

export function DownloadDirectory() {
  const [release, setRelease] = useState<GitHubRelease | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'unavailable'>('loading');

  useEffect(() => {
    const controller = new AbortController();
    void fetchLatestRelease(controller.signal).then((data) => {
      if (controller.signal.aborted) return;
      if (data) {
        setRelease(data);
        setStatus('ready');
      } else {
        setStatus('unavailable');
      }
    });
    return () => controller.abort();
  }, []);

  const installerAssets = release ? filterInstallerAssets(release.assets) : [];

  return (
    <div className="relative h-screen w-screen overflow-y-auto overflow-x-hidden select-text bg-[#0b0c10] text-zinc-100 custom-scrollbar">
      {/* Full-viewport background image with atmospheric contrast scrim */}
      <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden">
        <img
          src="/studio/michi-von-ah-PhcwmKd4PUo-unsplash.jpg"
          alt="Winecut desktop downloads atmospheric backdrop"
          className="h-full w-full object-cover object-center scale-[1.02]"
        />
        <div className="absolute inset-0 bg-gradient-to-b from-[#07090e]/70 via-[#080a10]/55 to-[#07090e]/85" />
      </div>

      <div className="relative z-10 flex min-h-full flex-col">
        <header className="sticky top-0 z-30 border-b border-white/10 bg-[#080a10]/60 backdrop-blur-2xl">
          <div className="mx-auto flex h-16 max-w-5xl items-center justify-between gap-4 px-4 sm:px-6">
            <Link href="/" className="flex items-center gap-2.5 shrink-0 group">
              <img
                src="/app-icon.svg"
                alt="Winecut"
                className="h-7 w-7 rounded-lg ring-1 ring-white/15 shadow-sm transition-transform group-hover:scale-105"
              />
              <span className="text-sm font-semibold tracking-tight text-zinc-50">
                Winecut
              </span>
              <span className="rounded-md border border-white/10 bg-white/[0.08] px-1.5 py-0.5 font-mono text-[10px] text-zinc-300">
                {release?.tag_name || 'v0.2.0'}
              </span>
            </Link>

            <nav
              aria-label="Download navigation"
              className="hidden items-center gap-6 text-[11px] font-medium tracking-wider text-zinc-300 uppercase md:flex"
            >
              <Link href="/" className="transition-colors hover:text-white">
                Home
              </Link>
              <Link href="/#features" className="transition-colors hover:text-white">
                Features
              </Link>
              <Link href="/#specs" className="transition-colors hover:text-white">
                Setup &amp; Docs
              </Link>
              <span className="rounded-full border border-white/15 bg-white/[0.1] px-3 py-1 text-white">
                Installers
              </span>
            </nav>

            <div className="flex items-center gap-2 shrink-0">
              <Link
                href="/"
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/12 bg-white/[0.08] px-2.5 text-xs text-zinc-200 backdrop-blur-md transition-colors hover:bg-white/[0.15] hover:text-white md:hidden"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Home</span>
              </Link>
              <a
                href={RELEASES_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/15 bg-white/[0.08] px-3 text-xs font-medium text-zinc-100 backdrop-blur-md transition-colors hover:bg-white/[0.16] hover:text-white"
              >
                <span>Release Notes</span>
                <ExternalLink className="h-3.5 w-3.5 text-zinc-300" />
              </a>
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-12 sm:px-6 space-y-8">
          <div className="space-y-2">
            <h1 className="text-3xl font-semibold tracking-tight text-white drop-shadow-sm">
              {release ? `Download ${release.name || release.tag_name}` : 'Download Winecut'}
            </h1>
            <p className="text-sm text-zinc-300/90 drop-shadow-xs">
              {release
                ? `Published ${new Date(release.published_at).toLocaleDateString()} · Direct installers for Windows, macOS, and Linux.`
                : 'Direct desktop installer packages for Windows, macOS, and Linux.'}
            </p>
          </div>

          {status === 'loading' && (
            <div className="flex items-center gap-2.5 rounded-2xl border border-white/15 bg-white/[0.07] p-6 text-xs text-zinc-200 shadow-[0_8px_32px_rgba(0,0,0,0.4),inset_0_1px_0_rgba(255,255,255,0.12)] backdrop-blur-xl">
              <RefreshCw className="h-4 w-4 animate-spin text-teal-300" />
              <span>Loading latest installer packages...</span>
            </div>
          )}

          {status === 'ready' && installerAssets.length > 0 && (
            <div className="space-y-2.5">
              {installerAssets.map((asset) => (
                <div
                  key={asset.id}
                  className="flex flex-col gap-3 rounded-2xl border border-white/15 bg-white/[0.07] p-4 shadow-[0_8px_32px_rgba(0,0,0,0.38),inset_0_1px_0_rgba(255,255,255,0.14)] backdrop-blur-xl transition-all duration-200 hover:border-white/25 hover:bg-white/[0.12] sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-sm font-medium text-white">
                      {getPlatformLabel(asset.name)}
                    </p>
                    <p className="truncate font-mono text-xs text-zinc-300/80">{asset.name}</p>
                  </div>

                  <div className="flex shrink-0 items-center gap-4">
                    <span className="font-mono text-xs text-zinc-200/90">
                      {formatBytes(asset.size)}
                    </span>
                    <Button
                      asChild
                      size="sm"
                      className="h-8 gap-1.5 rounded-lg bg-white/95 px-3.5 text-xs font-semibold text-zinc-950 shadow-sm hover:bg-white"
                    >
                      <a href={asset.browser_download_url}>
                        <Download className="h-3.5 w-3.5" />
                        <span>Download</span>
                      </a>
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {(status === 'unavailable' || (status === 'ready' && installerAssets.length === 0)) && (
            <div className="flex flex-col items-start justify-between gap-4 rounded-2xl border border-white/15 bg-white/[0.07] p-6 shadow-[0_8px_32px_rgba(0,0,0,0.38),inset_0_1px_0_rgba(255,255,255,0.12)] backdrop-blur-xl sm:flex-row sm:items-center">
              <div className="space-y-1">
                <p className="text-sm font-medium text-white">
                  Release packages are not published yet or the GitHub API is temporarily unavailable.
                </p>
                <p className="text-xs text-zinc-300/85">
                  Open GitHub Releases directly to view all published builds and release notes.
                </p>
              </div>
              <Button
                asChild
                size="sm"
                className="h-9 shrink-0 gap-1.5 rounded-lg bg-white/95 px-4 text-xs font-semibold text-zinc-950 hover:bg-white"
              >
                <a href={RELEASES_URL} target="_blank" rel="noopener noreferrer">
                  <span>View GitHub Releases</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </Button>
            </div>
          )}

          <section className="rounded-2xl border border-white/15 bg-white/[0.07] p-6 space-y-4 shadow-[0_8px_32px_rgba(0,0,0,0.38),inset_0_1px_0_rgba(255,255,255,0.12)] backdrop-blur-xl">
            <h2 className="text-sm font-semibold text-white">
              Installation &amp; System Requirements
            </h2>
            <div className="grid grid-cols-1 gap-4 text-xs text-zinc-300/90 sm:grid-cols-3">
              <div className="space-y-1">
                <p className="font-medium text-white">1. Install Desktop App</p>
                <p className="leading-relaxed">
                  Run the signed Windows (.exe/.msi), macOS (.dmg), or Linux (.AppImage/.deb) package above.
                </p>
              </div>
              <div className="space-y-1">
                <p className="font-medium text-white">2. Configure FFmpeg</p>
                <p className="leading-relaxed">
                  Ensure <span className="font-mono text-white">ffmpeg</span> and{' '}
                  <span className="font-mono text-white">ffprobe</span> are available on your system PATH for probing and desktop MP4/ProRes exports.
                </p>
              </div>
              <div className="space-y-1">
                <p className="font-medium text-white">3. Choose Storage Folder</p>
                <p className="leading-relaxed">
                  On first launch, select any local drive folder to store Projects, Proxies, Thumbnails, Waveforms, Backups, and Exports.
                </p>
              </div>
            </div>
          </section>
        </main>
      </div>
    </div>
  );
}
