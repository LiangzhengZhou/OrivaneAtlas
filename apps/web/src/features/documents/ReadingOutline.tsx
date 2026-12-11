import { ChevronDown, ChevronRight, ListTree, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Button, IconButton } from "../../components/ui/Button";
import { Dialog } from "../../components/ui/Surfaces";

export interface ReadingHeading {
  index: number;
  level: number;
  title: string;
  element: HTMLElement;
  children: ReadingHeading[];
}

export function buildReadingOutline(root: HTMLElement) {
  const headings: ReadingHeading[] = [];
  const parents: ReadingHeading[] = [];
  for (const [index, element] of root
    .querySelectorAll<HTMLElement>(".markdown :is(h1,h2,h3,h4,h5,h6)")
    .entries()) {
    const title = element.textContent?.trim();
    if (!title) continue;
    const level = Number(element.tagName.slice(1));
    while (parents.length && parents[parents.length - 1]!.level >= level)
      parents.pop();
    const node = { index, element, level, title, children: [] };
    (parents.at(-1)?.children ?? headings).push(node);
    parents.push(node);
  }
  return headings;
}

const compactQuery = "(max-width: 900px)";

const initialOutline = {
  text: "",
  open: false,
  toggles: new Set<number>(),
  selected: -1,
};
export function useReadingOutlineState() {
  return useState(initialOutline);
}

export function ReadingOutline({
  headings,
  state,
  preserveParagraph,
  text,
  active,
  zh,
}: {
  headings: ReadingHeading[];
  state: ReturnType<typeof useReadingOutlineState>;
  preserveParagraph: (changeWidth: () => void) => void;
  text: string;
  active: boolean;
  zh: boolean;
}) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const [saved, setOutline] = state;
  const snapshot = saved.text === text ? saved : initialOutline;
  const { open, toggles, selected } = snapshot;
  const updateOutline = (changes: Partial<typeof initialOutline>) =>
    setOutline({ ...snapshot, text, ...changes });
  const [compact, setCompact] = useState(
    () => matchMedia(compactQuery).matches,
  );
  useEffect(() => {
    const query = matchMedia(compactQuery);
    const update = () => setCompact(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  const label = zh ? "目录" : "Contents";
  function setPanelOpen(open: boolean) {
    const change = () => flushSync(() => updateOutline({ open }));
    if (compact) change();
    else preserveParagraph(change);
  }
  function close() {
    setPanelOpen(false);
    trigger.current?.focus({ preventScroll: true });
  }
  function jump(heading: ReadingHeading) {
    if (!heading.element.isConnected) return;
    flushSync(() => updateOutline({ selected: heading.index, open: !compact }));
    heading.element.tabIndex = -1;
    heading.element.focus({ preventScroll: true });
    heading.element.scrollIntoView({ block: "start", behavior: "instant" });
  }
  function branch(nodes: ReadingHeading[]) {
    return (
      <ul>
        {nodes.map((node) => {
          // A single document-title heading should expose its chapters immediately.
          const expanded =
            (headings.length === 1 && headings[0] === node) !==
            toggles.has(node.index);
          return (
            <li key={node.index}>
              <div className="outline-row">
                {node.children.length > 0 && (
                  <IconButton
                    label={
                      (expanded
                        ? zh
                          ? "折叠"
                          : "Collapse"
                        : zh
                          ? "展开"
                          : "Expand") +
                      " " +
                      node.title
                    }
                    aria-expanded={expanded}
                    onClick={() => {
                      const next = new Set(toggles);
                      if (next.has(node.index)) next.delete(node.index);
                      else next.add(node.index);
                      updateOutline({ toggles: next });
                    }}
                  >
                    {expanded ? (
                      <ChevronDown size={16} />
                    ) : (
                      <ChevronRight size={16} />
                    )}
                  </IconButton>
                )}
                <button
                  type="button"
                  className="outline-heading"
                  aria-current={
                    selected === node.index ? "location" : undefined
                  }
                  onClick={() => jump(node)}
                >
                  {node.title}
                </button>
              </div>
              {node.children.length > 0 && expanded && branch(node.children)}
            </li>
          );
        })}
      </ul>
    );
  }
  const panel = (
    <>
      <header>
        <h2 id={id}>{label}</h2>
        <IconButton
          ref={closeButton}
          label={zh ? "关闭目录" : "Close contents"}
          onClick={close}
        >
          <X size={18} />
        </IconButton>
      </header>
      <nav aria-labelledby={id}>{branch(headings)}</nav>
    </>
  );
  return (
    <div className="document-outline no-print">
      <Button
        ref={trigger}
        className="outline-trigger"
        aria-expanded={open}
        aria-haspopup={compact ? "dialog" : undefined}
        onClick={() => {
          setPanelOpen(!open);
          if (!compact && !open)
            closeButton.current?.focus({ preventScroll: true });
        }}
      >
        <ListTree size={18} aria-hidden="true" />
        {label}
      </Button>
      {open &&
        active &&
        (compact ? (
          <Dialog
            className="outline-sheet"
            aria-labelledby={id}
            onRequestClose={close}
          >
            {panel}
          </Dialog>
        ) : (
          <aside
            className="outline-dock"
            aria-labelledby={id}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.preventDefault();
                close();
              }
            }}
          >
            {panel}
          </aside>
        ))}
    </div>
  );
}
