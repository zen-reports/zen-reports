import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { PAGE_SIZE_OPTIONS, usePagination } from '../src/components/pagination/usePagination';

describe('usePagination', () => {
  it('computes totalPages, currentPage, and start offset from length and page size', () => {
    const { result } = renderHook(() => usePagination(55, 10));

    expect(result.current.totalPages).toBe(6);
    expect(result.current.currentPage).toBe(1);
    expect(result.current.start).toBe(0);
  });

  it('clamps totalPages to 1 when the list is shorter than the page size', () => {
    const { result } = renderHook(() => usePagination(5, 10));

    expect(result.current.totalPages).toBe(1);
    expect(result.current.start).toBe(0);
  });

  it('resets to the first page when the page size changes', () => {
    const { result } = renderHook(() => usePagination(100, 10));

    act(() => {
      result.current.setPage(4);
    });
    expect(result.current.currentPage).toBe(4);
    expect(result.current.start).toBe(30);

    act(() => {
      result.current.changePageSize(PAGE_SIZE_OPTIONS[2]);
    });
    expect(result.current.pageSize).toBe(50);
    expect(result.current.currentPage).toBe(1);
    expect(result.current.start).toBe(0);
  });

  it('defaults the initial page size to 10', () => {
    const { result } = renderHook(() => usePagination(30));

    expect(result.current.pageSize).toBe(10);
  });
});
