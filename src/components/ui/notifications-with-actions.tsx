import { useEffect, useRef, useState, type ReactNode } from "react"

/*
 * 21st.dev "Notifications with actions", adapted for Muscle Mites with no extra packages:
 * the Radix popover is a plain anchored panel (closes on Esc or a tap outside), the shadcn Card/Badge are classes,
 * lucide's icons are inlined below (lucide, ISC licence), and framer-motion's slide is a CSS transform.
 * Items come from the caller (open prompts); tapping a row opens it (onOpen); the slide-out keeps Archive,
 * relabelled "Hide" (onHide), and drops Delete, since a prompt only goes away once it is answered.
 */

export interface NotificationItem {
  id: string
  title: string
  description: string
  time: string
}

interface NotificationsWithActionsProps {
  items?: NotificationItem[]
  onOpen?: (id: string) => void
  onHide?: (id: string) => void
}

// lucide icons, 24px grid, 2px round strokes
const Lucide = ({ children, className = "h-4 w-4" }: { children: ReactNode; className?: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">{children}</svg>
)
const Bell = ({ className }: { className?: string }) => <Lucide className={className}><path d="M10.268 21a2 2 0 0 0 3.464 0" /><path d="M3.262 15.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326" /></Lucide>
const GripVertical = () => <Lucide>{[[9, 12], [9, 5], [9, 19], [15, 12], [15, 5], [15, 19]].map(([cx, cy]) => <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r="1" />)}</Lucide>
const Archive = () => <Lucide><rect width="20" height="5" x="2" y="3" rx="1" /><path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8" /><path d="M10 12h4" /></Lucide>
const ChevronRight = () => <Lucide><path d="m9 18 6-6-6-6" /></Lucide>

const ICON_BTN = "rounded-md p-1.5 text-muted hover:bg-white/50 dark:hover:bg-white/10"

export default function NotificationsWithActions({
  items = [],
  onOpen,
  onHide,
}: NotificationsWithActionsProps) {
  const [open, setOpen] = useState(false)
  const [activeId, setActiveId] = useState<string | null>(null)
  const ref = useRef<HTMLDivElement>(null)
  const close = () => { setOpen(false); setActiveId(null) }

  // Esc or a tap outside the bell and its panel closes it.
  useEffect(() => {
    if (!open) return
    const down = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) close() }
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") close() }
    document.addEventListener("pointerdown", down)
    document.addEventListener("keydown", key)
    return () => { document.removeEventListener("pointerdown", down); document.removeEventListener("keydown", key) }
  }, [open])

  return (
    // On phones the panel anchors to the header's right-hand group (the nearest positioned parent) so it stays on screen.
    <div ref={ref} className="min-[401px]:relative">
      <button
        type="button"
        data-testid="bell"
        data-bg-text
        aria-label={items.length ? `${items.length} need you. Open the list` : "Nothing needs you"}
        aria-expanded={open}
        aria-controls="bell-pop"
        className="hdr-counter relative max-[400px]:!px-0.5"
        onClick={() => (open ? close() : setOpen(true))}
      >
        <Bell className="h-5 w-5" />
        {items.length > 0 && (
          <span className="font-num absolute -top-1 -right-1 inline-flex items-center justify-center rounded-full bg-[#ff4d6d] px-1.5 text-xs font-medium whitespace-nowrap text-[#14102b]">
            {items.length}
          </span>
        )}
      </button>
      {open && (
        <div
          id="bell-pop"
          role="dialog"
          aria-label="Needs you"
          className="absolute top-full right-0 z-50 mt-2 w-80 max-w-[calc(100vw-1.5rem)] overflow-hidden rounded-[20px] border border-white/80 bg-[rgb(255_255_255/.82)] text-ink shadow-[0_14px_36px_-10px_rgba(20,16,43,.35)] backdrop-blur-2xl backdrop-saturate-[1.8] dark:border-white/15 dark:bg-[rgb(36_28_80/.82)]"
        >
          <div className="max-h-80 overflow-y-auto">
            {items.length === 0 ? (
              <div className="p-4 text-center text-sm text-muted">Nothing needs you</div>
            ) : (
              <ul className="divide-y divide-[#14102b]/10 dark:divide-white/12">
                {items.map((item) => {
                  const isActive = activeId === item.id
                  return (
                    <li key={item.id} className="flex items-center justify-between overflow-hidden p-3 transition hover:bg-white/40 dark:hover:bg-white/10">
                      {/* Left text slides aside while the actions show; tapping it opens the prompt */}
                      <button
                        type="button"
                        style={{ transform: `translateX(${isActive ? -40 : 0}px)` }}
                        className="min-w-0 flex-1 text-left transition-transform duration-200 ease-out"
                        onClick={() => { close(); onOpen?.(item.id) }}
                      >
                        <div className="mb-1 flex items-center justify-between gap-2">
                          <span className="text-sm font-semibold">{item.title}</span>
                          <span className="shrink-0 text-xs text-muted">{item.time}</span>
                        </div>
                        <p className="text-xs leading-relaxed text-muted">{item.description}</p>
                      </button>

                      {/* Right side controls */}
                      <div className="ml-2 flex items-center">
                        {isActive ? (
                          <div className="flex items-center space-x-1">
                            <button type="button" aria-label={`Hide ${item.title}`} title="Hide" className={ICON_BTN} onClick={() => { onHide?.(item.id); setActiveId(null) }}>
                              <Archive />
                            </button>
                            <button type="button" aria-label="Close actions" className={ICON_BTN} onClick={() => setActiveId(null)}>
                              <ChevronRight />
                            </button>
                          </div>
                        ) : (
                          <button type="button" aria-label={`Actions for ${item.title}`} className={ICON_BTN} onClick={() => setActiveId(item.id)}>
                            <GripVertical />
                          </button>
                        )}
                      </div>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
