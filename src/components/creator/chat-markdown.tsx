import { Fragment } from "react";
import { parseMarkdown, type Inline } from "@/lib/chat/markdown";
import { cn } from "@/lib/utils";

// Odpowiedź modelu jako markdown: zwykłe elementy React z drzewa `parseMarkdown`, tekst
// modelu nigdy nie jest interpretowany jako HTML.

function InlineNodes({ nodes }: { nodes: readonly Inline[] }) {
  return nodes.map((node, i) => {
    switch (node.type) {
      case "text":
        return <Fragment key={i}>{node.text}</Fragment>;
      case "code":
        return (
          <code key={i} className="rounded bg-muted px-1 font-mono text-[0.85em]">
            {node.text}
          </code>
        );
      case "strong":
        return (
          <strong key={i} className="font-semibold">
            <InlineNodes nodes={node.children} />
          </strong>
        );
      case "em":
        return (
          <em key={i}>
            <InlineNodes nodes={node.children} />
          </em>
        );
    }
  });
}

export function ChatMarkdown({ text, className }: { text: string; className?: string }) {
  const blocks = parseMarkdown(text);
  return (
    <div className={cn("flex flex-col gap-3 break-words", className)}>
      {blocks.map((block, i) => {
        switch (block.type) {
          case "heading":
            return (
              <h4 key={i} className={cn("font-semibold", block.level <= 2 && "text-base")}>
                <InlineNodes nodes={block.inline} />
              </h4>
            );
          case "hr":
            return <hr key={i} className="border-border" />;
          case "code":
            return (
              <pre
                key={i}
                className="rounded-lg bg-muted px-3 py-2 font-mono text-xs leading-relaxed break-words whitespace-pre-wrap"
              >
                {block.text}
              </pre>
            );
          case "lines":
            return (
              <div key={i} className="flex flex-col gap-0.5">
                {block.lines.map((line, j) =>
                  line.marker === null ? (
                    <p key={j} className="whitespace-pre-wrap">
                      <InlineNodes nodes={line.inline} />
                    </p>
                  ) : (
                    <p key={j} className="flex gap-1.5 whitespace-pre-wrap">
                      <span className="shrink-0 font-medium text-[#007063] dark:text-[#4fb3a6]">
                        {line.marker}
                      </span>
                      <span className="min-w-0">
                        <InlineNodes nodes={line.inline} />
                      </span>
                    </p>
                  ),
                )}
              </div>
            );
        }
      })}
    </div>
  );
}
