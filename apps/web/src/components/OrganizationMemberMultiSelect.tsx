import { useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import type { OrganizationMember } from '../types';

export function OrganizationMemberMultiSelect({
  value,
  selectedMembers = [],
  onChange,
  disabled = false,
}: {
  value: string[];
  selectedMembers?: OrganizationMember[];
  onChange: (value: string[]) => void;
  disabled?: boolean;
}) {
  const [members, setMembers] = useState<OrganizationMember[]>(selectedMembers);
  const [query, setQuery] = useState('');

  useEffect(() => {
    let active = true;
    void api.getOrganizationMembers({ page: 1, pageSize: 100, status: 'ACTIVE' }).then(result => {
      if (!active) return;
      const merged = [...selectedMembers, ...result.items].filter((member, index, all) => all.findIndex(item => item.id === member.id) === index);
      setMembers(merged);
    }).catch(() => undefined);
    return () => { active = false; };
  }, [selectedMembers]);

  const options = useMemo(() => members.filter(member => {
    const text = `${member.displayName} ${member.account ?? ''} ${member.email ?? ''}`.toLowerCase();
    return !query.trim() || text.includes(query.trim().toLowerCase());
  }), [members, query]);

  return (
    <div className="rounded-md border border-input bg-background p-2">
      <input className="mb-2 h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm outline-none" value={query} onChange={event => setQuery(event.target.value)} placeholder="搜索组织成员" disabled={disabled} />
      <div className="max-h-40 space-y-1 overflow-y-auto">
        {options.map(member => (
          <label key={member.id} className="flex items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-muted">
            <input type="checkbox" checked={value.includes(member.id)} disabled={disabled} onChange={event => onChange(event.target.checked ? [...value, member.id] : value.filter(id => id !== member.id))} />
            <span>{member.displayName}</span>
            {member.account ? <span className="text-xs text-muted-foreground">{member.account}</span> : null}
          </label>
        ))}
        {!options.length ? <p className="px-2 py-2 text-xs text-muted-foreground">没有匹配的组织成员</p> : null}
      </div>
      {value.length ? <p className="mt-2 text-xs text-muted-foreground">已选 {value.length} 人</p> : null}
    </div>
  );
}
