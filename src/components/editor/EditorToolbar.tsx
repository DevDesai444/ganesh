"use client";

import { X, Wrench } from "lucide-react";
import { useProject } from "@/contexts/ProjectContext";
import { cn } from "@/lib/utils";
import type { ProjectFile } from "@/types";

export function EditorToolbar() {
  const { files, activeFile, setActiveFile } = useProject();

  const openFiles = files.filter(
    (f) => f.mimeType?.startsWith("text/") || f.name.endsWith(".tex") || f.name.endsWith(".bib") || f.name.endsWith(".sty") || f.name.endsWith(".cls") || true
  );

  return (
    <div className="flex items-center border-b border-[#333] bg-[#1e1e1e]">
      <div className="flex flex-1 items-center overflow-x-auto">
        {openFiles.map((file) => (
          <Tab
            key={file.uuid}
            file={file}
            isActive={activeFile?.uuid === file.uuid}
            onClick={() => setActiveFile(file)}
          />
        ))}
      </div>
      <div className="flex items-center gap-1 px-2">
        <button className="flex items-center gap-1 rounded px-2 py-1 text-xs text-gray-400 hover:bg-[#2a2a2a] hover:text-white transition-colors">
          <Wrench size={14} />
          Tools
        </button>
      </div>
    </div>
  );
}

function Tab({
  file,
  isActive,
  onClick,
}: {
  file: ProjectFile;
  isActive: boolean;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className={cn(
        "flex items-center gap-1.5 border-r border-[#333] px-3 py-2 text-xs transition-colors whitespace-nowrap",
        isActive
          ? "bg-[#252525] text-white border-b-2 border-b-[#d4a574]"
          : "text-gray-500 hover:text-gray-300 hover:bg-[#252525]"
      )}
    >
      <span>{file.name}</span>
    </button>
  );
}
