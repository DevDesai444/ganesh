"use client";

import { useState, useEffect, useCallback } from "react";
import { ArrowLeft, Save, ChevronDown, ChevronRight, Plus, Trash2, ExternalLink } from "lucide-react";
import { useRouter } from "next/navigation";

interface CorpusCell {
  ref: string;
  text: string;
}

interface CorpusSection {
  id: string;
  category: "experience" | "project";
  name: string;
  link: string | null;
  instruction: string | null;
  column_letter: string | null;
  bullets: CorpusCell[];
  additional_details: CorpusCell[];
  column_order: number;
}

/** Handlers the section cards call back into the page with. */
interface SectionActions {
  toggleSection: (id: string) => void;
  updateInstruction: (sectionId: string, value: string) => void;
  updateBullet: (sectionId: string, index: number, value: string) => void;
  addBullet: (sectionId: string) => void;
  removeBullet: (sectionId: string, index: number) => void;
  updateAdditional: (sectionId: string, index: number, value: string) => void;
  addAdditional: (sectionId: string) => void;
  removeAdditional: (sectionId: string, index: number) => void;
  saveSection: (section: CorpusSection) => void;
}

function nextRef(section: CorpusSection): string {
  const letter = section.column_letter || "X";
  let max = 1;
  for (const cell of [...section.bullets, ...section.additional_details]) {
    const m = cell.ref.match(/\d+/);
    if (m) max = Math.max(max, parseInt(m[0], 10));
  }
  return `${letter}${max + 1}`;
}

export default function CorpusPage() {
  const router = useRouter();
  const [sections, setSections] = useState<CorpusSection[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState<string | null>(null);
  const [expandedSections, setExpandedSections] = useState<Set<string>>(new Set());

  useEffect(() => {
    fetch("/api/corpus")
      .then((r) => r.json())
      .then((data) => {
        setSections(data.sections || []);
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, []);

  const toggleSection = useCallback((id: string) => {
    setExpandedSections((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const updateBullet = useCallback((sectionId: string, index: number, value: string) => {
    setSections((prev) =>
      prev.map((s) => {
        if (s.id !== sectionId) return s;
        const bullets = [...s.bullets];
        bullets[index] = { ...bullets[index], text: value };
        return { ...s, bullets };
      })
    );
  }, []);

  const addBullet = useCallback((sectionId: string) => {
    setSections((prev) =>
      prev.map((s) => {
        if (s.id !== sectionId) return s;
        return { ...s, bullets: [...s.bullets, { ref: nextRef(s), text: "" }] };
      })
    );
  }, []);

  const removeBullet = useCallback((sectionId: string, index: number) => {
    setSections((prev) =>
      prev.map((s) => {
        if (s.id !== sectionId) return s;
        const bullets = s.bullets.filter((_, i) => i !== index);
        return { ...s, bullets };
      })
    );
  }, []);

  const updateAdditional = useCallback((sectionId: string, index: number, value: string) => {
    setSections((prev) =>
      prev.map((s) => {
        if (s.id !== sectionId) return s;
        const additional_details = [...s.additional_details];
        additional_details[index] = { ...additional_details[index], text: value };
        return { ...s, additional_details };
      })
    );
  }, []);

  const addAdditional = useCallback((sectionId: string) => {
    setSections((prev) =>
      prev.map((s) => {
        if (s.id !== sectionId) return s;
        return { ...s, additional_details: [...s.additional_details, { ref: nextRef(s), text: "" }] };
      })
    );
  }, []);

  const removeAdditional = useCallback((sectionId: string, index: number) => {
    setSections((prev) =>
      prev.map((s) => {
        if (s.id !== sectionId) return s;
        const additional_details = s.additional_details.filter((_, i) => i !== index);
        return { ...s, additional_details };
      })
    );
  }, []);

  const updateInstruction = useCallback((sectionId: string, value: string) => {
    setSections((prev) =>
      prev.map((s) => {
        if (s.id !== sectionId) return s;
        return { ...s, instruction: value || null };
      })
    );
  }, []);

  const saveSection = useCallback(async (section: CorpusSection) => {
    setSaving(section.id);
    try {
      await fetch(`/api/corpus/${section.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bullets: section.bullets,
          additional_details: section.additional_details,
          instruction: section.instruction,
        }),
      });
    } finally {
      setSaving(null);
    }
  }, []);

  const actions: SectionActions = {
    toggleSection,
    updateInstruction,
    updateBullet,
    addBullet,
    removeBullet,
    updateAdditional,
    addAdditional,
    removeAdditional,
    saveSection,
  };

  const experiences = sections.filter((s) => s.category === "experience");
  const projects = sections.filter((s) => s.category === "project");

  if (loading) {
    return (
      <div className="flex h-full items-center justify-center bg-[#171717]">
        <p className="text-gray-400">Loading corpus...</p>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col bg-[#171717]">
      <div className="flex items-center justify-between border-b border-[#333] px-6 py-4">
        <div className="flex items-center gap-3">
          <button
            onClick={() => router.push("/")}
            className="rounded p-1 text-gray-400 hover:bg-[#333] hover:text-white"
          >
            <ArrowLeft size={20} />
          </button>
          <div>
            <h1 className="text-lg font-bold text-white">Corpus</h1>
            <p className="text-xs text-gray-500">
              Your resume bullets. Chat agents can only read this — edits are yours alone.
            </p>
          </div>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-6 py-4">
        <SectionGroup
          title="Experiences"
          sections={experiences}
          expandedSections={expandedSections}
          saving={saving}
          actions={actions}
        />
        <SectionGroup
          title="Projects"
          sections={projects}
          expandedSections={expandedSections}
          saving={saving}
          actions={actions}
        />
      </div>
    </div>
  );
}

// These two live at module scope on purpose. Declared inside CorpusPage they
// were re-created on every render, so React treated each keystroke's re-render
// as a brand-new component type, unmounted the whole card — textarea included —
// and the field lost focus after a single character.

function SectionGroup({
  title,
  sections,
  expandedSections,
  saving,
  actions,
}: {
  title: string;
  sections: CorpusSection[];
  expandedSections: Set<string>;
  saving: string | null;
  actions: SectionActions;
}) {
  if (sections.length === 0) return null;
  return (
    <div className="mb-8">
      <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-[#d4a574]">
        {title}
      </h2>
      <div className="space-y-2">
        {sections.map((section) => (
          <SectionCard
            key={section.id}
            section={section}
            expanded={expandedSections.has(section.id)}
            isSaving={saving === section.id}
            actions={actions}
          />
        ))}
      </div>
    </div>
  );
}

function SectionCard({
  section,
  expanded,
  isSaving,
  actions,
}: {
  section: CorpusSection;
  expanded: boolean;
  isSaving: boolean;
  actions: SectionActions;
}) {
  const {
    toggleSection,
    updateInstruction,
    updateBullet,
    addBullet,
    removeBullet,
    updateAdditional,
    addAdditional,
    removeAdditional,
    saveSection,
  } = actions;

  return (
    <div className="rounded-lg border border-[#333] bg-[#1e1e1e]">
      <button
        onClick={() => toggleSection(section.id)}
        className="flex w-full items-center justify-between px-4 py-3 text-left"
      >
        <div className="flex items-center gap-2">
          {expanded ? (
            <ChevronDown size={16} className="text-gray-500" />
          ) : (
            <ChevronRight size={16} className="text-gray-500" />
          )}
          {section.column_letter && (
            <span className="rounded bg-[#d4a574]/20 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#d4a574]">
              {section.column_letter}
            </span>
          )}
          <span className="text-sm font-medium text-white">{section.name}</span>
          <span className="text-xs text-gray-500">
            ({section.bullets.length} bullets)
          </span>
          {section.link && (
            <a
              href={section.link}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
              className="flex items-center gap-1 text-xs text-gray-500 hover:text-[#d4a574] truncate max-w-[300px]"
            >
              <ExternalLink size={12} className="shrink-0" />
              <span className="truncate">{section.link}</span>
            </a>
          )}
        </div>
      </button>

      {expanded && (
        <div className="border-t border-[#333] px-4 py-3">
          <div className="mb-3">
            <label className="mb-1 block text-xs font-medium text-yellow-500/80">
              Instruction
            </label>
            <textarea
              value={section.instruction || ""}
              onChange={(e) => updateInstruction(section.id, e.target.value)}
              placeholder="No instruction set"
              className="w-full rounded border border-[#444] bg-[#252525] px-3 py-2 text-xs text-yellow-200/80 placeholder:text-gray-600 focus:outline-none focus:ring-1 focus:ring-[#d4a574] resize-none"
              rows={2}
            />
          </div>

          <div className="mb-3">
            <label className="mb-1 block text-xs font-medium text-gray-400">
              Bullets
            </label>
            <div className="space-y-2">
              {section.bullets.map((bullet, i) => (
                <div key={i} className="flex gap-2">
                  <span className="mt-1.5 w-10 shrink-0 rounded bg-[#333] px-1.5 py-0.5 text-center font-mono text-[10px] text-[#d4a574]">
                    {bullet.ref}
                  </span>
                  <textarea
                    value={bullet.text}
                    onChange={(e) => updateBullet(section.id, i, e.target.value)}
                    className="flex-1 rounded border border-[#444] bg-[#252525] px-3 py-2 text-xs text-gray-200 focus:outline-none focus:ring-1 focus:ring-[#d4a574] resize-none"
                    rows={3}
                  />
                  <button
                    onClick={() => removeBullet(section.id, i)}
                    className="mt-1 rounded p-1 text-gray-600 hover:bg-red-900/30 hover:text-red-400"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
            </div>
            <button
              onClick={() => addBullet(section.id)}
              className="mt-2 flex items-center gap-1 text-xs text-gray-500 hover:text-[#d4a574]"
            >
              <Plus size={12} />
              Add bullet
            </button>
          </div>

          {(section.additional_details.length > 0 || section.bullets.length > 0) && (
            <div className="mb-3">
              <label className="mb-1 block text-xs font-medium text-gray-500">
                Additional Details
              </label>
              <div className="space-y-2">
                {section.additional_details.map((detail, i) => (
                  <div key={i} className="flex gap-2">
                    <span className="mt-1.5 w-10 shrink-0 rounded bg-[#333] px-1.5 py-0.5 text-center font-mono text-[10px] text-gray-500">
                      {detail.ref}
                    </span>
                    <textarea
                      value={detail.text}
                      onChange={(e) => updateAdditional(section.id, i, e.target.value)}
                      className="flex-1 rounded border border-[#444] bg-[#252525] px-3 py-2 text-xs text-gray-400 focus:outline-none focus:ring-1 focus:ring-[#d4a574] resize-none"
                      rows={3}
                    />
                    <button
                      onClick={() => removeAdditional(section.id, i)}
                      className="mt-1 rounded p-1 text-gray-600 hover:bg-red-900/30 hover:text-red-400"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
              </div>
              <button
                onClick={() => addAdditional(section.id)}
                className="mt-2 flex items-center gap-1 text-xs text-gray-500 hover:text-[#d4a574]"
              >
                <Plus size={12} />
                Add detail
              </button>
            </div>
          )}

          <div className="flex justify-end">
            <button
              onClick={() => saveSection(section)}
              disabled={isSaving}
              className="flex items-center gap-1.5 rounded bg-[#d4a574] px-3 py-1.5 text-xs font-medium text-black hover:bg-[#c49564] disabled:opacity-50"
            >
              <Save size={12} />
              {isSaving ? "Saving..." : "Save"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
