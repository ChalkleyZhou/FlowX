import { useId } from 'react';
import { api } from '../api';
import type { Bug, WorkItem } from '../types';
import { PagedSelect } from './PagedSelect';
import { ResizableListTableCell } from './ResizableListTable';

export function getVerifier(item: Pick<Bug | WorkItem, 'members'>) {
  return item.members?.find(member => member.role === 'VERIFIER')?.user;
}

export const verifierColumn = { id: 'verifier', label: '验证者', defaultWidth: 120, minWidth: 96 };

export function VerifierCell({ item }: { item: Bug }) {
  const name = getVerifier(item)?.displayName || '未指定';
  return (
    <ResizableListTableCell columnId="verifier">
      <span className="block min-w-0 truncate" title={name}>{name}</span>
    </ResizableListTableCell>
  );
}

const assignVerifierMessage = '缺陷已修复，请指派验证者复验。';

interface Props {
  value: string;
  onChange: (value: string) => void;
  selected?: ReturnType<typeof getVerifier>;
  disabled?: boolean;
  status?: string;
}

export function BugVerifierField({ value, onChange, selected, disabled, status }: Props) {
  const id = useId();
  return (
    <div className="space-y-2">
      <label className="text-sm font-medium" htmlFor={id}>验证者</label>
      <PagedSelect
        id={id}
        label="验证者"
        value={value}
        selectedLabel={selected?.id === value ? selected.displayName : undefined}
        placeholder="未指定验证者"
        emptyLabel="未指定验证者"
        allowClear
        disabled={disabled}
        loadPage={async query => {
          const result = await api.getOrganizationMembers({ ...query, status: 'ACTIVE' });
          return { ...result, items: result.items.map(member => ({ id: member.id, name: member.displayName || member.account || member.id })) };
        }}
        onValueChange={onChange}
      />
      {status === 'FIXED' && !value ? <p className="text-sm text-muted-foreground">{assignVerifierMessage}</p> : null}
    </div>
  );
}

export function bugStatusMessage(bug: Bug) {
  return bug.status === 'FIXED' && !getVerifier(bug) ? assignVerifierMessage : '缺陷状态已更新';
}
