"use client";

import type { Components } from "react-markdown";
import ReactMarkdown from "react-markdown";
import rehypeSanitize from "rehype-sanitize";
import remarkGfm from "remark-gfm";
import { stabilizeMarkdown } from "../../lib/markdown";

const SAFE_LINK = /^(https?:|mailto:)/i;

function linkHref(href: string | undefined): string | undefined {
  if (!href) return undefined;
  if (href.startsWith("/") || href.startsWith("#") || SAFE_LINK.test(href)) return href;
  return undefined;
}

const components: Components = {
  h1: ({ children }) => <h2 className="mb-2 mt-3 text-[15px] font-semibold tracking-tight text-ink first:mt-0">{children}</h2>,
  h2: ({ children }) => <h3 className="mb-2 mt-3 text-[15px] font-semibold tracking-tight text-ink first:mt-0">{children}</h3>,
  h3: ({ children }) => <h4 className="mb-1.5 mt-3 text-[15px] font-medium text-ink first:mt-0">{children}</h4>,
  h4: ({ children }) => <h5 className="mb-1.5 mt-3 text-[14px] font-medium text-ink first:mt-0">{children}</h5>,
  h5: ({ children }) => <h6 className="mb-1 mt-2 text-[14px] font-medium text-zinc-200 first:mt-0">{children}</h6>,
  h6: ({ children }) => <p className="mb-1 mt-2 text-[13px] font-medium uppercase tracking-wide text-muted first:mt-0">{children}</p>,
  p: ({ children }) => <p className="my-2 text-[15px] leading-7 text-zinc-100 first:mt-0 last:mb-0">{children}</p>,
  ul: ({ children }) => <ul className="my-2 list-disc space-y-1 pl-5 text-[15px] leading-7 text-zinc-100">{children}</ul>,
  ol: ({ children }) => <ol className="my-2 list-decimal space-y-1 pl-5 text-[15px] leading-7 text-zinc-100">{children}</ol>,
  li: ({ children }) => <li className="pl-1">{children}</li>,
  strong: ({ children }) => <strong className="font-semibold text-white">{children}</strong>,
  em: ({ children }) => <em className="italic text-zinc-100">{children}</em>,
  blockquote: ({ children }) => (
    <blockquote className="my-3 border-l-2 border-accent/70 pl-3 text-zinc-300 [&_p]:text-zinc-300">{children}</blockquote>
  ),
  a: ({ href, children }) => {
    const safe = linkHref(href);
    if (!safe) return <span>{children}</span>;
    return (
      <a href={safe} target="_blank" rel="noopener noreferrer" className="text-accent underline decoration-accent/40 underline-offset-2 hover:decoration-accent">
        {children}
      </a>
    );
  },
  code: ({ className, children }) => {
    const block = Boolean(className) || String(children).includes("\n");
    if (block) return <code className={`font-mono text-[13px] text-zinc-100 ${className ?? ""}`}>{children}</code>;
    return <code className="rounded-md bg-white/[0.08] px-1.5 py-0.5 font-mono text-[13px] text-accent">{children}</code>;
  },
  pre: ({ children }) => (
    <pre className="my-3 overflow-x-auto rounded-xl border border-white/10 bg-black/40 px-3 py-3 text-[13px] leading-6">{children}</pre>
  ),
  table: ({ children }) => (
    <div className="my-3 overflow-x-auto rounded-xl border border-white/10">
      <table className="w-full min-w-[28rem] border-collapse text-left text-[13px]">{children}</table>
    </div>
  ),
  thead: ({ children }) => <thead className="border-b border-white/10 text-[11px] uppercase tracking-[0.12em] text-muted">{children}</thead>,
  th: ({ children }) => <th className="px-3 py-2 font-medium">{children}</th>,
  td: ({ children }) => <td className="border-t border-white/10 px-3 py-2 align-top text-zinc-200">{children}</td>,
  hr: () => <hr className="my-4 border-white/10" />,
  img: ({ alt }) => (alt ? <span className="text-muted">{alt}</span> : null),
};

export function MarkdownMessage({ text, streaming }: { text: string; streaming?: boolean }) {
  const source = streaming ? stabilizeMarkdown(text) : text;
  return (
    <div className={streaming ? "stream-caret" : undefined}>
      <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeSanitize]} skipHtml components={components}>
        {source}
      </ReactMarkdown>
    </div>
  );
}
