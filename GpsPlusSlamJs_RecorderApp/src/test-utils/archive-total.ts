import { DecompressionBudget } from 'gps-plus-slam-app-framework/storage';
import { onTestFinished, vi } from 'vitest';

/** Keep real stream accounting while crossing the total with a tiny zip. */
export function limitNextArchiveTotal(maxTotalBytes: number): void {
  const forArchive = DecompressionBudget.forArchive.bind(DecompressionBudget);
  const factory = vi
    .spyOn(DecompressionBudget, 'forArchive')
    .mockImplementationOnce((size, limits) =>
      forArchive(size, { ...limits, maxTotalBytes })
    );
  onTestFinished(() => {
    factory.mockRestore();
  });
}
