"use client";

/**
 * Onglets de la barre iPhone, façon Liquid Glass (maquette validée le 2027-01-01 : design/ios-barre-glisse) :
 * on pose le doigt, la bulle de verre grossit, suit le doigt d'onglet en onglet (loupe sur l'icône),
 * puis se pose sur l'onglet lâché, qui s'ouvre.
 *
 * - La bulle est animée hors de React (styles posés à chaque image) : aucun rendu pendant le geste.
 * - La loupe est une 2e rangée, agrandie et visible seulement dans la bulle ; la vraie rangée est
 *   masquée sous la bulle (classe `glass-row`, globals.css).
 * - Clavier, lecteur d'écran, appui long : ce sont de vrais liens, qui marchent sans le geste.
 * - « Réduire les animations » : la bulle va droit au but, sans ressort ni étirement.
 */
import type { LucideIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import { advanceSpring, cellAt, followFinger, FOLLOW, isAtRest, PRESS, SETTLE, type SpringState } from "@/lib/glass-spring";
import { cn } from "@/lib/utils";

export type GlassTab = { href: string; label: string; icon: LucideIcon };

type Motion = {
  bubble: SpringState;
  press: SpringState;
  target: number;
  pressTarget: number;
  /** Onglet où la bulle se pose (−1 : aucun, ex. page « Ajouter »). */
  current: number;
  cellWidth: number;
  pointerId: number | null;
  hover: number;
  frame: number;
  lastTime: number;
  suppressClick: boolean;
};

const reducedMotion = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Petit « tic » quand la bulle change d'onglet. iPhone (iOS 18 et plus) en donne un quand on touche un
 * interrupteur (`<input switch>`) : Apple ne le documente pas pour cet usage, il peut donc ne rien faire.
 * Doit partir d'un geste du doigt (pointermove, pointerup), sinon iPhone l'ignore.
 */
let hapticLabel: HTMLLabelElement | null = null;
function hapticTick() {
  if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
    navigator.vibrate(8);
    return;
  }
  try {
    if (!hapticLabel) {
      hapticLabel = document.createElement("label");
      hapticLabel.setAttribute("aria-hidden", "true");
      hapticLabel.style.cssText = "position:fixed;left:-200px;top:0;opacity:0;pointer-events:none";
      const input = document.createElement("input");
      input.type = "checkbox";
      input.setAttribute("switch", "");
      input.tabIndex = -1;
      hapticLabel.append(input);
      document.body.append(hapticLabel);
    }
    hapticLabel.click();
  } catch {
    // Pas de retour au toucher : le geste marche sans.
  }
}

type Animator = { draw: () => void; run: () => void };
type Elements = { bubble: () => HTMLDivElement | null; lens: () => HTMLDivElement | null; row: () => HTMLUListElement | null };

/** Dessin et boucle d'animation de la bulle : lisent `motion` et posent les styles, hors de React. */
function createAnimator(m: Motion, els: Elements, count: number): Animator {
  const draw = () => {
    const bubble = els.bubble();
    const lens = els.lens();
    const row = els.row();
    if (!bubble || !lens || !row || m.cellWidth === 0) return;
    const w = m.cellWidth;
    const h = bubble.offsetHeight;
    const x = m.bubble.position;
    const p = Math.max(0, Math.min(1.15, m.press.position));
    const stretch = reducedMotion() ? 0 : Math.min(Math.abs(m.bubble.velocity) / 2600, 0.2);
    const sx = (1 + 0.22 * p) * (1 + stretch);
    const sy = (1 + 0.2 * p) * (1 - stretch * 0.45);
    const zoom = 1 + 0.2 * p;
    bubble.style.transform = `translate3d(${x}px,0,0) scale(${sx},${sy})`;
    lens.style.transform = `translate(${w / 2}px,${h / 2}px) scale(${zoom / sx},${zoom / sy}) translate(${-(x + w / 2)}px,${-h / 2}px)`;
    bubble.style.setProperty("--glass-press", String(Math.min(1, p)));
    const shown = m.current >= 0 || m.pointerId !== null || p > 0.01;
    bubble.style.opacity = shown ? "1" : "0";
    const centre = x + w / 2;
    const half = (w / 2) * sx - 2;
    row.style.setProperty("--hole-a", shown ? `${centre - half}px` : "-9px");
    row.style.setProperty("--hole-b", shown ? `${centre + half}px` : "-9px");
  };
  const tick = (time: number) => {
    const seconds = m.lastTime ? (time - m.lastTime) / 1000 : 1 / 60;
    m.lastTime = time;
    advanceSpring(m.bubble, m.target, m.pointerId !== null ? FOLLOW : SETTLE, seconds);
    advanceSpring(m.press, m.pressTarget, PRESS, seconds);
    const lo = -m.cellWidth * 0.4;
    const hi = (count - 0.6) * m.cellWidth;
    if (m.bubble.position < lo) m.bubble = { position: lo, velocity: Math.max(0, m.bubble.velocity) };
    else if (m.bubble.position > hi) m.bubble = { position: hi, velocity: Math.min(0, m.bubble.velocity) };
    draw();
    if (m.pointerId === null && isAtRest(m.bubble, m.target) && isAtRest(m.press, m.pressTarget, 0.003)) {
      m.bubble = { position: m.target, velocity: 0 };
      m.press = { position: m.pressTarget, velocity: 0 };
      draw();
      m.frame = 0;
      m.lastTime = 0;
      return;
    }
    m.frame = requestAnimationFrame(tick);
  };
  const run = () => {
    if (reducedMotion()) {
      m.bubble = { position: m.target, velocity: 0 };
      m.press = { position: m.pointerId !== null ? 0.5 : m.pressTarget, velocity: 0 };
      draw();
      return;
    }
    if (!m.frame) {
      m.lastTime = 0;
      m.frame = requestAnimationFrame(tick);
    }
  };
  return { draw, run };
}

export function GlassTabs({ tabs, current, focusClass }: { tabs: readonly GlassTab[]; current: number; focusClass: string }) {
  const router = useRouter();
  const innerRef = useRef<HTMLDivElement>(null);
  const rowRef = useRef<HTMLUListElement>(null);
  const bubbleRef = useRef<HTMLDivElement>(null);
  const lensRef = useRef<HTMLDivElement>(null);
  const count = tabs.length;
  // Position au premier affichage (avant le JavaScript) ; ensuite, la bulle est posée par l'animation.
  const [initial] = useState(current);
  const motion = useRef<Motion>({
    bubble: { position: 0, velocity: 0 },
    press: { position: 0, velocity: 0 },
    target: 0,
    pressTarget: 0,
    current,
    cellWidth: 0,
    pointerId: null,
    hover: 0,
    frame: 0,
    lastTime: 0,
    suppressClick: false,
  });
  const currentProp = useRef(current);

  const animator = useRef<Animator | null>(null);

  // Taille des onglets : au montage et à chaque changement de largeur (rotation, clavier…).
  useEffect(() => {
    const inner = innerRef.current;
    if (!inner) return;
    const animation = createAnimator(motion.current, { bubble: () => bubbleRef.current, lens: () => lensRef.current, row: () => rowRef.current }, count);
    animator.current = animation;
    const measure = () => {
      const m = motion.current;
      m.cellWidth = inner.clientWidth / count;
      if (bubbleRef.current) bubbleRef.current.style.width = `${m.cellWidth}px`;
      if (lensRef.current) lensRef.current.style.width = `${inner.clientWidth}px`;
      if (m.pointerId === null) {
        m.target = Math.max(m.current, 0) * m.cellWidth;
        m.bubble = { position: m.target, velocity: 0 };
      }
      animation.draw();
    };
    const observer = new ResizeObserver(measure);
    observer.observe(inner);
    measure();
    // Sans ça, l'appli Claude ou Safari font défiler la page, ou reviennent en arrière, pendant le geste.
    const blockScroll = (e: TouchEvent) => e.preventDefault();
    inner.addEventListener("touchmove", blockScroll, { passive: false });
    const m = motion.current;
    return () => {
      observer.disconnect();
      inner.removeEventListener("touchmove", blockScroll);
      cancelAnimationFrame(m.frame);
      m.frame = 0;
      animator.current = null;
    };
  }, [count]);

  // Nouvelle page (lien, retour arrière, geste) : la bulle glisse vers son onglet.
  useEffect(() => {
    currentProp.current = current;
    const m = motion.current;
    m.current = current;
    if (m.pointerId === null) {
      m.target = Math.max(current, 0) * m.cellWidth;
      animator.current?.run();
    }
  }, [current]);

  const fingerX = (e: ReactPointerEvent) => e.clientX - (innerRef.current?.getBoundingClientRect().left ?? 0);

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    const m = motion.current;
    if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || m.pointerId !== null || m.cellWidth === 0) return;
    m.pointerId = e.pointerId;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Sans capture, le doigt reste suivi tant qu'il est sur la barre.
    }
    const x = fingerX(e);
    if (m.current < 0) m.bubble = { position: followFinger(x, m.cellWidth, count), velocity: 0 };
    m.hover = cellAt(x, m.cellWidth, count);
    m.target = followFinger(x, m.cellWidth, count);
    m.pressTarget = 1;
    animator.current?.run();
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const m = motion.current;
    if (e.pointerId !== m.pointerId) return;
    const x = fingerX(e);
    m.target = followFinger(x, m.cellWidth, count);
    animator.current?.run();
    const cell = cellAt(x, m.cellWidth, count);
    if (cell !== m.hover) {
      m.hover = cell;
      hapticTick();
    }
  };

  const finish = (e: ReactPointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const m = motion.current;
    if (e.pointerId !== m.pointerId) return;
    m.pointerId = null;
    m.pressTarget = 0;
    // Le clic qui suit le doigt levé ne doit pas rouvrir un lien : la navigation est faite ici.
    m.suppressClick = true;
    window.setTimeout(() => (m.suppressClick = false), 450);
    if (cancelled) {
      m.target = Math.max(m.current, 0) * m.cellWidth;
      animator.current?.run();
      return;
    }
    const cell = cellAt(fingerX(e), m.cellWidth, count);
    m.current = cell;
    m.target = cell * m.cellWidth;
    animator.current?.run();
    if (cell !== currentProp.current) {
      hapticTick();
      router.push(tabs[cell].href);
    }
  };

  const columns = { gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` } satisfies CSSProperties;
  const start = Math.max(initial, 0);

  return (
    <div
      className="glass relative min-w-0 flex-1 touch-none rounded-full p-[5px] select-none [-webkit-touch-callout:none]"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={(e) => finish(e, false)}
      onPointerCancel={(e) => finish(e, true)}
      onLostPointerCapture={(e) => finish(e, true)}
      onClickCapture={(e) => {
        if (!motion.current.suppressClick) return;
        motion.current.suppressClick = false;
        e.preventDefault();
        e.stopPropagation();
      }}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div ref={innerRef} className="relative">
        <ul
          ref={rowRef}
          className="glass-row grid"
          style={
            {
              ...columns,
              "--hole-a": initial < 0 ? "-9px" : `calc(${(start * 100) / count}% + 2px)`,
              "--hole-b": initial < 0 ? "-9px" : `calc(${((start + 1) * 100) / count}% - 2px)`,
            } as CSSProperties
          }
        >
          {tabs.map(({ href, label, icon: Icon }, index) => {
            const active = index === current;
            return (
              <li key={href} className="min-w-0">
                <Link
                  href={href}
                  draggable={false}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex h-14 flex-col items-center justify-center gap-0.5 rounded-full text-xs font-semibold tracking-tight whitespace-nowrap",
                    focusClass,
                    active ? "font-bold text-(--glass-active)" : "text-foreground",
                  )}
                >
                  <Icon aria-hidden className="size-6" strokeWidth={active ? 2.5 : 2} />
                  {label}
                </Link>
              </li>
            );
          })}
        </ul>
        {/* La bulle, et dedans la loupe : copie des onglets, dans la couleur de l'onglet actif. */}
        <div
          ref={bubbleRef}
          aria-hidden
          className="glass-bubble pointer-events-none absolute top-0 left-0 h-14 rounded-full"
          style={{ width: `${100 / count}%`, transform: `translateX(${start * 100}%)`, opacity: initial < 0 ? 0 : 1 }}
        >
          <div className="absolute inset-0 overflow-hidden rounded-[inherit]">
            <div
              ref={lensRef}
              className="absolute top-0 left-0 grid h-14 origin-top-left"
              style={{ ...columns, width: `${count * 100}%`, transform: `translateX(${(-start * 100) / count}%)` }}
            >
              {tabs.map(({ href, label, icon: Icon }) => (
                <span key={href} className="flex h-14 flex-col items-center justify-center gap-0.5 text-xs font-bold tracking-tight whitespace-nowrap text-(--glass-active)">
                  <Icon aria-hidden className="size-6" strokeWidth={2.5} />
                  {label}
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
