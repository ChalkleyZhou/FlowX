// @vitest-environment jsdom
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PagedMultiSelect } from './PagedMultiSelect';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

function Demo({ loadPage }: { loadPage: (query: { page: number; pageSize: number; q?: string }) => Promise<{ items: Array<{ id: string; name: string }>; page: number; pageSize: number; total: number; totalPages: number }> }) {
  const [values, setValues] = useState<string[]>([]);
  return <><PagedMultiSelect values={values} onValuesChange={setValues} loadPage={loadPage} label="按负责人筛选" placeholder="全部负责人" /><output>{values.join(',')}</output></>;
}

it('打开后只取第一页，滚动加载下一页且不显示分页按钮，已选项可连续勾选', async () => {
  const loadPage = vi.fn(async ({ page }: { page: number; pageSize: number; q?: string }) => ({
    items: [{ id: `u${page}`, name: `成员${page}` }],
    page,
    pageSize: 20,
    total: 41,
    totalPages: 3,
  }));
  await act(async () => root.render(<Demo loadPage={loadPage} />));
  expect(loadPage).not.toHaveBeenCalled();
  await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="按负责人筛选"]')!.click());
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
  expect(loadPage).toHaveBeenCalledTimes(1);
  expect(loadPage).toHaveBeenLastCalledWith({ page: 1, pageSize: 20, q: undefined });
  expect(container.textContent).toContain('成员1');
  expect(container.textContent).not.toContain('上一页');
  expect(container.textContent).not.toContain('下一页');
  await act(async () => container.querySelector<HTMLButtonElement>('[role="checkbox"]')!.click());
  expect(container.querySelector('output')?.textContent).toBe('u1');
  const list = container.querySelector('[aria-label="按负责人筛选选项"]')!;
  await act(async () => {
    list.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 40 }));
    list.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 40 }));
  });
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
  expect(loadPage).toHaveBeenLastCalledWith({ page: 2, pageSize: 20, q: undefined });
  expect(container.textContent).toContain('成员1');
  expect(container.textContent).toContain('成员2');
  await act(async () => Array.from(container.querySelectorAll<HTMLButtonElement>('[role="checkbox"]')).find(button => button.textContent?.includes('成员2'))!.click());
  expect(container.querySelector('output')?.textContent).toBe('u1,u2');
  expect(container.querySelector('[role="dialog"]')).not.toBeNull();
});
