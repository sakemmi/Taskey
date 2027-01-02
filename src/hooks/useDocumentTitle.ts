import { useEffect } from 'react';

export function useDocumentTitle(title: string): void {
  useEffect(() => {
    document.title = title ? `${title} · Taski` : 'Taski — задачи по ссылке';
  }, [title]);
}
