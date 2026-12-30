import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api';
import type { OrganizationMember } from '../types';

export function OrganizationMemberMultiSelect({
  value,
  selectedMembers = [],
  onChange,
  onClose,
  disabled = false,
}: {
  value: string[];
  selectedMembers?: OrganizationMember[];
  onChange: (value: string[]) => void;
  /** 选择框收起时触发，供调用方合并提交本次多选。 */
  onClose?: () => void;
  disabled?: boolean;
}) {
  const [members, setMembers] = useState<OrganizationMember[]>(selectedMembers);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const closeRef = useRef(onClose); closeRef.current = onClose;
  const selectedMemberKey = selectedMembers.map(member => member.id).join(',');

  useEffect(() => {
    let active = true;
    const loadMembers = api.getOrganizationMembers;
    if (typeof loadMembers !== 'function') return () => { active = false; };
    void loadMembers({ page: 1, pageSize: 100, status: 'ACTIVE' }).then(result => {
      if (!active) return;
      const merged = [...selectedMembers, ...result.items].filter((member, index, all) => all.findIndex(item => item.id === member.id) === index);
      setMembers(merged);
    }).catch(() => undefined);
    return () => { active = false; };
  }, [selectedMemberKey]);

  const closable = Boolean(onClose);
  useEffect(() => {
    if (!open) return;
    function dismiss() {
      setOpen(false);
      closeRef.current?.();
    }
    function close(event: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) dismiss();
    }
    function escape(event: KeyboardEvent) {
      if (event.key === 'Escape') dismiss();
    }
    document.addEventListener('mousedown', close);
    if (closable) document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', escape);
    };
  }, [open, closable]);

  const options = useMemo(() => members.filter(member => {
    const text = `${member.displayName} ${member.account ?? ''} ${member.email ?? ''}`.toLowerCase();
    return !query.trim() || text.includes(query.trim().toLowerCase());
  }), [members, query]);

  return (
    <div
      ref={rootRef}
      className="relative"
      onBlur={event => {
        // 键盘移出选择框时同样收起；点击框内空白处 relatedTarget 为空，交给 mousedown 处理。
        const next = event.relatedTarget;
        if (!onClose || !open || !(next instanceof Node) || rootRef.current?.contains(next)) return;
        setOpen(false);
        onClose();
      }}
    >
      <button type="button" className="flex min-h-10 w-full items-center justify-between rounded-md border border-input bg-card px-3 text-left text-sm" aria-label="参与人" aria-expanded={open} aria-haspopup="listbox" disabled={disabled} onClick={() => { setOpen(current => !current); if (open) onClose?.(); }}>
        <span className={value.length ? 'text-foreground' : 'text-muted-foreground'}>{value.length ? `已选 ${value.length} 人` : '选择参与人'}</span>
        <span className="text-xs text-muted-foreground">{open ? '收起' : '展开'}</span>
      </button>
      {open ? <div className="absolute left-0 right-0 top-full z-30 mt-1 rounded-md border border-border bg-popover p-2 shadow-lg">
        <input autoFocus className="mb-2 h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm outline-none" value={query} onChange={event => setQuery(event.target.value)} placeholder="搜索组织成员" disabled={disabled} />
        <div className="max-h-48 space-y-1 overflow-y-auto">
          {options.map(member => (
            <label key={member.id} className="flex items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-muted">
              <input type="checkbox" checked={value.includes(member.id)} disabled={disabled} onChange={event => onChange(event.target.checked ? [...value, member.id] : value.filter(id => id !== member.id))} />
              <span>{member.displayName}</span>
              {member.account ? <span className="text-xs text-muted-foreground">{member.account}</span> : null}
            </label>
          ))}
          {!options.length ? <p className="px-2 py-2 text-xs text-muted-foreground">没有匹配的组织成员</p> : null}
        </div>
      </div> : null}
    </div>
  );
}
