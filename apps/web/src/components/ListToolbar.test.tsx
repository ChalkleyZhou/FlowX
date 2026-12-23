// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { ListToolbar } from './ListToolbar';

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = '';
});

it('把名称搜索放在顶部，并让筛选控件在第二层灵活换行', async () => {
  await act(async () => {
    root.render(
      <ListToolbar
        search={<input aria-label="搜索" />}
        filters={(
          <>
            <button type="button">按状态筛选</button>
            <button type="button">查询</button>
          </>
        )}
      />,
    );
  });

  const toolbar = container.querySelector('[data-list-toolbar]') as HTMLElement;
  const search = container.querySelector('[data-list-toolbar-search]') as HTMLElement;
  const searchRow = container.querySelector('[data-list-toolbar-search-row]') as HTMLElement;
  const filterSection = container.querySelector('[data-list-toolbar-filters]') as HTMLElement;
  const filterBar = filterSection.lastElementChild as HTMLElement;

  expect(toolbar.className).toContain('min-w-0');
  expect(toolbar.getAttribute('role')).toBe('search');
  expect(search.className).toContain('flex-1');
  expect(searchRow.className).toContain('border-b');
  expect(search.querySelector('svg')).not.toBeNull();
  expect(filterSection.className).toContain('pt-3');
  expect(filterSection.textContent).toContain('筛选');
  expect(filterBar.className).toContain('flex');
  expect(filterBar.className).toContain('w-full');
  expect(filterBar.className).toContain('min-w-0');
  expect(filterBar.className).toContain('220px');
  expect(filterBar.className).toContain('280px');
});

it('只有搜索和查询操作时，操作跟在搜索同一行', async () => {
  await act(async () => {
    root.render(
      <ListToolbar
        search={<input aria-label="搜索" />}
        actions={<button type="button">查询</button>}
      />,
    );
  });

  const toolbar = container.querySelector('[data-list-toolbar]') as HTMLElement;
  const actions = container.querySelector('[data-list-toolbar-actions]') as HTMLElement;
  expect(toolbar.querySelector('[data-list-toolbar-filters]')).toBeNull();
  expect(actions.textContent).toContain('查询');
});

it('只有筛选条件时仍保持完整的筛选分组', async () => {
  await act(async () => {
    root.render(<ListToolbar filters={<button type="button">按状态筛选</button>} />);
  });

  const toolbar = container.querySelector('[data-list-toolbar]') as HTMLElement;
  expect(toolbar.querySelector('[data-list-toolbar-search]')).toBeNull();
  expect(toolbar.querySelector('[data-list-toolbar-filters]')?.textContent).toContain('筛选');
});
