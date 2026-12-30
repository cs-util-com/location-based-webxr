/**
 * Takes a chosen recording into memory before it is read. A zip is read in
 * hundreds of small pieces, and Android answers each one for a file picked on
 * the phone only after a while; for one in memory it is there at once.
 *
 * @see file-in-memory.ts.md
 */

/** Larger ones stay where they are, bytes: a phone needs its memory for the
 *  training. */
const LARGEST = 200e6;

/** The same file, in memory; itself where it is too large or cannot be read,
 *  so that its reader says what is wrong with it. */
export async function inMemory(file: Blob, largest = LARGEST): Promise<Blob> {
  if (file.size > largest) return file;
  try {
    const bytes = await file.arrayBuffer();
    const { type } = file;
    return file instanceof File
      ? new File([bytes], file.name, { type, lastModified: file.lastModified })
      : new Blob([bytes], { type });
  } catch {
    return file;
  }
}
