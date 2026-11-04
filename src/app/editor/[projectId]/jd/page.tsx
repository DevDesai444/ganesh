"use client";

import { useState, useEffect, Suspense } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { ArrowRight, FileText, SkipForward, Save, X } from "lucide-react";
import { Button } from "@/components/ui/button";

function JDForm() {
  const { projectId } = useParams<{ projectId: string }>();
  const router = useRouter();
  const searchParams = useSearchParams();
  const editMode = searchParams.get("edit") === "1";

  const [jd, setJd] = useState("");
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);

  // Load the existing JD (so the "Job Description" menu can edit it).
  useEffect(() => {
    fetch(`/api/projects/${projectId}`)
      .then((r) => r.json())
      .then((data) => setJd(data.project?.jobDescription || ""))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [projectId]);

  const leave = () => router.push(editMode ? "/" : `/editor/${projectId}`);

  const handleSave = async () => {
    setSaving(true);
    try {
      await fetch(`/api/projects/${projectId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ job_description: jd.trim() }),
      });
    } finally {
      setSaving(false);
    }
    // Create flow: a JD was just entered → kick off Phase 1 in the editor.
    // Edit-from-menu: just go back home.
    router.push(editMode ? "/" : `/editor/${projectId}?phase1=1`);
  };

  return (
    <div className="flex h-full items-center justify-center bg-[#171717]">
      <div className="w-full max-w-3xl px-6">
        <div className="mb-8 text-center">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-[#d4a574]/20">
            <FileText size={24} className="text-[#d4a574]" />
          </div>
          <h1 className="text-2xl font-bold text-white">
            {editMode ? "Edit the Job Description" : "Paste the Job Description"}
          </h1>
          <p className="mt-2 text-sm text-gray-400">
            Paste the full JD below so Ganesh can tailor your resume to it.
          </p>
        </div>

        <textarea
          value={jd}
          onChange={(e) => setJd(e.target.value)}
          placeholder={loading ? "Loading..." : "Paste the job description here..."}
          autoFocus
          disabled={loading}
          className="w-full rounded-lg border border-[#444] bg-[#1e1e1e] px-4 py-3 text-sm text-white placeholder:text-gray-600 focus:outline-none focus:ring-2 focus:ring-[#d4a574] resize-none disabled:opacity-60"
          rows={18}
        />

        <div className="mt-4 flex items-center justify-between">
          <button
            onClick={leave}
            className="flex items-center gap-1.5 text-sm text-gray-500 hover:text-gray-300 transition-colors"
          >
            {editMode ? <X size={14} /> : <SkipForward size={14} />}
            {editMode ? "Cancel" : "Skip for now"}
          </button>
          <Button
            onClick={handleSave}
            disabled={saving || loading || (!editMode && !jd.trim())}
          >
            <span>
              {saving ? "Saving..." : editMode ? "Save" : "Continue"}
            </span>
            {editMode ? <Save size={16} /> : <ArrowRight size={16} />}
          </Button>
        </div>
      </div>
    </div>
  );
}

export default function JDPage() {
  return (
    <Suspense>
      <JDForm />
    </Suspense>
  );
}
