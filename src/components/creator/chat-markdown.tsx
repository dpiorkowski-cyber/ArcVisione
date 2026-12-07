"use client";

import { Check } from "lucide-react";
import { useTranslations } from "next-intl";
import { Fragment } from "react";
import { parseMarkdown, type Inline, type MdLine } from "@/lib/chat/markdown";
import type { Answer, ChoiceOption, ChoiceQuestion } from "@/lib/chat/options";
import { cn } from "@/lib/utils";

// Odpowiedź modelu jako markdown: zwykłe elementy React z drzewa `parseMarkdown`, tekst
// modelu nigdy nie jest interpretowany jako HTML. Z `choices` opcje A) B) C) pytań i tytuły
// propozycji numerowanych („**1. …**”) są do kliknięcia (ostatnia odpowiedź) albo tylko
// podświetlone (wybory ze starszej odpowiedzi).

export interface ChoicesView {
  questions: readonly ChoiceQuestion[];
  answers: ReadonlyMap<number, Answer>;
  readOnly: boolean;
  onToggle: (question: number, letter: string) => void;
  onOwn: (question: number, text: string) => void;
}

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

function PlainLine({ line }: { line: MdLine }) {
  return line.marker === null ? (
    <p className="whitespace-pre-wrap">
      <InlineNodes nodes={line.inline} />
    </p>
  ) : (
    <p className="flex gap-1.5 whitespace-pre-wrap">
      <span className="shrink-0 font-medium text-[#007063] dark:text-[#4fb3a6]">{line.marker}</span>
      <span className="min-w-0">
        <InlineNodes nodes={line.inline} />
      </span>
    </p>
  );
}

function OptionLine({
  line,
  option,
  question,
  choices,
}: {
  line: MdLine;
  option: ChoiceOption;
  question: ChoiceQuestion;
  choices: ChoicesView;
}) {
  const t = useTranslations("Session");
  const answer = choices.answers.get(question.number);
  const selected = answer?.letters.includes(option.letter) ?? false;
  const body = (
    <>
      <span
        aria-hidden
        className={cn(
          "mt-0.5 flex size-4 shrink-0 items-center justify-center rounded border",
          selected ? "border-[#007063] bg-[#007063] text-white" : "border-muted-foreground/50",
        )}
      >
        {selected && <Check className="size-3" />}
      </span>
      {line.marker !== null && (
        <span className="shrink-0 font-medium text-[#007063] dark:text-[#4fb3a6]">
          {line.marker}
        </span>
      )}
      <span className="min-w-0">
        <InlineNodes nodes={line.inline} />
      </span>
    </>
  );
  const rowClass = cn(
    "flex w-full gap-1.5 rounded-md px-1.5 py-1 text-left whitespace-pre-wrap",
    selected && "bg-[#007063]/10",
  );
  return (
    <div className="flex flex-col">
      {choices.readOnly ? (
        <p className={rowClass}>{body}</p>
      ) : (
        <button
          type="button"
          role="checkbox"
          aria-checked={selected}
          className={cn(rowClass, "hover:bg-[#007063]/5")}
          onClick={() => choices.onToggle(question.number, option.letter)}
        >
          {body}
        </button>
      )}
      {option.ownIdea &&
        selected &&
        (choices.readOnly ? (
          answer?.own && <p className="ml-8 text-xs text-muted-foreground">{answer.own}</p>
        ) : (
          <input
            type="text"
            aria-label={t("choicesOwnLabel", { number: question.number })}
            placeholder={t("choicesOwnPlaceholder")}
            value={answer?.own ?? ""}
            maxLength={500}
            className="mt-1 ml-8 h-8 rounded-md border border-input bg-background px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/50"
            onChange={(e) => choices.onOwn(question.number, e.target.value)}
          />
        ))}
    </div>
  );
}

export function ChatMarkdown({
  text,
  className,
  choices,
}: {
  text: string;
  className?: string;
  choices?: ChoicesView;
}) {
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
          case "lines": {
            return (
              <div key={i} className="flex flex-col gap-0.5">
                {block.lines.map((line, j) => {
                  // Blok może mieć kilka pytań: pytanie szukane po bloku i linii opcji.
                  const own = (p: { block: number; line: number }) => p.block === i && p.line === j;
                  const question = choices?.questions.find((q) => q.at.some(own));
                  const at = question ? question.at.findIndex(own) : -1;
                  return question && choices && at >= 0 ? (
                    <OptionLine
                      key={j}
                      line={line}
                      option={question.options[at]!}
                      question={question}
                      choices={choices}
                    />
                  ) : (
                    <PlainLine key={j} line={line} />
                  );
                })}
              </div>
            );
          }
        }
      })}
    </div>
  );
}
