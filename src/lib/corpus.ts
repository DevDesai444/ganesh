import { supabase } from "@/lib/supabase";

export interface CorpusCell {
  ref: string;
  text: string;
}

export interface CorpusSectionRow {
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

export interface CorpusFilter {
  // Case-insensitive substring match against section name OR exact column letter.
  // e.g. ["Amneal", "N"] selects the Amneal section and column N (Aiper Space).
  select?: string[];
  categories?: ("experience" | "project")[];
}

export async function fetchCorpus(userId: string): Promise<CorpusSectionRow[]> {
  const { data, error } = await supabase
    .from("corpus_sections")
    .select(
      "id, category, name, link, instruction, column_letter, bullets, additional_details, column_order"
    )
    .eq("user_id", userId)
    .order("column_order", { ascending: true });

  if (error || !data) return [];
  return data as CorpusSectionRow[];
}

function matchesFilter(section: CorpusSectionRow, filter?: CorpusFilter): boolean {
  if (!filter) return true;

  if (filter.categories && filter.categories.length > 0) {
    if (!filter.categories.includes(section.category)) return false;
  }

  if (filter.select && filter.select.length > 0) {
    const name = section.name.toLowerCase();
    const letter = (section.column_letter || "").toLowerCase();
    const hit = filter.select.some((q) => {
      const needle = q.trim().toLowerCase();
      if (!needle) return false;
      // Exact column-letter match (e.g. "N"), or a name substring match. A
      // name substring needs >=3 chars so a single letter like "n" can't match
      // every section name that happens to contain that letter.
      if (letter === needle) return true;
      return needle.length >= 3 && name.includes(needle);
    });
    if (!hit) return false;
  }

  return true;
}

/**
 * Renders corpus as structured, cell-referenced text for an agent's system
 * prompt. Each bullet is tagged with its original spreadsheet cell reference
 * (e.g. [C4]) so instructions that address cells by location stay meaningful.
 * Pass a filter to hand a subagent only the sections it needs.
 */
export function formatCorpus(
  sections: CorpusSectionRow[],
  filter?: CorpusFilter
): string {
  const selected = sections.filter((s) => matchesFilter(s, filter));
  if (selected.length === 0) return "";

  const lines: string[] = [
    "=== CORPUS (READ-ONLY) ===",
    "Each experience/project below is a column from the user's spreadsheet. Every bullet is tagged with its cell reference [ColumnRow] (e.g. [C4]). The user's instructions address bullets by these cell references, so use them to resolve decision points. You can read this corpus but cannot modify it.",
  ];

  const isDivider = (text: string) => /^Project \d+$/i.test(text.trim());

  for (const s of selected) {
    const col = s.column_letter ? `Column ${s.column_letter} · ` : "";
    lines.push("");
    lines.push(
      `[${s.category.toUpperCase()}] ${col}${s.name}${s.link ? ` (${s.link})` : ""}`
    );
    if (s.instruction) lines.push(`  Instruction: ${s.instruction}`);

    for (const cell of s.bullets) {
      if (isDivider(cell.text)) {
        lines.push(`  -- ${cell.text} --`);
      } else {
        lines.push(`  [${cell.ref}] ${cell.text}`);
      }
    }

    if (s.additional_details.length > 0) {
      lines.push("  Additional Details:");
      for (const cell of s.additional_details) {
        if (isDivider(cell.text)) {
          lines.push(`    -- ${cell.text} --`);
        } else {
          lines.push(`    [${cell.ref}] ${cell.text}`);
        }
      }
    }
  }

  return lines.join("\n");
}
