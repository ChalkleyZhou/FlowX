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

it('搜索和筛选分成两行，筛选条占满宽度并允许换行', async () => {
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

  const toolbar = container.firstElementChild as HTMLElement;
  const stack = toolbar.firstElementChild as HTMLElement;
  const searchRow = stack.firstElementChild as HTMLElement;
  const search = searchRow.firstElementChild as HTMLElement;
  const filterBar = stack.lastElementChild as HTMLElement;

  expect(toolbar.className).toContain('min-w-0');
  expect(stack.className).toContain('flex-col');
  expect(search.className).toContain('w-[min(100%,440px)]');
  expect(filterBar.className).toContain('grid');
  expect(filterBar.className).toContain('w-full');
  expect(filterBar.className).toContain('min-w-0');
  expect(filterBar.className).toContain('180px');
  expect(filterBar.className).not.toContain('flex-none');
  expect(filterBar.className).not.toContain('inline-flex');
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

  const stack = container.firstElementChild?.firstElementChild as HTMLElement;
  expect(stack.children).toHaveLength(1);
  expect(stack.textContent).toContain('查询');
});
