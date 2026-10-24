"use client";

import {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useRef,
  type ReactNode,
} from "react";
import type { Project, ProjectFile } from "@/types";
import { DEFAULT_RESUME_LATEX } from "@/lib/default-resume";

interface ProjectState {
  project: Project | null;
  files: ProjectFile[];
  activeFile: ProjectFile | null;
  isLoading: boolean;
  isSaving: boolean;
  saveVersion: number;
  setActiveFile: (file: ProjectFile | null) => void;
  updateFileContent: (uuid: string, content: string) => void;
  createFile: (name: string, content?: string) => Promise<ProjectFile | null>;
  deleteFile: (uuid: string) => Promise<void>;
  renameFile: (uuid: string, newName: string) => Promise<void>;
  saveProject: () => Promise<void>;
}

const ProjectContext = createContext<ProjectState>({
  project: null,
  files: [],
  activeFile: null,
  isLoading: true,
  isSaving: false,
  saveVersion: 0,
  setActiveFile: () => {},
  updateFileContent: () => {},
  createFile: async () => null,
  deleteFile: async () => {},
  renameFile: async () => {},
  saveProject: async () => {},
});

const AUTO_SAVE_DELAY = 1500;

export function ProjectProvider({
  projectId,
  children,
}: {
  projectId: string;
  children: ReactNode;
}) {
  const [project, setProject] = useState<Project | null>(null);
  const [files, setFiles] = useState<ProjectFile[]>([]);
  const [activeFile, setActiveFile] = useState<ProjectFile | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [saveVersion, setSaveVersion] = useState(0);
  const debounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isDirty = useRef(false);
  const filesRef = useRef<ProjectFile[]>(files);
  const projectRef = useRef<Project | null>(project);

  filesRef.current = files;
  projectRef.current = project;

  const doSave = useCallback(async () => {
    const currentProject = projectRef.current;
    const currentFiles = filesRef.current;
    if (!currentProject || !isDirty.current) return;

    isDirty.current = false;
    setIsSaving(true);
    try {
      await fetch(`/api/projects/${currentProject.uuid}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          files: currentFiles.map((f) => ({
            uuid: f.uuid,
            content: f.content,
          })),
        }),
      });
      setSaveVersion((v) => v + 1);
    } catch {
      isDirty.current = true;
    } finally {
      setIsSaving(false);
    }
  }, []);

  useEffect(() => {
    fetch(`/api/projects/${projectId}`)
      .then((r) => {
        if (!r.ok) throw new Error("API error");
        return r.json();
      })
      .then((data) => {
        if (data.project) {
          setProject(data.project);
          setFiles(data.files || []);
          const main = (data.files || []).find(
            (f: ProjectFile) =>
              f.name === data.project.mainDocument ||
              f.name.endsWith(".tex")
          );
          if (main) setActiveFile(main);
          else if (data.files?.length) setActiveFile(data.files[0]);
        }
      })
      .catch(() => {
        const fallbackProject: Project = {
          uuid: projectId,
          title: "Untitled Resume",
          description: "",
          status: "active",
          mainDocument: "Untitled Resume.tex",
          ownerId: "local",
          groupId: null,
          fileUuids: ["local-file"],
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          lastEditedAt: new Date().toISOString(),
        };
        const fallbackFile: ProjectFile = {
          uuid: "local-file",
          projectUuid: projectId,
          name: "Untitled Resume.tex",
          path: "Untitled Resume.tex",
          content: DEFAULT_RESUME_LATEX,
          mimeType: "text/x-tex",
          size: 0,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        setProject(fallbackProject);
        setFiles([fallbackFile]);
        setActiveFile(fallbackFile);
      })
      .finally(() => setIsLoading(false));
  }, [projectId]);

  useEffect(() => {
    return () => {
      if (debounceTimer.current) clearTimeout(debounceTimer.current);
    };
  }, []);

  const updateFileContent = useCallback(
    (uuid: string, content: string) => {
      setFiles((prev) =>
        prev.map((f) => (f.uuid === uuid ? { ...f, content } : f))
      );
      setActiveFile((prev) =>
        prev && prev.uuid === uuid ? { ...prev, content } : prev
      );

      isDirty.current = true;
      if (debounceTimer.current) clearTimeout(debounceTimer.current);
      debounceTimer.current = setTimeout(() => {
        doSave();
      }, AUTO_SAVE_DELAY);
    },
    [doSave]
  );

  const createFile = useCallback(
    async (name: string, content = "") => {
      if (!project) return null;
      const res = await fetch("/api/project-files/upload", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectUuid: project.uuid,
          name,
          content,
        }),
      });
      const data = await res.json();
      if (data.file) {
        setFiles((prev) => [...prev, data.file]);
        return data.file as ProjectFile;
      }
      return null;
    },
    [project]
  );

  const deleteFile = useCallback(
    async (uuid: string) => {
      if (!project) return;
      await fetch(`/api/projects/${project.uuid}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deleteFile: uuid }),
      });
      setFiles((prev) => prev.filter((f) => f.uuid !== uuid));
      setActiveFile((prev) => (prev?.uuid === uuid ? null : prev));
    },
    [project]
  );

  const renameFile = useCallback(
    async (uuid: string, newName: string) => {
      if (!project) return;
      await fetch(`/api/projects/${project.uuid}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ renameFile: { uuid, name: newName } }),
      });
      setFiles((prev) =>
        prev.map((f) => (f.uuid === uuid ? { ...f, name: newName } : f))
      );
      setActiveFile((prev) =>
        prev?.uuid === uuid ? { ...prev, name: newName } : prev
      );
    },
    [project]
  );

  const saveProject = useCallback(async () => {
    isDirty.current = true;
    if (debounceTimer.current) clearTimeout(debounceTimer.current);
    await doSave();
  }, [doSave]);

  return (
    <ProjectContext
      value={{
        project,
        files,
        activeFile,
        isLoading,
        isSaving,
        saveVersion,
        setActiveFile,
        updateFileContent,
        createFile,
        deleteFile,
        renameFile,
        saveProject,
      }}
    >
      {children}
    </ProjectContext>
  );
}

export function useProject() {
  return useContext(ProjectContext);
}
