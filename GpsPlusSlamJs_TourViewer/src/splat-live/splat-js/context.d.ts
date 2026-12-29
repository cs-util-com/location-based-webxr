export interface GpuContext {
  readonly device: {
    readonly queue: { onSubmittedWorkDone(): Promise<unknown> };
    addEventListener(
      type: "uncapturederror",
      listener: (event: { readonly error?: Partial<Error> }) => void,
    ): void;
  };
  /** The device was taken away, perhaps before `onLost` was set. */
  lost: boolean;
  /** The device was taken away. */
  onLost?: (info: { readonly message?: string } | undefined) => void;
  dispose(): void;
}
export function createGpu(): Promise<GpuContext>;
