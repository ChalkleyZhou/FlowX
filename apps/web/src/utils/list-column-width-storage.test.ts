// @vitest-environment jsdom
import { beforeEach, expect, it } from 'vitest';
import {
  defaultListColumnWidths,
  listColumnWidthStorageKey,
  readListColumnHidden,
  readListColumnWidths,
  writeListColumnHidden,
  writeListColumnWidths,
} from './list-column-width-storage';

const columns = [
  { id: 'title', defaultWidth: 240, minWidth: 120, maxWidth: 480 },
  { id: 'status', defaultWidth: 120, minWidth: 96 },
];

beforeEach(() => {
  window.localStorage.clear();
});

it('损坏或越界的列宽缓存回退到默认值并按用户组织隔离', () => {
  expect(readListColumnWidths('bugs', columns, 'u1', 'o1')).toEqual(defaultListColumnWidths(columns));
  window.localStorage.setItem(listColumnWidthStorageKey('bugs', 'u1', 'o1'), '{');
  expect(readListColumnWidths('bugs', columns, 'u1', 'o1').title).toBe(240);

  writeListColumnWidths('bugs', { title: 9999, status: 40 }, 'u1', 'o1');
  expect(readListColumnWidths('bugs', columns, 'u1', 'o1')).toEqual({ title: 480, status: 96 });
  expect(readListColumnWidths('bugs', columns, 'u2', 'o1').title).toBe(240);
});

it('隐藏列缓存按用户组织隔离，且不会清掉已保存列宽', () => {
  writeListColumnWidths('bugs', { title: 300, status: 120 }, 'u1', 'o1');
  writeListColumnHidden('bugs', ['status', 'missing'], 'u1', 'o1');
  expect(readListColumnHidden('bugs', ['title', 'status'], 'u1', 'o1')).toEqual(['status']);
  expect(readListColumnWidths('bugs', columns, 'u1', 'o1').title).toBe(300);
  expect(readListColumnHidden('bugs', ['title', 'status'], 'u2', 'o1')).toEqual([]);
});
