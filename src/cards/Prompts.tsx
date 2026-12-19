// "Needs you": open prompts pop up as a stack of cards (dismiss one, the next moves up), and a bell in the
// header lists them so a dismissed one can be reopened. Dismissed and hidden ids are remembered on the device.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { NotificationStack, type Notice, type NoticePattern } from '@/components/ui/notification-stack';
import NotificationsWithActions from '@/components/ui/notifications-with-actions';
import { fmt } from '@/lib/fmt';
import { NewExercise, Setup, Stall } from './Next';
import { inBell, promptLine, promptTitle, prune, unseen } from './prompts.logic';
import type { Ctx } from './ctx';
import type { Prompt } from '@/lib/types';

const SEEN = 'ld.prompts.seen', HIDDEN = 'ld.prompts.hidden';
const load = (k: string): string[] => { try { const v = JSON.parse(localStorage.getItem(k) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
const PATTERN: Record<Prompt['kind'], NoticePattern> = { stall: 'rays', new_exercise: 'grid', range_setup: 'orbit' };

export type Inbox = ReturnType<typeof useInbox>;

/** `auto`: pop up unseen prompts now (Home, with no other pop-up showing). */
export function useInbox(ctx: Ctx | null, auto: boolean) {
  const open = useMemo(() => (ctx?.state.sync?.firstSyncAt ? ctx.state.prompts || [] : []), [ctx?.state]);
  const [seen, setSeen] = useState(() => load(SEEN)), [hidden, setHidden] = useState(() => load(HIDDEN));
  const [shown, setShown] = useState<string[]>([]);
  const save = (k: string, set: (v: string[]) => void) => (v: string[]) => { set(v); localStorage.setItem(k, JSON.stringify(v)); };
  const saveSeen = useCallback(save(SEEN, setSeen), []), saveHidden = useCallback(save(HIDDEN, setHidden), []);

  // Forget answered prompts (only once the list is loaded, so a sync in progress doesn't wipe them).
  useEffect(() => {
    if (!ctx?.state.sync?.firstSyncAt) return;
    if (prune(seen, open).length !== seen.length) saveSeen(prune(seen, open));
    if (prune(hidden, open).length !== hidden.length) saveHidden(prune(hidden, open));
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const fresh = unseen(open, seen).filter((id) => !shown.includes(id));
    if (auto && fresh.length) setShown((s) => [...s, ...fresh]);
  }, [auto, open, seen]); // eslint-disable-line react-hooks/exhaustive-deps

  return {
    open,
    shown: open.filter((p) => shown.includes(p.id)),
    bell: inBell(open, hidden),
    /** Bring one (or all open ones) back as pop-ups. */
    show: (id?: string) => setShown(id ? [id] : open.map((p) => p.id)),
    dismiss: (id: string) => {
      if (!seen.includes(id)) saveSeen([...seen, id]);
      window.setTimeout(() => setShown((s) => s.filter((x) => x !== id)), 340); // after the slide-away
    },
    hide: (id: string) => { if (!hidden.includes(id)) saveHidden([...hidden, id]); },
  };
}

/** The pop-up: a dimmed layer with the stack of open prompts, front one answerable. */
export function PromptStack({ ctx, inbox }: { ctx: Ctx; inbox: Inbox }) {
  const notices: Notice[] = inbox.shown.map((p) => ({
    id: p.id,
    title: promptTitle(p, ctx.state.routines),
    pattern: PATTERN[p.kind],
    body: p.kind === 'stall' ? <Stall p={p} ctx={ctx} bare /> : p.kind === 'new_exercise' ? <NewExercise p={p} ctx={ctx} bare /> : <Setup p={p} ctx={ctx} bare />,
  }));
  if (!notices.length) return null;
  return (
    <div data-testid="prompt-stack" className="fixed inset-0 z-40 flex items-start justify-center bg-[#14102b]/25 px-3 pt-[max(5rem,12dvh)] backdrop-blur-[2px]">
      <NotificationStack notices={notices} onDismiss={(n) => inbox.dismiss(n.id)} />
    </div>
  );
}

/** The header bell: open prompts not hidden; a row reopens its pop-up. */
export function PromptBell({ ctx, inbox }: { ctx: Ctx; inbox: Inbox }) {
  const items = inbox.bell.map((p) => ({ id: p.id, title: promptTitle(p, ctx.state.routines), description: promptLine(p), time: fmt.rel(new Date(p.created_at)) }));
  return <NotificationsWithActions items={items} onOpen={inbox.show} onHide={inbox.hide} />;
}
