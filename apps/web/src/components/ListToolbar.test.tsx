// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { ListQueryActions } from './ListQueryActions';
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
            <ListQueryActions onQuery={() => undefined} />
          </>
        )}
      />,
    );
  });

  const toolbar = container.querySelector('[data-list-toolbar]') as HTMLElement;
  const search = container.querySelector('[data-list-toolbar-search]') as HTMLElement;
  const filterSection = container.querySelector('[data-list-toolbar-filters]') as HTMLElement;
  const filterBar = filterSection.lastElementChild as HTMLElement;

  expect(toolbar.className).toContain('min-w-0');
  expect(toolbar.getAttribute('role')).toBe('search');
  expect(search.className).toContain('w-full');
  expect(search.querySelector('svg')).not.toBeNull();
  expect(filterSection.children).toHaveLength(1);
  expect(filterSection.firstElementChild).toBe(filterBar);
  expect(filterBar.className).toContain('grid');
  expect(filterBar.className).toContain('w-full');
  expect(filterBar.className).toContain('min-w-0');
  expect(filterBar.className).toContain('184px');
  expect(filterBar.className).toContain('1fr');
  expect(filterBar.querySelector('[data-list-query-actions]')?.className).toContain('min-w-[184px]');
});

it('搜索和查询操作都存在时，搜索进入等宽网格，操作保持独立操作区', async () => {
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
  expect(toolbar.querySelector('[data-list-toolbar-filters]')).not.toBeNull();
  expect(toolbar.querySelector('[data-list-toolbar-search]')).not.toBeNull();
  expect(actions.textContent).toContain('查询');
});

it('只有筛选条件时仍保持完整的筛选分组', async () => {
  await act(async () => {
    root.render(<ListToolbar filters={<button type="button">按状态筛选</button>} />);
  });

  const toolbar = container.querySelector('[data-list-toolbar]') as HTMLElement;
  expect(toolbar.querySelector('[data-list-toolbar-search]')).toBeNull();
  expect(toolbar.querySelector('[data-list-toolbar-filters]')?.children).toHaveLength(1);
});
