import { memo, type RefObject, useLayoutEffect, useRef, useState } from "react";
import { Markdown } from "../../Markdown";
import { HtmlNotePreview } from "./HtmlNotePreview";
import { htmlNoteSource } from "./htmlNote";
import {
  buildReadingOutline,
  type ReadingHeading,
  ReadingOutline,
  type useReadingOutlineState,
} from "./ReadingOutline";

function readingScroller(element: HTMLElement) {
  for (
    let parent = element.parentElement;
    parent;
    parent = parent.parentElement
  ) {
    if (
      /^(auto|scroll)$/.test(getComputedStyle(parent).overflowY) &&
      parent.scrollHeight > parent.clientHeight
    )
      return parent;
  }
  return document.scrollingElement ?? document.documentElement;
}

export const DocumentReading = memo(function DocumentReading({
  text,
  title,
  active,
  readMode,
  position,
  outline,
  zh,
}: {
  text: string;
  title: string;
  active: boolean;
  readMode: boolean;
  position: RefObject<number | null>;
  outline: ReturnType<typeof useReadingOutlineState>;
  zh: boolean;
}) {
  const html = htmlNoteSource(text);
  const root = useRef<HTMLDivElement>(null);
  const [headings, setHeadings] = useState<ReadingHeading[]>([]);
  useLayoutEffect(() => {
    if (!readMode || !root.current) return;
    setHeadings(buildReadingOutline(root.current));
  }, [readMode, text]);
  useLayoutEffect(() => {
    if (!active || !root.current) return;
    const content = root.current.querySelector<HTMLElement>(".markdown");
    if (!content) return;
    const scroller = readingScroller(root.current);
    // The outline and surrounding toolbar may reflow when a tab is reactivated.
    // Keep the same text at the viewport edge after that layout has settled.
    if (position.current !== null)
      scroller.scrollTop +=
        content.getBoundingClientRect().top - position.current;
    const target = scroller === document.scrollingElement ? window : scroller;
    const remember = () => {
      position.current = content.getBoundingClientRect().top;
    };
    target.addEventListener("scroll", remember, { passive: true });
    return () => target.removeEventListener("scroll", remember);
  }, [active, position, headings]);

  function preserveParagraph(changeWidth: () => void) {
    const content = root.current?.querySelector<HTMLElement>(".markdown");
    if (!content) return changeWidth();
    const scroller = readingScroller(content);
    const edge =
      scroller === document.scrollingElement
        ? 0
        : scroller.getBoundingClientRect().top;
    const bounds = content.getBoundingClientRect();
    const block =
      bounds.top < edge
        ? document
            .elementFromPoint(bounds.left + bounds.width / 2, edge + 48)
            ?.closest("p,li,pre,table,h1,h2,h3,h4,h5,h6")
        : null;
    const before =
      block && content.contains(block)
        ? block.getBoundingClientRect().top
        : null;
    changeWidth();
    if (before !== null && block)
      scroller.scrollTop += block.getBoundingClientRect().top - before;
  }

  return (
    <div
      ref={root}
      className={"document-reading " + (readMode ? "" : "print-only")}
    >
      <h1 className="print-only">{title}</h1>
      {readMode && (headings.length > 1 || headings[0]?.children.length) ? (
        <ReadingOutline
          headings={headings}
          active={active}
          zh={zh}
          state={outline}
          preserveParagraph={preserveParagraph}
          text={text}
        />
      ) : null}
      {html === null ? (
        <Markdown text={text} />
      ) : (
        <HtmlNotePreview
          source={html}
          title={title || (zh ? "HTML 阅读预览" : "HTML reading preview")}
        />
      )}
    </div>
  );
});
