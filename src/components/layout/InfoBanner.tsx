"use client";

import { useState } from "react";
import { X } from "lucide-react";

export function InfoBanner() {
  const [visible, setVisible] = useState(true);

  if (!visible) return null;

  return (
    <div className="flex items-center justify-between gap-4 bg-gradient-to-r from-[#2a2215] to-[#1e1e1e] border-b border-[#333] px-4 py-2 text-sm">
      <div className="flex items-center gap-2">
        <div className="flex h-5 w-5 items-center justify-center rounded bg-[#d4a574] text-[10px] font-bold text-[#171717]">
          G
        </div>
        <span className="text-[#d4a574] font-medium">
          Ganesh — AI Resume Tailoring Platform
        </span>
      </div>
      <button
        onClick={() => setVisible(false)}
        className="text-gray-400 hover:text-white transition-colors"
      >
        <X size={14} />
      </button>
    </div>
  );
}
