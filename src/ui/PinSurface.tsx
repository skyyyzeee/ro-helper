import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { elapsed } from './pinCards';
import type { PinBridge, ShownToast } from '../platform/tauri';
import type { PinArea, PinCard, PinGroup, PinLook } from '../platform/types';
import { applyAppearance, isTheme, DEFAULT_THEME } from './appearance';
import { ChevronLeftIcon, ChevronRightIcon, CloseIcon, CompactIcon, DownloadIcon, GripIcon, PagesIcon, PinIcon, ResizeIcon, StarIcon } from './icons';
import { AUTO_PIN_HEIGHT, CARD_WIDTH, MIN_HEIGHT, compactGroup, detachCard, dropSide, joinGroups, keepOnScreen, moveGroup, pageGroup, pageOf, resizeGroup, turnPage, unpinCard, unpinGroup, type DropSide } from './pinLayout';

/**
 * What a card pinned over the game shows: an article's part, or the calculator's total. Compact, only the
 * heading, the punishment and the warning: the text is for when there is room.
 */
function PinCardBody({ card, compact, onCopy }: { card: PinCard; compact: boolean; onCopy?: (text: string) => void }) {
  if (card.kind === 'timer') return <Timer card={card} />;
  return (
    <>
      {card.kind === 'calculator' ? (
        <div className="pin__big">
          <span>{card.heading}</span>
          {card.stars ? (
            <span className="stars" role="img" aria-label={`Звёзд розыска: ${card.stars}`}>
              {Array.from({ length: card.stars }, (_, i) => (
                <StarIcon key={i} size={15} />
              ))}
            </span>
          ) : null}
        </div>
      ) : (
        <div className={card.kind === 'ai' ? 'pin__title pin__title--ai' : 'pin__title'}>{card.heading}</div>
      )}
      {card.punishment?.map((line) => (
        <div key={line.who ?? 'all'} className="pin__accent">
          {line.who && <span className="pin__who">{line.who}: </span>}
          {line.text}
        </div>
      ))}
      {card.penalty && <div className="pin__penalty">{card.penalty}</div>}
      {!compact && card.extra?.map((extra) => (
        <div key={extra} className="pin__extra">
          + {extra}
        </div>
      ))}
      {!compact && card.lines.map((line) => (
        <div key={line} className={card.kind === 'calculator' ? 'pin__line pin__line--strong' : 'pin__line'}>
          {line}
        </div>
      ))}
      {card.warning && <div className="pin__warn">{card.warning}</div>}
      {card.actions && <Phrases actions={card.actions} compact={compact} onCopy={onCopy} />}
    </>
  );
}

/**
 * The phrases for the chat: pressed, one goes to the clipboard and says so for a moment. The player pastes it
 * into the game's chat themselves — nothing here types into the game.
 */
function Phrases({ actions, compact, onCopy }: { actions: NonNullable<PinCard['actions']>; compact: boolean; onCopy?: (text: string) => void }) {
  const [copied, setCopied] = useState<number | null>(null);
  useEffect(() => {
    if (copied === null) return;
    const timer = setTimeout(() => setCopied(null), 1400);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <div className={compact ? 'pin__phrases pin__phrases--compact' : 'pin__phrases'} role="group" aria-label="Заготовки для чата">
      {actions.map((action, index) => (
        <button
          key={`${index} ${action.label}`}
          className={copied === index ? 'pin__phrase pin__phrase--copied' : 'pin__phrase'}
          type="button"
          title={action.text}
          disabled={!onCopy}
          onClick={() => {
            onCopy?.(action.text);
            setCopied(index);
          }}
        >
          <span className="pin__phrase-n">{index + 1}</span>
          <span className="pin__phrase-t">{copied === index ? 'Скопировано — Ctrl+V в чат' : action.label}</span>
        </button>
      ))}
    </div>
  );
}

/** The detention timer: how long since it was started, ticking; stopped, the time it came to. */
function Timer({ card }: { card: PinCard }) {
  const [now, setNow] = useState(() => Date.now());
  const running = card.since !== undefined && card.stopped === undefined;
  useEffect(() => {
    if (!running) return;
    setNow(Date.now());
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, [running, card.since]);
  const from = card.since ?? now;
  const started = new Intl.DateTimeFormat('ru-RU', { timeZone: 'Europe/Moscow', hour: '2-digit', minute: '2-digit' }).format(from);
  return (
    <>
      <div className="pin__big" role="timer" aria-label="Время задержания">
        <span>{elapsed((card.stopped ?? now) - from)}</span>
      </div>
      <div className="pin__line">
        {card.heading} · с {started} МСК{running ? '' : ' · остановлен'}
      </div>
    </>
  );
}

/**
 * What the mouse is doing to a block: moving it — with the block it would join under the mouse — or
 * dragging its corner to a new size.
 */
interface Drag {
  id: string;
  mode: 'move' | 'resize';
  /** Moving: how far into the block the mouse took it. Resizing: where the corner started, and the size then. */
  dx: number;
  dy: number;
  from?: { width: number; height: number };
  /** The block the cards would join, and the edge of it they are over. */
  over?: { id: string; side: DropSide };
}

export interface PinSurfaceProps {
  groups: PinGroup[];
  /**
   * The overlay is open: the blocks are outlined and can be resized, made compact and paged. Moved, joined and
   * closed they can be always — over the game too, with the cursor the game gives on «ё» (issue #22).
   */
  live: boolean;
  onChange: (groups: PinGroup[]) => void;
  /** «Очистить» on the calculator's card: the calculator is emptied, and its card goes (issue #23). */
  onClearCalculator?: () => void;
  /** A phrase pressed on the phrases' card: into the clipboard (issue #40). */
  onCopy?: (text: string) => void;
  /** Where the blocks are now, in physical pixels, for the window that lets the mouse through elsewhere. */
  onAreas?: (areas: PinArea[]) => void;
  /** A notice at the top right — a new version is out — and what to do when it has gone. */
  toast?: ShownToast | null;
  onToastEnd?: () => void;
}

/** How long a notice stays before it goes, and how long it takes to go. */
export const TOAST_MS = 5000;
const TOAST_LEAVE_MS = 240;
/** The key the notice's element is kept under among the blocks. */
const TOAST_KEY = 'toast::notice';

/** Room around a block for the outline shown while the overlay is open. */
const PAD = 4;

/**
 * Where an element is on screen, and where it will rest once its sliding in or out is over: both together.
 * The window shows only what lies in these areas, so a notice measured mid-slide would be cut off at its rest.
 */
function withoutMotion(element: HTMLElement): { left: number; top: number; width: number; height: number } {
  const rect = element.getBoundingClientRect();
  const transform = getComputedStyle(element).transform;
  const shift = transform && transform !== 'none' && typeof DOMMatrix !== 'undefined' ? new DOMMatrix(transform) : undefined;
  const dx = shift?.m41 ?? 0;
  const dy = shift?.m42 ?? 0;
  const left = Math.min(rect.left, rect.left - dx);
  const top = Math.min(rect.top, rect.top - dy);
  return { left, top, width: rect.width + Math.abs(dx), height: rect.height + Math.abs(dy) };
}

/** The key a card's own element is kept under, so a card can be dragged out of a block. */
const cardKey = (groupId: string, cardId: string) => `${groupId} :: ${cardId}`;

/**
 * Everything pinned over the game: blocks of cards, each where the user dropped it. A block is dragged
 * by its head; dropped onto another it joins it, and a card dragged out of a block becomes one of its own.
 */
export function PinSurface({ groups: incoming, live, onChange, onClearCalculator, onCopy, onAreas, toast, onToastEnd }: PinSurfaceProps) {
  const [groups, setGroups] = useState(incoming);
  const [drag, setDrag] = useState<Drag | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const boxes = useRef(new Map<string, HTMLElement>());
  const latest = useRef(groups);
  latest.current = groups;

  // A notice stays a few seconds, then slides away; a click sends it off sooner.
  const [leaving, setLeaving] = useState(false);
  const toastEnd = useRef(onToastEnd);
  toastEnd.current = onToastEnd;
  const [dismissed, setDismissed] = useState(0);
  useEffect(() => {
    if (!toast) return;
    setLeaving(false);
    const leave = setTimeout(() => setLeaving(true), dismissed ? 0 : TOAST_MS);
    const end = setTimeout(() => toastEnd.current?.(), (dismissed ? 0 : TOAST_MS) + TOAST_LEAVE_MS);
    return () => {
      clearTimeout(leave);
      clearTimeout(end);
    };
  }, [toast, dismissed]);

  // While a block follows the mouse, its place is the mouse's, not the one the overlay last sent.
  useEffect(() => {
    if (!drag) setGroups(incoming);
  }, [incoming, drag]);

  const surface = useCallback(() => {
    const rect = root.current?.getBoundingClientRect();
    return { width: rect?.width || window.innerWidth, height: rect?.height || window.innerHeight };
  }, []);

  const commit = (next: PinGroup[]) => {
    latest.current = next;
    setGroups(next);
    onChange(next);
  };

  // A block saved on a monitor since unplugged comes back within reach (backlog 05): when the cards come, and
  // when the window is fitted to the monitors again. A window not laid out yet — smaller than the screen — is left be.
  const [fitted, setFitted] = useState(0);
  useEffect(() => {
    const refit = () => setFitted((n) => n + 1);
    window.addEventListener('resize', refit);
    return () => window.removeEventListener('resize', refit);
  }, []);
  useEffect(() => {
    if (drag) return;
    const room = surface();
    if (room.width < (window.screen?.width ?? 0) || room.height < (window.screen?.height ?? 0)) return;
    // Not dragging, the blocks on show are the ones that came.
    const kept = keepOnScreen(incoming, room);
    if (kept !== incoming) commit(kept);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [incoming, fitted, drag, surface]);

  /**
   * The block under the mouse, if it is not the one being dragged: dropping there joins them, on the
   * edge the mouse is nearest.
   */
  const targetAt = (x: number, y: number, dragged: string): Drag['over'] => {
    for (const group of latest.current) {
      if (group.id === dragged) continue;
      const rect = boxes.current.get(group.id)?.getBoundingClientRect();
      if (rect && x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) {
        return { id: group.id, side: dropSide(rect, x, y) };
      }
    }
    return undefined;
  };

  const startDrag = (event: ReactPointerEvent, groupId: string, cardId?: string) => {
    if (event.button !== 0) return;
    event.preventDefault();
    const element = boxes.current.get(cardId ? cardKey(groupId, cardId) : groupId);
    const rect = element?.getBoundingClientRect();
    const origin = { x: rect?.left ?? 0, y: rect?.top ?? 0 };
    let id = groupId;
    if (cardId) {
      // A card taken by its own handle leaves the block it was in and follows the mouse alone.
      const detached = detachCard(groups, groupId, cardId, origin.x, origin.y, surface());
      if (detached !== groups) {
        id = detached[detached.length - 1].id;
        latest.current = detached;
        setGroups(detached);
      }
    }
    setDrag({ id, mode: 'move', dx: event.clientX - origin.x, dy: event.clientY - origin.y });
  };

  const startResize = (event: ReactPointerEvent, groupId: string) => {
    if (!live || event.button !== 0) return;
    event.preventDefault();
    const rect = boxes.current.get(groupId)?.getBoundingClientRect();
    setDrag({
      id: groupId,
      mode: 'resize',
      dx: event.clientX,
      dy: event.clientY,
      from: { width: rect?.width ?? 0, height: rect?.height ?? 0 },
    });
  };

  const dragId = drag?.id;
  useEffect(() => {
    if (!dragId) return;
    const place = (event: PointerEvent) => {
      const dragging = drag!;
      const next =
        dragging.mode === 'resize'
          ? resizeGroup(
              latest.current,
              dragId,
              dragging.from!.width + (event.clientX - dragging.dx),
              dragging.from!.height + (event.clientY - dragging.dy),
              surface(),
            )
          : moveGroup(latest.current, dragId, event.clientX - dragging.dx, event.clientY - dragging.dy, surface());
      latest.current = next;
      setGroups(next);
      // Only a block being moved can be dropped onto another one.
      const over = dragging.mode === 'move' ? targetAt(event.clientX, event.clientY, dragId) : undefined;
      setDrag((current) =>
        current && (current.over?.id !== over?.id || current.over?.side !== over?.side) ? { ...current, over } : current,
      );
    };
    const drop = (event: PointerEvent) => {
      const over = drag?.mode === 'move' ? targetAt(event.clientX, event.clientY, dragId) : undefined;
      setDrag(null);
      commit(over ? joinGroups(latest.current, dragId, over.id, over.side) : latest.current);
    };
    window.addEventListener('pointermove', place);
    window.addEventListener('pointerup', drop);
    window.addEventListener('pointercancel', drop);
    return () => {
      window.removeEventListener('pointermove', place);
      window.removeEventListener('pointerup', drop);
      window.removeEventListener('pointercancel', drop);
    };
    // The listeners only need the block being dragged; everything else they read when they run.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dragId]);

  // The window over the game covers the screen: only where the cards are does it take the mouse, and
  // while a block is being dragged the mouse must stay with it wherever it goes.
  useLayoutEffect(() => {
    if (!onAreas) return;
    const ratio = window.devicePixelRatio || 1;
    const physical = (rect: { left: number; top: number; width: number; height: number }): PinArea => ({
      x: Math.floor((rect.left - PAD) * ratio),
      y: Math.floor((rect.top - PAD) * ratio),
      width: Math.ceil((rect.width + 2 * PAD) * ratio),
      height: Math.ceil((rect.height + 2 * PAD) * ratio),
    });
    if (dragId) {
      onAreas([physical({ left: 0, top: 0, width: window.innerWidth, height: window.innerHeight })]);
      return;
    }
    // The notice, too, takes its place on the screen while it shows.
    const elements = () => [...groups.map((group) => boxes.current.get(group.id)), boxes.current.get(TOAST_KEY)];
    const report = () => {
      const rects = elements()
        .filter((element) => element !== undefined)
        .map((element) => withoutMotion(element));
      onAreas(rects.map(physical));
    };
    report();
    // The notice slides in: once it has come to rest, its place is measured again.
    const notice = boxes.current.get(TOAST_KEY);
    notice?.addEventListener('animationend', report);
    const stopNotice = () => notice?.removeEventListener('animationend', report);
    if (typeof ResizeObserver === 'undefined') return stopNotice;
    const observer = new ResizeObserver(report);
    for (const element of elements()) if (element) observer.observe(element);
    return () => {
      observer.disconnect();
      stopNotice();
    };
  }, [groups, dragId, live, onAreas, toast]);

  // How much room the cards have: the screen in the app, the window in the preview.
  const size = surface();

  const hold = (element: HTMLElement | null, key: string) => {
    if (element) boxes.current.set(key, element);
    else boxes.current.delete(key);
  };

  return (
    <div ref={root} className={live ? 'pin-surface pin-surface--live' : 'pin-surface'}>
      {toast && (
        <div
          ref={(element) => hold(element, TOAST_KEY)}
          className={leaving ? 'toast toast--leave' : 'toast'}
          style={
            toast.corner
              ? { top: toast.corner.top / (window.devicePixelRatio || 1) + 16, right: Math.max(8, size.width - toast.corner.right / (window.devicePixelRatio || 1) + 16) }
              : { top: 16, right: 16 }
          }
          role="status"
          aria-label="Уведомление"
          title="Скрыть"
          onClick={() => setDismissed((n) => n + 1)}
        >
          <span className="toast__icon">
            <DownloadIcon size={18} />
          </span>
          <span className="toast__body">
            <span className="toast__title">{toast.title}</span>
            {toast.text && <span className="toast__text">{toast.text}</span>}
          </span>
        </div>
      )}
      {groups.map((group) => {
        const stacked = group.cards.length > 1;
        const paged = stacked && !!group.paged;
        const page = pageOf(group);
        const shown = paged ? [group.cards[page]] : group.cards;
        // The page is the block's: the overlay's keys turn it too, with the assistant shut.
        const turn = (to: number) => commit(turnPage(groups, group.id, to));
        const drop = drag?.over?.id === group.id ? drag.over.side : null;
        // Side by side, a block is as wide as the cards in it — as far as the screen allows.
        const wide = group.flow === 'row' && shown.length > 1 ? Math.min(CARD_WIDTH * shown.length, Math.max(CARD_WIDTH, size.width - group.x - 8)) : undefined;
        const classes = [
          'pin',
          live && 'pin--live',
          group.height !== undefined && 'pin--sized',
          group.compact && 'pin--compact',
          dragId === group.id && 'pin--drag',
          drop && `pin--drop pin--drop-${drop}`,
        ];
        return (
          <section
            key={group.id}
            ref={(element) => hold(element, group.id)}
            className={classes.filter(Boolean).join(' ')}
            style={{
              left: group.x,
              top: group.y,
              ...(group.width ? { width: group.width } : wide ? { width: wide } : {}),
              ...(group.height ? { height: group.height } : {}),
              // Never past the bottom of the screen: what does not fit is scrolled to.
              maxHeight: Math.min(group.height ?? AUTO_PIN_HEIGHT, Math.max(MIN_HEIGHT, size.height - group.y - 8)),
            }}
            aria-label={stacked ? `Закреплено: ${group.cards.length}` : 'Закреплено'}
          >
            {stacked && (
              <div className="pin__bar" onPointerDown={(event) => startDrag(event, group.id)}>
                <PinIcon size={14} />
                {paged ? (
                  <span className="pin__pager">
                    {live && (
                      <button className="x x--sm" type="button" aria-label="Предыдущая карточка" onClick={() => turn(page - 1)}>
                        <ChevronLeftIcon size={14} />
                      </button>
                    )}
                    <span>
                      {page + 1} / {group.cards.length}
                    </span>
                    {live && (
                      <button className="x x--sm" type="button" aria-label="Следующая карточка" onClick={() => turn(page + 1)}>
                        <ChevronRightIcon size={14} />
                      </button>
                    )}
                  </span>
                ) : (
                  <span>Закреплено · {group.cards.length}</span>
                )}
                <span className="sp" />
                {live && (
                  <button
                    className={group.compact ? 'x x--on' : 'x'}
                    type="button"
                    aria-pressed={!!group.compact}
                    aria-label={group.compact ? 'Полный вид' : 'Компактный вид'}
                    title={group.compact ? 'Полный вид' : 'Компактный вид'}
                    onClick={() => commit(compactGroup(groups, group.id, !group.compact))}
                  >
                    <CompactIcon size={14} />
                  </button>
                )}
                {live && (
                  <button
                    className={paged ? 'x x--on' : 'x'}
                    type="button"
                    aria-pressed={paged}
                    aria-label={paged ? 'Показать все карточки' : 'Листать по одной'}
                    title={paged ? 'Показать все карточки' : 'Листать по одной'}
                    onClick={() => commit(pageGroup(groups, group.id, !paged))}
                  >
                    <PagesIcon size={14} />
                  </button>
                )}
                <button className="x" type="button" aria-label="Открепить всё" title="Открепить всё" onClick={() => commit(unpinGroup(groups, group.id))}>
                  <CloseIcon size={14} />
                </button>
              </div>
            )}
            <div tabIndex={0} role="region" aria-label={`Содержимое: ${stacked ? 'набор карточек' : group.cards[0].heading}`} className={group.flow === 'row' && !paged ? 'pin__cards pin__cards--row' : 'pin__cards'}>
              {shown.map((card) => (
                <div
                  key={card.id}
                  ref={(element) => hold(element, cardKey(group.id, card.id))}
                  className={stacked ? 'pin__card pin__card--stacked' : 'pin__card'}
                >
                  <div className="pin__head" onPointerDown={(event) => startDrag(event, group.id, stacked ? card.id : undefined)}>
                    {stacked ? <GripIcon size={14} /> : <PinIcon size={14} />}
                    <span>{stacked ? 'Отделить' : 'Закреплено'}</span>
                    <span className="sp" />
                    {card.kind === 'calculator' && onClearCalculator && (
                      <button className="pin__clear" type="button" aria-label="Очистить калькулятор" title="Убрать все статьи из калькулятора" onClick={onClearCalculator}>
                        Очистить
                      </button>
                    )}
                    {live && !stacked && (
                      <button
                        className={group.compact ? 'x x--on' : 'x'}
                        type="button"
                        aria-pressed={!!group.compact}
                        aria-label={group.compact ? 'Полный вид' : 'Компактный вид'}
                        title={group.compact ? 'Полный вид' : 'Компактный вид'}
                        onClick={() => commit(compactGroup(groups, group.id, !group.compact))}
                      >
                        <CompactIcon size={14} />
                      </button>
                    )}
                    <button
                      className="x"
                      type="button"
                      aria-label={stacked ? `Открепить: ${card.heading}` : 'Открепить'}
                      title="Открепить"
                      onClick={() => commit(unpinCard(groups, card.id))}
                    >
                      <CloseIcon size={14} />
                    </button>
                  </div>
                  <PinCardBody card={card} compact={!!group.compact} onCopy={onCopy} />
                </div>
              ))}
            </div>
            {live && (
              <button
                className="pin__resize"
                type="button"
                aria-label="Изменить размер"
                title="Потяните, чтобы изменить размер"
                onPointerDown={(event) => startResize(event, group.id)}
              >
                <ResizeIcon size={12} />
              </button>
            )}
          </section>
        );
      })}
    </div>
  );
}

/** The pin window of the app: everything pinned over the game, the notices, and what the user does with them there. */
export function PinWindow({ bridge }: { bridge: PinBridge }) {
  const [groups, setGroups] = useState<PinGroup[]>([]);
  const [live, setLive] = useState(false);
  const [toast, setToast] = useState<ShownToast | null>(null);

  // The theme and the accent of the overlay: the last one kept, then each change it sends.
  useEffect(() => {
    const apply = (look: PinLook | undefined) => look && applyAppearance(isTheme(look.theme) ? look.theme : DEFAULT_THEME, look.hue, look.blur !== false);
    void bridge.look().then(apply);
    return bridge.onLook(apply);
  }, [bridge]);

  useEffect(() => {
    void bridge.state().then((state) => {
      setGroups((current) => (current.length ? current : state.groups));
      setLive(state.live);
      // A notice sent before the window had loaded is still on show.
      if (state.toast) setToast((current) => current ?? state.toast!);
    });
    const stopGroups = bridge.onGroups(setGroups);
    const stopLive = bridge.onLive(setLive);
    const stopToast = bridge.onToast(setToast);
    return () => {
      stopGroups();
      stopLive();
      stopToast();
    };
  }, [bridge]);

  const areas = useCallback((next: PinArea[]) => void bridge.areas(next), [bridge]);
  const change = useCallback(
    (next: PinGroup[]) => {
      setGroups(next);
      void bridge.layout(next);
    },
    [bridge],
  );
  const endToast = useCallback(() => {
    setToast(null);
    void bridge.toastDone();
  }, [bridge]);

  const clearCalculator = useCallback(() => void bridge.clearCalculator(), [bridge]);

  const copy = useCallback((text: string) => void bridge.copy(text), [bridge]);

  return <PinSurface groups={groups} live={live} onChange={change} onClearCalculator={clearCalculator} onCopy={copy} onAreas={areas} toast={toast} onToastEnd={endToast} />;
}
