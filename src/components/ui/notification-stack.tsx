"use client";

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";

/*
 * Notification Stack – notices stacked behind each other, in a single self-contained file.
 * Only the front card can be read; the others peek out below it. Dismissing the front card slides it away and
 * the next one moves up – one notice at a time.
 * The styles are injected below, so no extra files are needed.
 *
 * Muscle Mites changes to the 21st.dev original: a notice may carry a `body` (a form) in place of text + action;
 * the stack follows its `notices` prop (a notice that disappears, e.g. answered, slides away like a dismissed one;
 * new ones join the back); the close button is a visible "Dismiss" pill, bottom right; glass styling with the app's fonts.
 */

export type NoticePattern = "orbit" | "grid" | "rays";

export type Notice = {
  id: string;
  /** Small label in the pill, e.g. "Notice" */
  badge?: string;
  title: string;
  text?: string;
  /** Rendered under the title in place of text + action */
  body?: ReactNode;
  action?: {
    label: string;
    href?: string;
    onClick?: () => void;
    external?: boolean;
  };
  /** Line art in the top-right corner */
  pattern?: NoticePattern;
};

export type NotificationStackProps = {
  notices: Notice[];
  /** Called after a notice was dismissed */
  onDismiss?: (notice: Notice) => void;
  className?: string;
};

const PEEK = 12; // how far each card behind peeks out below the one in front, in px
const LEAVE_MS = 320;

export function NotificationStack({
  notices,
  onDismiss,
  className,
}: NotificationStackProps) {
  const [items, setItems] = useState(notices);
  const [leaving, setLeaving] = useState<Set<string>>(new Set());
  const [heights, setHeights] = useState<Record<string, number>>({});
  const refs = useRef(new Map<string, HTMLElement>());

  const leave = (id: string) => {
    setLeaving((s) => new Set(s).add(id));
    window.setTimeout(() => {
      setItems((list) => list.filter((n) => n.id !== id));
      setLeaving((s) => {
        const next = new Set(s);
        next.delete(id);
        return next;
      });
    }, LEAVE_MS);
  };

  // Follow the prop: fresh content for notices still here, new ones at the back, missing ones slide away.
  useEffect(() => {
    const byId = new Map(notices.map((n) => [n.id, n]));
    setItems((list) => {
      const known = new Set(list.map((n) => n.id));
      return [...list.map((n) => byId.get(n.id) ?? n), ...notices.filter((n) => !known.has(n.id))];
    });
    items.forEach((n) => { if (!byId.has(n.id) && !leaving.has(n.id)) leave(n.id); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [notices]);

  const visible = items.filter((n) => !leaving.has(n.id));
  const behind = Math.min(visible.length - 1, 2);

  // The front card's height sets the height of the stack
  useLayoutEffect(() => {
    const measure = () => {
      const next: Record<string, number> = {};
      refs.current.forEach((el, id) => (next[id] = el.scrollHeight));
      setHeights(next);
    };
    measure();
    const ro = new ResizeObserver(measure);
    refs.current.forEach((el) => ro.observe(el));
    return () => ro.disconnect();
  }, [items]);

  const dismiss = (notice: Notice) => {
    leave(notice.id);
    onDismiss?.(notice);
  };

  const front = visible[0] ? (heights[visible[0].id] ?? 0) : 0;

  return (
    <>
      <style href="ui-notification-stack" precedence="default">
        {css}
      </style>
      <section
        className={["ui-ns", className].filter(Boolean).join(" ")}
        aria-label="Notifications"
        style={{ height: visible.length ? front + behind * PEEK : 0 }}
      >
        {items.map((notice) => {
          const i = visible.findIndex((n) => n.id === notice.id);
          const gone = i === -1;
          const depth = Math.max(0, i);
          const isBehind = !gone && depth > 0;
          // Cards behind take the front card's height (forms differ a lot in height), a little lower and smaller each
          const y = gone || depth === 0 ? 0 : Math.min(depth, 2) * PEEK;
          const scale = gone ? 1 : 1 - Math.min(depth, 2) * 0.05;
          return (
            <article
              key={notice.id}
              ref={(el) => {
                if (el) refs.current.set(notice.id, el);
                else refs.current.delete(notice.id);
              }}
              className="ui-ns__card"
              data-depth={gone ? undefined : depth}
              data-leaving={gone || undefined}
              aria-labelledby={`${notice.id}-title`}
              aria-hidden={isBehind || undefined}
              inert={isBehind || gone}
              style={{
                zIndex: gone ? 10 : 10 - depth,
                transform: gone
                  ? undefined
                  : `translateY(${y}px) scale(${scale})`,
                opacity: depth > 2 ? 0 : undefined,
                height: isBehind && front ? front : undefined,
              }}
            >
              <Pattern kind={notice.pattern ?? "orbit"} />
              <div className="ui-ns__body">
                {notice.badge && <span className="ui-ns__badge">{notice.badge}</span>}
                <h3 id={`${notice.id}-title`} className="ui-ns__title">
                  {notice.title}
                </h3>
                {notice.body ? <div className="ui-ns__content">{notice.body}</div> : notice.text && <p className="ui-ns__text">{notice.text}</p>}
                {!notice.body && notice.action &&
                  (notice.action.href ? (
                    <a
                      className="ui-ns__btn"
                      href={notice.action.href}
                      onClick={notice.action.onClick}
                      {...(notice.action.external
                        ? { target: "_blank", rel: "noreferrer" }
                        : {})}
                    >
                      {notice.action.label}
                      {notice.action.external && <ArrowIcon />}
                    </a>
                  ) : (
                    <button
                      type="button"
                      className="ui-ns__btn"
                      onClick={notice.action.onClick}
                    >
                      {notice.action.label}
                    </button>
                  ))}
                {/* Bottom right, level with the prompt's own button row */}
                <button
                  type="button"
                  className="ui-ns__close"
                  aria-label={`Dismiss ${notice.title}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    dismiss(notice);
                  }}
                >
                  Dismiss <CloseIcon />
                </button>
              </div>
            </article>
          );
        })}
      </section>
    </>
  );
}

/** Quiet line art for the top-right corner – fades out towards the text */
function Pattern({ kind }: { kind: NoticePattern }) {
  return (
    <svg
      className="ui-ns__pattern"
      viewBox="0 0 220 160"
      fill="none"
      aria-hidden="true"
    >
      {kind === "orbit" && (
        <>
          <circle cx="190" cy="10" r="46" />
          <circle cx="190" cy="10" r="86" />
          <circle cx="190" cy="10" r="128" />
          <path d="M60 160 220 0M0 58h220M150 0v160" />
          <circle cx="150" cy="58" r="3.5" className="ui-ns__dot" />
        </>
      )}
      {kind === "grid" && (
        <>
          {[30, 60, 90, 120, 150, 180, 210].map((x) => (
            <path key={`x${x}`} d={`M${x} 0v160`} />
          ))}
          {[20, 50, 80, 110, 140].map((y) => (
            <path key={`y${y}`} d={`M0 ${y}h220`} />
          ))}
          <rect x="150" y="50" width="30" height="30" className="ui-ns__fill" />
          <circle cx="180" cy="50" r="3.5" className="ui-ns__dot" />
        </>
      )}
      {kind === "rays" && (
        <>
          {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
            <path
              key={i}
              d={`M210 6 L${210 - Math.cos((i * Math.PI) / 16) * 230} ${6 + Math.sin((i * Math.PI) / 16) * 230}`}
            />
          ))}
          <path d="M120 6a90 90 0 0 0 90 90" />
          <circle cx="146" cy="70" r="3.5" className="ui-ns__dot" />
        </>
      )}
    </svg>
  );
}

const CloseIcon = () => (
  <svg
    viewBox="0 0 16 16"
    width="14"
    height="14"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    aria-hidden="true"
  >
    <path d="m4 4 8 8M12 4l-8 8" />
  </svg>
);

const ArrowIcon = () => (
  <svg
    viewBox="0 0 16 16"
    width="14"
    height="14"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.4"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M5 11 11 5M6 5h5v5" />
  </svg>
);

/* ---------- Styles (Muscle Mites glass + pixel) ---------- */

const css = /* css */ `
.ui-ns {
  --ui-ns-card: rgba(255, 255, 255, 0.86);
  --ui-ns-line: rgba(255, 255, 255, 0.9);
  --ui-ns-ink: #14102b;
  --ui-ns-muted: #48445e;
  --ui-ns-art: rgba(20, 16, 43, 0.09);
  --ui-ns-accent: #14102b;
  --ui-ns-ease: cubic-bezier(0.22, 1, 0.36, 1);
  position: relative;
  box-sizing: border-box;
  width: 100%;
  max-width: 420px;
  color: var(--ui-ns-ink);
  transition: height 460ms var(--ui-ns-ease);
}
.ui-ns *, .ui-ns *::before, .ui-ns *::after { box-sizing: border-box; }

.ui-ns__card {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  overflow: hidden;
  background: var(--ui-ns-card);
  -webkit-backdrop-filter: blur(24px) saturate(1.8);
  backdrop-filter: blur(24px) saturate(1.8);
  border: 1px solid var(--ui-ns-line);
  border-radius: 28px;
  box-shadow: 0 20px 50px rgba(20, 16, 43, 0.3), inset 0 1px 0 #fff;
  transform-origin: 50% 100%;
  transition:
    transform 460ms var(--ui-ns-ease),
    opacity 300ms ease,
    box-shadow 300ms ease;
}
/* Cards behind show only their edge */
.ui-ns__card > * { transition: opacity 260ms ease; }
.ui-ns__card:not([data-depth="0"]) > * { opacity: 0; }
.ui-ns__card[data-leaving] {
  opacity: 0;
  transform: translateX(40px) scale(0.98) !important;
  transition: transform 320ms var(--ui-ns-ease), opacity 240ms ease;
}

.ui-ns__pattern {
  position: absolute;
  top: 0;
  right: 0;
  width: 220px;
  height: 160px;
  stroke: var(--ui-ns-art);
  stroke-width: 1;
  pointer-events: none;
  /* Only the top-right corner, fading out towards the text */
  -webkit-mask-image: radial-gradient(120% 110% at 100% 0%, #000 20%, transparent 70%);
  mask-image: radial-gradient(120% 110% at 100% 0%, #000 20%, transparent 70%);
}
.ui-ns__dot { fill: #b8f06a; stroke: none; }
.ui-ns__fill { fill: rgba(184, 240, 106, 0.35); }

.ui-ns__body {
  position: relative;
  max-height: min(70dvh, 560px);
  overflow-y: auto;
  padding: 16px 18px 18px;
}
.ui-ns__badge {
  display: inline-block;
  margin-bottom: 10px;
  padding: 2px 10px;
  border-radius: 999px;
  background: #b8f06a;
  box-shadow: inset 0 -2px 0 #7fc42e;
  font-size: 11px;
  font-weight: 600;
  line-height: 18px;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: #14102b;
}
.ui-ns__close {
  position: absolute;
  right: 18px;
  bottom: 18px;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 32px;
  padding: 0 12px;
  border: 1px solid rgba(20, 16, 43, 0.14);
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.6);
  font: inherit;
  font-size: 13px;
  font-weight: 600;
  color: var(--ui-ns-ink);
  transition: background-color 140ms ease;
}
.ui-ns__close:hover { background: #fff; }
.ui-ns__title {
  margin: 0;
  font-family: var(--font-sans);
  font-size: 17px;
  font-weight: 600;
  line-height: 1.3;
}
.ui-ns__content { margin-top: 10px; }
.ui-ns__content .field { background: #fff; box-shadow: inset 0 0 0 1px rgba(20, 16, 43, 0.18); }
:where(.dark, [data-theme="dark"]) .ui-ns__content .field { background: rgba(255, 255, 255, 0.08); box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.2); }
.ui-ns__text {
  margin: 6px 0 0;
  max-width: 34ch;
  font-size: 14px;
  line-height: 21px;
  color: var(--ui-ns-muted);
}
.ui-ns__btn {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  height: 36px;
  margin-top: 16px;
  padding: 0 14px;
  border: 0;
  border-radius: 999px;
  background: #b8f06a;
  box-shadow: inset 0 -3px 0 #7fc42e;
  font: inherit;
  font-size: 14px;
  font-weight: 600;
  color: #14102b;
  text-decoration: none;
  transition: transform 160ms ease;
}
.ui-ns__btn:active { transform: translateY(1px); }
.ui-ns button:focus-visible,
.ui-ns a:focus-visible { outline: 3px solid var(--ui-ns-accent); outline-offset: 2px; }

@media (prefers-reduced-motion: reduce) {
  .ui-ns, .ui-ns__card, .ui-ns__card > * { transition: none; }
}

/* Dark mode: follows a .dark class or data-theme="dark" on any ancestor, e.g. <html> */
:where(.dark, [data-theme="dark"]) .ui-ns {
  --ui-ns-card: rgba(36, 28, 80, 0.86);
  --ui-ns-line: rgba(255, 255, 255, 0.14);
  --ui-ns-ink: #f4f2ff;
  --ui-ns-muted: #d4d0ea;
  --ui-ns-art: rgba(255, 255, 255, 0.08);
  --ui-ns-accent: #f4f2ff;
}
:where(.dark, [data-theme="dark"]) .ui-ns__card {
  box-shadow: 0 20px 50px rgba(0, 0, 0, 0.45), inset 0 1px 0 rgba(255, 255, 255, 0.12);
}
:where(.dark, [data-theme="dark"]) .ui-ns__close { background: rgba(255, 255, 255, 0.08); border-color: rgba(255, 255, 255, 0.16); }
:where(.dark, [data-theme="dark"]) .ui-ns__close:hover { background: rgba(255, 255, 255, 0.16); }
`;

export default NotificationStack;
