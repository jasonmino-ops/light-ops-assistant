'use client'

// OWNER category display-order editor (ES-PRODUCT-CATEGORY-SORT-01).
// Drag the ≡ handle or tap ↑ ↓. Ordering stays within one sibling group:
// top-level categories among themselves, children within their parent.
//
// Drag tracking listens on window (not element pointer capture): reordering
// the list moves the dragged row's DOM node, which would release capture in
// Blink/WebKit and strand the gesture. touch-action none on the handle keeps
// Telegram/mobile from turning the drag into a page scroll.

import { type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode, useEffect, useRef, useState } from 'react'
import { useLocale } from '@/app/components/LangProvider'
import {
  categoryGroup,
  categoryGroupKey,
  moveCategoryInGroup,
  type SortableCategory,
} from '@/lib/product-category-order'

export { changedCategoryGroups } from '@/lib/product-category-order'

const AUTO_SCROLL_EDGE = 56
const AUTO_SCROLL_SPEED = 10

type HandleProps = {
  onPointerDown: (e: ReactPointerEvent<HTMLElement>) => void
}

type DragState = { id: string; y: number; raf: number; stop: () => void }

function SortableGroup({
  items,
  disabled,
  onMove,
  renderItem,
}: {
  items: SortableCategory[]
  disabled: boolean
  onMove: (from: number, to: number) => void
  renderItem: (item: SortableCategory, ctx: {
    index: number
    count: number
    dragging: boolean
    handleProps: HandleProps
  }) => ReactNode
}) {
  const refs = useRef(new Map<string, HTMLDivElement>())
  const [dragId, setDragId] = useState<string | null>(null)
  // Latest props for window listeners registered at pointerdown.
  const live = useRef({ items, onMove, disabled })
  live.current = { items, onMove, disabled }
  const drag = useRef<DragState | null>(null)

  useEffect(() => () => drag.current?.stop(), [])

  function reorderAt(id: string, y: number) {
    const { items: current, onMove: move, disabled: off } = live.current
    if (off) return
    const from = current.findIndex((c) => c.id === id)
    if (from < 0) return
    // New index = number of other rows whose midpoint is above the pointer.
    // Stable with rows of different heights (a parent with children).
    let to = 0
    current.forEach((c, index) => {
      if (index === from) return
      const el = refs.current.get(c.id)
      if (!el) return
      const rect = el.getBoundingClientRect()
      if (rect.top + rect.height / 2 < y) to += 1
    })
    if (to !== from) move(from, to)
  }

  function startDrag(e: ReactPointerEvent<HTMLElement>, id: string) {
    if (live.current.disabled || drag.current) return
    if (e.pointerType === 'mouse' && e.button !== 0) return
    e.preventDefault()
    const pointerId = e.pointerId

    const onPointerMove = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId || !drag.current) return
      if (ev.pointerType === 'mouse' && ev.buttons === 0) {
        stop()
        return
      }
      ev.preventDefault()
      drag.current.y = ev.clientY
      reorderAt(id, ev.clientY)
    }
    const onPointerEnd = (ev: PointerEvent) => {
      if (ev.pointerId === pointerId) stop()
    }
    // Keep scrolling while the finger rests near a screen edge.
    const tick = () => {
      const state = drag.current
      if (!state) return
      if (state.y < AUTO_SCROLL_EDGE) {
        window.scrollBy(0, -AUTO_SCROLL_SPEED)
        reorderAt(id, state.y)
      } else if (state.y > window.innerHeight - AUTO_SCROLL_EDGE) {
        window.scrollBy(0, AUTO_SCROLL_SPEED)
        reorderAt(id, state.y)
      }
      state.raf = window.requestAnimationFrame(tick)
    }
    function stop() {
      const state = drag.current
      if (!state) return
      drag.current = null
      window.cancelAnimationFrame(state.raf)
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', onPointerEnd)
      window.removeEventListener('pointercancel', onPointerEnd)
      setDragId(null)
    }

    window.addEventListener('pointermove', onPointerMove, { passive: false })
    window.addEventListener('pointerup', onPointerEnd)
    window.addEventListener('pointercancel', onPointerEnd)
    drag.current = { id, y: e.clientY, raf: window.requestAnimationFrame(tick), stop }
    setDragId(id)
  }

  return (
    <>
      {items.map((item, index) => (
        <div
          key={item.id}
          data-category-sort-row={item.id}
          ref={(el) => {
            if (el) refs.current.set(item.id, el)
            else refs.current.delete(item.id)
          }}
        >
          {renderItem(item, {
            index,
            count: items.length,
            dragging: dragId === item.id,
            handleProps: { onPointerDown: (e) => startDrag(e, item.id) },
          })}
        </div>
      ))}
    </>
  )
}

export default function CategorySortList({
  draft,
  disabled,
  onChange,
}: {
  draft: SortableCategory[]
  disabled: boolean
  onChange: (next: SortableCategory[]) => void
}) {
  const { t } = useLocale()
  const roots = categoryGroup(draft, '')
  const rootIds = new Set(roots.map((c) => c.id))
  // Children whose parent is not in the list (should not happen: DELETE
  // refuses a parent with children) still get their own sortable group.
  const orphanKeys = [...new Set(
    draft.filter((c) => c.parentId && !rootIds.has(c.parentId)).map(categoryGroupKey),
  )]

  function move(key: string) {
    return (from: number, to: number) => onChange(moveCategoryInGroup(draft, key, from, to))
  }

  function row(item: SortableCategory, level: 1 | 2, key: string, ctx: {
    index: number; count: number; dragging: boolean; handleProps: HandleProps
  }) {
    const shift = move(key)
    return (
      <div style={{ ...st.row, ...(level === 2 ? st.rowL2 : st.rowL1), ...(ctx.dragging ? st.rowDragging : null) }}>
        <span
          aria-hidden="true"
          title={t('products.catSortDrag')}
          style={{ ...st.handle, opacity: disabled ? 0.4 : 1 }}
          {...ctx.handleProps}
        >
          ≡
        </span>
        <span style={st.name}>{level === 2 ? '└ ' : ''}{item.name}</span>
        <span style={st.arrows}>
          <button
            type="button"
            aria-label={`${t('products.catSortUp')}: ${item.name}`}
            style={{ ...st.arrowBtn, opacity: disabled || ctx.index === 0 ? 0.35 : 1 }}
            disabled={disabled || ctx.index === 0}
            onClick={() => shift(ctx.index, ctx.index - 1)}
          >
            ↑
          </button>
          <button
            type="button"
            aria-label={`${t('products.catSortDown')}: ${item.name}`}
            style={{ ...st.arrowBtn, opacity: disabled || ctx.index === ctx.count - 1 ? 0.35 : 1 }}
            disabled={disabled || ctx.index === ctx.count - 1}
            onClick={() => shift(ctx.index, ctx.index + 1)}
          >
            ↓
          </button>
        </span>
      </div>
    )
  }

  return (
    <div style={st.list}>
      <SortableGroup
        items={roots}
        disabled={disabled}
        onMove={move('')}
        renderItem={(item, ctx) => {
          const children = categoryGroup(draft, item.id)
          return (
            <>
              {row(item, 1, '', ctx)}
              {children.length > 0 && (
                <SortableGroup
                  items={children}
                  disabled={disabled}
                  onMove={move(item.id)}
                  renderItem={(child, childCtx) => row(child, 2, item.id, childCtx)}
                />
              )}
            </>
          )
        }}
      />
      {orphanKeys.map((key) => (
        <SortableGroup
          key={key}
          items={categoryGroup(draft, key)}
          disabled={disabled}
          onMove={move(key)}
          renderItem={(child, ctx) => row(child, 2, key, ctx)}
        />
      ))}
    </div>
  )
}

const st: Record<string, CSSProperties> = {
  list: {
    display: 'flex',
    flexDirection: 'column',
    gap: 2,
  },
  row: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    padding: '6px 4px',
    borderRadius: 8,
    background: '#fff',
    userSelect: 'none',
    WebkitUserSelect: 'none',
  },
  rowL1: {
    fontSize: 13,
    fontWeight: 700,
    color: 'var(--text)',
  },
  rowL2: {
    fontSize: 13,
    color: 'var(--muted)',
    marginLeft: 16,
  },
  rowDragging: {
    background: 'var(--blue-light, #eaf2ff)',
    boxShadow: '0 4px 14px rgba(0, 0, 0, 0.12)',
    position: 'relative',
    zIndex: 1,
  },
  handle: {
    width: 36,
    height: 36,
    flexShrink: 0,
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontSize: 20,
    color: 'var(--muted)',
    cursor: 'grab',
    touchAction: 'none',
    borderRadius: 8,
  },
  name: {
    flex: 1,
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  arrows: {
    display: 'inline-flex',
    gap: 6,
    flexShrink: 0,
  },
  arrowBtn: {
    width: 34,
    height: 34,
    border: '1px solid var(--border)',
    borderRadius: 999,
    background: '#fff',
    color: 'var(--blue)',
    fontSize: 15,
    fontWeight: 700,
    cursor: 'pointer',
  },
}
