"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Search,
  Upload,
  FileText,
  Clock,
  Database,
  MoreVertical,
  Pencil,
  FileEdit,
  Trash2,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { NewProjectDialog } from "@/components/projects/NewProjectDialog";
import type { Project } from "@/types";

function timeAgo(dateStr: string): string {
  const diff = Date.now() - new Date(dateStr).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(dateStr).toLocaleDateString();
}

export function ProjectList() {
  const router = useRouter();
  const [projects, setProjects] = useState<Project[]>([]);
  const [search, setSearch] = useState("");
  const [isLoading, setIsLoading] = useState(true);

  // Right-click menu + rename dialog state
  const [menu, setMenu] = useState<{ x: number; y: number; project: Project } | null>(null);
  const [renameProject, setRenameProject] = useState<Project | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [renaming, setRenaming] = useState(false);
  const [deleteProject, setDeleteProject] = useState<Project | null>(null);
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(() => {
    fetch("/api/projects?section=your_projects")
      .then((r) => r.json())
      .then((data) => setProjects(data.projects || []))
      .catch(() => {})
      .finally(() => setIsLoading(false));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const openMenu = (e: React.MouseEvent, project: Project) => {
    e.preventDefault();
    e.stopPropagation();
    setMenu({ x: e.clientX, y: e.clientY, project });
  };

  const startRename = (project: Project) => {
    setMenu(null);
    setRenameProject(project);
    setRenameValue(project.title);
  };

  const openJD = (project: Project) => {
    setMenu(null);
    router.push(`/editor/${project.uuid}/jd?edit=1`);
  };

  const startDelete = (project: Project) => {
    setMenu(null);
    setDeleteProject(project);
  };

  const doDelete = async () => {
    if (!deleteProject) return;
    setDeleting(true);
    try {
      await fetch(`/api/projects/${deleteProject.uuid}`, { method: "DELETE" });
      setDeleteProject(null);
      load();
    } finally {
      setDeleting(false);
    }
  };

  const doRename = async () => {
    if (!renameProject || !renameValue.trim()) return;
    setRenaming(true);
    try {
      await fetch(`/api/projects/${renameProject.uuid}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: renameValue.trim() }),
      });
      setRenameProject(null);
      load();
    } finally {
      setRenaming(false);
    }
  };

  const filtered = projects.filter((p) =>
    p.title.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="flex-1 p-6">
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-semibold text-white">Your Resumes</h1>
        <div className="flex items-center gap-3">
          <div className="relative">
            <Search
              size={16}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500"
            />
            <Input
              placeholder="Search resumes..."
              className="pl-9 w-64"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <Link href="/corpus">
            <Button variant="outline" size="sm">
              <Database size={16} />
              Corpus
            </Button>
          </Link>
          <Button variant="outline" size="sm">
            <Upload size={16} />
            Import
          </Button>
          <NewProjectDialog />
        </div>
      </div>

      {isLoading ? (
        <div className="flex items-center justify-center h-64 text-gray-500">
          Loading resumes...
        </div>
      ) : filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center h-64 gap-4">
          <FileText size={48} className="text-gray-600" />
          <p className="text-gray-400">
            {search ? "No matching resumes found" : "No resumes yet"}
          </p>
          {!search && <NewProjectDialog />}
        </div>
      ) : (
        <div className="flex flex-col gap-1">
          {filtered.map((project) => (
            <Link
              key={project.uuid}
              href={`/editor/${project.uuid}`}
              onContextMenu={(e) => openMenu(e, project)}
              className="group flex items-center gap-4 rounded-lg border border-transparent px-4 py-3 transition-colors hover:border-[#333] hover:bg-[#252525]"
            >
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#252525] group-hover:bg-[#1e1e1e]">
                <FileText size={18} className="text-[#d4a574]" />
              </div>
              <div className="flex-1 min-w-0">
                <h3 className="text-sm font-medium text-white truncate group-hover:text-[#d4a574]">
                  {project.title}
                </h3>
              </div>
              <div className="flex items-center gap-1.5 text-xs text-gray-500 shrink-0">
                <Clock size={12} />
                {timeAgo(project.lastEditedAt || project.updatedAt)}
              </div>
              <button
                onClick={(e) => openMenu(e, project)}
                className="flex h-7 w-7 items-center justify-center rounded text-gray-500 opacity-0 transition-opacity hover:bg-[#333] hover:text-white group-hover:opacity-100"
                aria-label="More options"
              >
                <MoreVertical size={16} />
              </button>
            </Link>
          ))}
        </div>
      )}

      {/* Right-click context menu */}
      {menu && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setMenu(null)} />
          <div
            className="fixed z-50 min-w-[180px] overflow-hidden rounded-lg border border-[#333] bg-[#1e1e1e] py-1 shadow-xl"
            style={{ top: menu.y, left: menu.x }}
          >
            <button
              onClick={() => startRename(menu.project)}
              className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm text-gray-200 hover:bg-[#2a2a2a]"
            >
              <Pencil size={14} className="text-gray-400" />
              Rename
            </button>
            <button
              onClick={() => openJD(menu.project)}
              className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm text-gray-200 hover:bg-[#2a2a2a]"
            >
              <FileEdit size={14} className="text-gray-400" />
              Job Description
            </button>
            <div className="my-1 border-t border-[#333]" />
            <button
              onClick={() => startDelete(menu.project)}
              className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm text-red-400 hover:bg-red-900/20"
            >
              <Trash2 size={14} />
              Delete
            </button>
          </div>
        </>
      )}

      {/* Rename dialog */}
      <Dialog
        open={renameProject !== null}
        onOpenChange={(open) => !open && setRenameProject(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Rename resume</DialogTitle>
            <DialogDescription>
              Renames this resume and its files (the folder, the .tex and the JD).
            </DialogDescription>
          </DialogHeader>
          <div className="mt-4 space-y-4">
            <Input
              placeholder="New name"
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && doRename()}
              autoFocus
            />
            <div className="flex justify-end gap-2">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setRenameProject(null)}
              >
                Cancel
              </Button>
              <Button
                size="sm"
                onClick={doRename}
                disabled={!renameValue.trim() || renaming}
              >
                {renaming ? "Renaming..." : "Rename"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Delete confirmation dialog */}
      <Dialog
        open={deleteProject !== null}
        onOpenChange={(open) => !open && setDeleteProject(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete resume</DialogTitle>
            <DialogDescription>
              Permanently delete{" "}
              <span className="font-medium text-white">
                {deleteProject?.title}
              </span>{" "}
              — its folder, the .tex, the JD, and its chat history. This cannot be
              undone.
            </DialogDescription>
          </DialogHeader>
          <div className="mt-4 flex justify-end gap-2">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setDeleteProject(null)}
            >
              Cancel
            </Button>
            <button
              onClick={doDelete}
              disabled={deleting}
              className="inline-flex h-8 items-center gap-1.5 rounded-md bg-red-600 px-3 text-xs font-medium text-white hover:bg-red-700 disabled:opacity-50"
            >
              <Trash2 size={14} />
              {deleting ? "Deleting..." : "Delete"}
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
