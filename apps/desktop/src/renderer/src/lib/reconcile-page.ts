/**
 * The server's latest page of a conversation is the truth for the time it covers.
 *
 * Messages shown before it arrives (kept on this computer, or loaded earlier) that fall in
 * that span but are not in the page were deleted while the app was closed or offline: they
 * go. What the page cannot speak for stays: messages newer than it (they arrived live
 * meanwhile), messages still being sent, thread replies, and older history, unless the page
 * says there is nothing before it.
 */
export interface PageItem {
  id: string;
  createdAt: string;
}

export function reconcileWithLatestPage<T extends PageItem>(
  shown: T[],
  page: PageItem[],
  hasMore: boolean,
  options: { pending: (item: T) => boolean; outsidePage?: (item: T) => boolean },
): T[] {
  if (shown.length === 0) return shown;
  const inPage = new Set(page.map((item) => item.id));
  let oldest: string | null = null;
  let newest: string | null = null;
  for (const item of page) {
    if (oldest === null || item.createdAt < oldest) oldest = item.createdAt;
    if (newest === null || item.createdAt > newest) newest = item.createdAt;
  }
  const kept = shown.filter((item) => {
    if (inPage.has(item.id) || options.pending(item) || options.outsidePage?.(item)) return true;
    // An empty last page: the conversation has nothing left.
    if (oldest === null || newest === null) return hasMore;
    if (item.createdAt > newest) return true;
    if (item.createdAt < oldest) return hasMore;
    return false;
  });
  return kept.length === shown.length ? shown : kept;
}
