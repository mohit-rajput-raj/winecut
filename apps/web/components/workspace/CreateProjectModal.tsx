'use client';

import React, { useState } from 'react';
import { useWorkspace } from '../../lib/workspace/WorkspaceContext';
import { AspectRatio } from '../../lib/editor/types';
import { Button } from '../ui/button';
import {
  X,
  Film,
  Monitor,
  Smartphone,
  Square,
  ArrowRight,
} from 'lucide-react';

export function CreateProjectModal() {
  const { isCreateModalOpen, closeCreateModal, createProject, savedProjects } = useWorkspace();

  const [customProjectName, setCustomProjectName] = useState<string | null>(null);
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>('16:9');
  const [isCreating, setIsCreating] = useState(false);

  const defaultName = `Video_Project_${String(savedProjects.length + 1).padStart(2, '0')}`;
  const projectName = customProjectName ?? defaultName;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isCreating) return;
    setIsCreating(true);
    try {
      await createProject({
        name: projectName,
        mode: 'editing',
        aspectRatio,
      });
      setCustomProjectName(null);
    } finally {
      setIsCreating(false);
    }
  };

  if (!isCreateModalOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4 select-none animate-in fade-in-0 duration-150">
      <form
        onSubmit={handleSubmit}
        className="bg-[#111215] border border-zinc-800 rounded-xl max-w-md w-full p-5 shadow-2xl flex flex-col gap-5 text-zinc-200 font-sans"
      >
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-zinc-800/80">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-zinc-800 border border-zinc-700 flex items-center justify-center text-zinc-200">
              <Film className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-zinc-100 tracking-tight">New Project</h2>
              <p className="text-[11px] text-zinc-400">
                Unified Video Editor with Extract Frame &amp; Multi-Track Timeline
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={closeCreateModal}
            className="p-1.5 rounded-md text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Project Name & Target Aspect Ratio */}
        <div className="space-y-4">
          <div>
            <label className="text-[11px] font-medium text-zinc-400 block mb-1.5">
              Project Name
            </label>
            <input
              type="text"
              value={projectName}
              onChange={(e) => setCustomProjectName(e.target.value)}
              placeholder="Enter project name..."
              required
              className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-zinc-100 focus:border-zinc-500 focus:outline-hidden"
            />
          </div>

          <div>
            <label className="text-[11px] font-medium text-zinc-400 block mb-1.5">
              Canvas Format
            </label>
            <div className="grid grid-cols-3 gap-2">
              {[
                { label: '16:9', value: '16:9' as AspectRatio, icon: Monitor },
                { label: '9:16', value: '9:16' as AspectRatio, icon: Smartphone },
                { label: '1:1', value: '1:1' as AspectRatio, icon: Square },
              ].map((opt) => {
                const Icon = opt.icon;
                const active = aspectRatio === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setAspectRatio(opt.value)}
                    className={`flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-mono border transition-all cursor-pointer ${
                      active
                        ? 'bg-zinc-800 border-zinc-500 text-white font-semibold'
                        : 'bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Actions */}
        <div className="flex items-center justify-end gap-2 pt-2 border-t border-zinc-800/80">
          <Button
            type="button"
            variant="ghost"
            onClick={closeCreateModal}
            className="text-xs text-zinc-400 hover:text-white"
          >
            Cancel
          </Button>
          <Button
            type="submit"
            disabled={isCreating}
            className="text-xs px-5 py-2 font-semibold bg-zinc-100 hover:bg-white text-zinc-950 flex items-center gap-2 cursor-pointer"
          >
            <span>Open Studio</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Button>
        </div>
      </form>
    </div>
  );
}
