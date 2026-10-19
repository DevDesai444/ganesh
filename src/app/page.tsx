"use client";

import { ProjectList } from "@/components/projects/ProjectList";

export default function Home() {
  return (
    <div className="flex h-full flex-col">
      <ProjectList />
    </div>
  );
}
