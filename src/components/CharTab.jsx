import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";

export default function CharTab({ c, isActive, isMobile, lang, canDelete, charColor, onSelect, onDuplicate, onDelete }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: c.id });

  const dragStyle = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.45 : 1,
    zIndex: isDragging ? 999 : undefined,
    position: 'relative',
  };


  return (
    <div
      ref={setNodeRef}
      data-charid={c.id}
      aria-current={isActive ? "true" : undefined}
      title={c.name}
      style={{
        ...dragStyle,
        background: isActive ? c.color + '22' : 'rgb(var(--surface-alt))',
        border: `1px solid ${isActive ? c.color + '70' : 'rgb(var(--border))'}`,
      }}
      className="flex items-center gap-1 rounded-[1.25rem] px-[0.5625rem] py-1 cursor-grab active:cursor-grabbing loom-char transition-colors duration-150 select-none flex-shrink-0"
      onClick={onSelect}
    >
      <button type="button" {...attributes} {...listeners} aria-label={c.name}
        aria-pressed={isActive} className="flex items-center gap-1 min-w-0 cursor-pointer">
      <span style={{ background: c.color }} className="w-[0.4375rem] h-[0.4375rem] rounded-full flex-shrink-0 pointer-events-none" />
      <span className="text-xs pointer-events-none">{c.emoji}</span>
      <span style={{ color: isActive ? charColor(c.color) : 'rgb(var(--text))' }} className="max-w-[9rem] truncate text-xs font-semibold whitespace-nowrap pointer-events-none">{c.name}</span>
      </button>
      {!isMobile && <button type="button" aria-label={lang === 'ja' ? c.name + 'を複製' : 'Duplicate ' + c.name}
        onClick={e => { e.stopPropagation(); onDuplicate(); }}
        title={lang === 'ja' ? '複製' : 'Dup'}
        className="text-dim text-[0.625rem] cursor-pointer px-px leading-none"
        onMouseOver={e => e.currentTarget.style.color = charColor(c.color)}
        onMouseOut={e => e.currentTarget.style.color = 'rgb(var(--dim))'}
      >⊕</button>}
      {!isMobile && canDelete && (
        <button type="button" aria-label={lang === 'ja' ? c.name + 'を削除' : 'Delete ' + c.name}
          title={lang === 'ja' ? '削除' : 'Delete'}
          onClick={e => { e.stopPropagation(); onDelete(); }}
          className="text-dim text-[0.625rem] cursor-pointer px-px leading-none"
          onMouseOver={e => e.currentTarget.style.color = '#f87171'}
          onMouseOut={e => e.currentTarget.style.color = 'rgb(var(--dim))'}
        >✕</button>
      )}
    </div>
  );
}
