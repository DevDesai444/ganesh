"use client";

import { useState } from "react";
import {
  File,
  FileText,
  Image,
  FilePlus,
  ChevronDown,
  MoreHorizontal,
  Trash2,
  Pencil,
} from "lucide-react";
import { useProject } from "@/contexts/ProjectContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import type { ProjectFile } from "@/types";

function fileIcon(name: string) {
  const ext = name.split(".").pop()?.toLowerCase();
  if (ext === "tex" || ext === "sty" || ext === "cls") return FileText;
  if (ext === "bib") return FileText;
  if (ext === "png" || ext === "jpg" || ext === "jpeg" || ext === "svg")
    return Image;
  return File;
}

export function FileTree() {
  const { files, activeFile, setActiveFile, createFile, deleteFile, renameFile } =
    useProject();
  const [isAdding, setIsAdding] = useState(false);
  const [newFileName, setNewFileName] = useState("");
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");

  const handleAdd = async () => {
    if (!newFileName.trim()) {
      setIsAdding(false);
      return;
    }
    const file = await createFile(newFileName.trim());
    if (file) setActiveFile(file);
    setNewFileName("");
    setIsAdding(false);
  };

  const handleRename = async (uuid: string) => {
    if (renameValue.trim()) {
      await renameFile(uuid, renameValue.trim());
    }
    setRenamingId(null);
    setRenameValue("");
  };

  const startRename = (file: ProjectFile) => {
    setRenamingId(file.uuid);
    setRenameValue(file.name);
  };

  return (
    <div className="flex h-full flex-col bg-[#1a1a1a]">
      <div className="flex items-center justify-between border-b border-[#333] px-3 py-2">
        <div className="flex items-center gap-1 text-xs font-medium text-gray-400 uppercase tracking-wider">
          <ChevronDown size={14} />
          Files
        </div>
        <Button
          variant="ghost"
          size="sm"
          className="h-6 w-6 p-0"
          onClick={() => setIsAdding(true)}
        >
          <FilePlus size={14} />
        </Button>
      </div>

      <div className="flex-1 overflow-y-auto py-1">
        {files.map((file) => {
          const Icon = fileIcon(file.name);
          const isActive = activeFile?.uuid === file.uuid;

          if (renamingId === file.uuid) {
            return (
              <div key={file.uuid} className="px-2 py-0.5">
                <Input
                  value={renameValue}
                  onChange={(e) => setRenameValue(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") handleRename(file.uuid);
                    if (e.key === "Escape") setRenamingId(null);
                  }}
                  onBlur={() => handleRename(file.uuid)}
                  className="h-7 text-xs"
                  autoFocus
                />
              </div>
            );
          }

          return (
            <div
              key={file.uuid}
              className={cn(
                "group flex items-center gap-2 px-3 py-1.5 text-sm cursor-pointer transition-colors",
                isActive
                  ? "bg-[#2a2a2a] text-white"
                  : "text-gray-400 hover:bg-[#252525] hover:text-white"
              )}
              onClick={() => setActiveFile(file)}
            >
              <Icon size={14} className="shrink-0" />
              <span className="flex-1 truncate">{file.name}</span>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    className="opacity-0 group-hover:opacity-100 text-gray-500 hover:text-white transition-opacity"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <MoreHorizontal size={14} />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onClick={() => startRename(file)}>
                    <Pencil size={14} className="mr-2" />
                    Rename
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    className="text-red-400 focus:text-red-400"
                    onClick={() => deleteFile(file.uuid)}
                  >
                    <Trash2 size={14} className="mr-2" />
                    Delete
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          );
        })}

        {isAdding && (
          <div className="px-2 py-0.5">
            <Input
              placeholder="filename.tex"
              value={newFileName}
              onChange={(e) => setNewFileName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") handleAdd();
                if (e.key === "Escape") setIsAdding(false);
              }}
              onBlur={handleAdd}
              className="h-7 text-xs"
              autoFocus
            />
          </div>
        )}
      </div>
    </div>
  );
}
