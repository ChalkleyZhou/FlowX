// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ResizableListTable, ResizableListTableCell, ResizableListTableHeaderRow, type ResizableListColumn } from './ResizableListTable';
import { listColumnWidthStorageKey } from '../utils/list-column-width-storage';

const columns: ResizableListColumn[] = [
  { id: 'title', label: '标题', defaultWidth: 240, minWidth: 120, sortField: 'title' },
  { id: 'status', label: '状态', defaultWidth: 120, minWidth: 96 },
  { id: 'actions', label: '操作', defaultWidth: 140, minWidth: 120, sticky: true },
];

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  window.localStorage.clear();
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

async function renderTable(onSort = vi.fn()) {
  await act(async () => {
    root.render(
      <ResizableListTable storageKey="bugs" columns={columns} sortBy="title" sortOrder="desc" onSort={onSort}>
        <ResizableListTableHeaderRow />
        <tbody>
          <tr>
            <ResizableListTableCell columnId="title">很长的标题</ResizableListTableCell>
            <ResizableListTableCell columnId="status">开放</ResizableListTableCell>
            <ResizableListTableCell columnId="actions">详情</ResizableListTableCell>
          </tr>
        </tbody>
      </ResizableListTable>,
    );
  });
  return onSort;
}

it('拖拽列宽后写入缓存，重新挂载时恢复，且不会触发排序', async () => {
  const onSort = await renderTable();
  const handle = container.querySelector('[aria-label="调整标题列宽"]') as HTMLSpanElement;
  await act(async () => {
    handle.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: 200 }));
    handle.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: 260 }));
    handle.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: 260 }));
  });
  expect(onSort).not.toHaveBeenCalled();
  expect(container.querySelector('col')?.getAttribute('style')).toContain('300');
  expect(JSON.parse(window.localStorage.getItem(listColumnWidthStorageKey('bugs')) ?? '{}')).toEqual({
    widths: { title: 300, status: 120, actions: 140 },
  });

  await act(async () => root.unmount());
  root = createRoot(container);
  await renderTable();
  expect(container.querySelector('col')?.getAttribute('style')).toContain('300');
});

it('点击表头仍可排序，方向键可以微调列宽', async () => {
  const onSort = await renderTable();
  await act(async () => {
    (container.querySelector('[aria-label="按标题排序"]') as HTMLButtonElement).click();
  });
  expect(onSort).toHaveBeenCalledWith('title');

  const handle = container.querySelector('[aria-label="调整状态列宽"]') as HTMLSpanElement;
  await act(async () => {
    handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
  });
  expect(container.querySelectorAll('col')[1]?.getAttribute('style')).toContain('136');
});
