// Lightweight in-memory handoff for Files selected right before navigating to the full-page Create view
let pendingFiles: File[] = [];

export function setPendingCreateFiles(files: File[]): void {
  pendingFiles = files;
}

export function consumePendingCreateFiles(): File[] {
  const copy = pendingFiles;
  pendingFiles = [];
  return copy;
}
