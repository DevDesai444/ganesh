import { type ReactNode, type JSX } from "react";

type InlineToken =
  | { type: "text"; text: string }
  | { type: "bold"; children: InlineToken[] }
  | { type: "italic"; children: InlineToken[] }
  | { type: "code"; text: string }
  | { type: "link"; href: string; text: string };

function tokenizeInline(text: string): InlineToken[] {
  const tokens: InlineToken[] = [];
  let i = 0;

  while (i < text.length) {
    // Inline code: `...`
    if (text[i] === "`") {
      const end = text.indexOf("`", i + 1);
      if (end !== -1) {
        tokens.push({ type: "code", text: text.slice(i + 1, end) });
        i = end + 1;
        continue;
      }
    }

    // Bold: **...**
    if (text[i] === "*" && text[i + 1] === "*") {
      const end = text.indexOf("**", i + 2);
      if (end !== -1) {
        tokens.push({
          type: "bold",
          children: tokenizeInline(text.slice(i + 2, end)),
        });
        i = end + 2;
        continue;
      }
    }

    // Italic: *...*  (single, not followed by another *)
    if (text[i] === "*" && text[i + 1] !== "*") {
      const end = text.indexOf("*", i + 1);
      if (end !== -1 && text[end + 1] !== "*") {
        tokens.push({
          type: "italic",
          children: tokenizeInline(text.slice(i + 1, end)),
        });
        i = end + 1;
        continue;
      }
    }

    // Link: [text](url)
    if (text[i] === "[") {
      const closeBracket = text.indexOf("]", i + 1);
      if (closeBracket !== -1 && text[closeBracket + 1] === "(") {
        const closeParen = text.indexOf(")", closeBracket + 2);
        if (closeParen !== -1) {
          tokens.push({
            type: "link",
            text: text.slice(i + 1, closeBracket),
            href: text.slice(closeBracket + 2, closeParen),
          });
          i = closeParen + 1;
          continue;
        }
      }
    }

    // Plain text — consume until next special char
    let end = i + 1;
    while (end < text.length && !"`*[".includes(text[end])) end++;
    tokens.push({ type: "text", text: text.slice(i, end) });
    i = end;
  }

  return tokens;
}

function renderTokens(tokens: InlineToken[], keyPrefix = ""): ReactNode[] {
  return tokens.map((t, i) => {
    const key = `${keyPrefix}${i}`;
    switch (t.type) {
      case "text":
        return <span key={key}>{t.text}</span>;
      case "bold":
        return <strong key={key}>{renderTokens(t.children, `${key}-`)}</strong>;
      case "italic":
        return <em key={key}>{renderTokens(t.children, `${key}-`)}</em>;
      case "code":
        return (
          <code
            key={key}
            className="rounded bg-[#333] px-1 py-0.5 text-[0.85em] text-[#e0b989] font-mono"
          >
            {t.text}
          </code>
        );
      case "link":
        return (
          <a
            key={key}
            href={t.href}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[#d4a574] underline hover:text-[#e0b989]"
          >
            {t.text}
          </a>
        );
    }
  });
}

function isTableRow(line: string): boolean {
  const trimmed = line.trim();
  return trimmed.startsWith("|") && trimmed.endsWith("|") && trimmed.includes("|", 1);
}

function isSeparatorRow(line: string): boolean {
  return /^\|[\s:-]+(\|[\s:-]+)+\|$/.test(line.trim());
}

function parseCells(line: string): string[] {
  const trimmed = line.trim();
  const inner = trimmed.startsWith("|") ? trimmed.slice(1) : trimmed;
  const withoutEnd = inner.endsWith("|") ? inner.slice(0, -1) : inner;
  return withoutEnd.split("|").map((c) => c.trim());
}

function parseAlignments(line: string): ("left" | "center" | "right" | undefined)[] {
  return parseCells(line).map((cell) => {
    const left = cell.startsWith(":");
    const right = cell.endsWith(":");
    if (left && right) return "center";
    if (right) return "right";
    if (left) return "left";
    return undefined;
  });
}

function renderTable(
  headerLine: string,
  separatorLine: string,
  bodyLines: string[],
  keyPrefix: string
): ReactNode {
  const headers = parseCells(headerLine);
  const aligns = parseAlignments(separatorLine);
  const rows = bodyLines.map(parseCells);

  return (
    <div key={keyPrefix} className="my-2 overflow-x-auto rounded border border-[#444]">
      <table className="w-full text-xs border-collapse">
        <thead>
          <tr className="bg-[#252525] border-b border-[#444]">
            {headers.map((h, ci) => (
              <th
                key={ci}
                className="px-3 py-1.5 text-left font-semibold text-gray-200"
                style={aligns[ci] ? { textAlign: aligns[ci] } : undefined}
              >
                {renderTokens(tokenizeInline(h))}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, ri) => (
            <tr
              key={ri}
              className={`border-b border-[#333] ${ri % 2 === 0 ? "bg-[#1e1e1e]" : "bg-[#222]"}`}
            >
              {headers.map((_, ci) => (
                <td
                  key={ci}
                  className="px-3 py-1.5 text-gray-300"
                  style={aligns[ci] ? { textAlign: aligns[ci] } : undefined}
                >
                  {renderTokens(tokenizeInline(row[ci] || ""))}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function renderMarkdown(text: string): ReactNode[] {
  const lines = text.split("\n");
  const result: ReactNode[] = [];
  let listItems: ReactNode[] = [];
  let listType: "ul" | "ol" = "ul";
  let listKey = 0;
  let tableKey = 0;

  const flushList = () => {
    if (listItems.length > 0) {
      const Tag = listType;
      const cls = listType === "ul"
        ? "my-1 ml-4 list-disc space-y-0.5"
        : "my-1 ml-4 list-decimal space-y-0.5";
      result.push(
        <Tag key={`list-${listKey++}`} className={cls}>
          {listItems}
        </Tag>
      );
      listItems = [];
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    // Table: | ... | ... | followed by separator row
    if (
      isTableRow(line) &&
      i + 1 < lines.length &&
      isSeparatorRow(lines[i + 1])
    ) {
      flushList();
      const headerLine = line;
      const separatorLine = lines[i + 1];
      const bodyLines: string[] = [];
      let j = i + 2;
      while (j < lines.length && isTableRow(lines[j]) && !isSeparatorRow(lines[j])) {
        bodyLines.push(lines[j]);
        j++;
      }
      result.push(renderTable(headerLine, separatorLine, bodyLines, `table-${tableKey++}`));
      i = j - 1;
      continue;
    }

    // Heading: ### ...
    const headingMatch = line.match(/^(#{1,4})\s+(.+)/);
    if (headingMatch) {
      flushList();
      const level = headingMatch[1].length;
      const Tag = `h${Math.min(level + 1, 6)}` as keyof JSX.IntrinsicElements;
      result.push(
        <Tag key={`h-${i}`} className="font-semibold text-white mt-2 mb-1">
          {renderTokens(tokenizeInline(headingMatch[2]))}
        </Tag>
      );
      continue;
    }

    // Bullet list: - ... or * ...  (but not ** which is bold)
    const bulletMatch = line.match(/^[\s]*[-][\s]+(.+)/);
    const starBulletMatch =
      !bulletMatch && line.match(/^[\s]*[*][\s]+(.+)/) && !line.match(/^[\s]*[*]{2}/);
    const itemText = bulletMatch?.[1] || (starBulletMatch ? line.match(/^[\s]*[*][\s]+(.+)/)?.[1] : null);
    if (itemText) {
      if (listType !== "ul") flushList();
      listType = "ul";
      listItems.push(
        <li key={`li-${i}`}>{renderTokens(tokenizeInline(itemText))}</li>
      );
      continue;
    }

    // Numbered list: 1. ...
    const numberedMatch = line.match(/^[\s]*\d+\.\s+(.+)/);
    if (numberedMatch) {
      if (listType !== "ol") flushList();
      listType = "ol";
      listItems.push(
        <li key={`li-${i}`}>{renderTokens(tokenizeInline(numberedMatch[1]))}</li>
      );
      continue;
    }

    flushList();

    // Empty line
    if (line.trim() === "") {
      continue;
    }

    // Regular paragraph
    result.push(
      <p key={`p-${i}`} className="my-0.5">
        {renderTokens(tokenizeInline(line))}
      </p>
    );
  }

  flushList();
  return result;
}
