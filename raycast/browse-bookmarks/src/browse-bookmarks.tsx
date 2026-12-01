import { useEffect, useMemo, useState } from "react";
import {
  Action,
  ActionPanel,
  Icon,
  List,
  showToast,
  Toast,
} from "@raycast/api";
import { promises as fs } from "fs";
import { homedir } from "os";
import { join } from "path";

const DATA_PATH = join(
  homedir(),
  "Library/Application Support/Bookmark Hub/bookmark-hub.json",
);

const ALL = "__all__";
const UNCATEGORIZED = "__uncategorized__";

interface Bookmark {
  id: string;
  title: string;
  url: string;
  categoryIds: string[];
  updatedAt: number;
}

interface Category {
  id: string;
  name: string;
}

interface Store {
  bookmarks: Bookmark[];
  categories: Category[];
}

export default function BrowseBookmarks() {
  const [store, setStore] = useState<Store | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    (async () => {
      try {
        const raw = await fs.readFile(DATA_PATH, "utf8");
        setStore(JSON.parse(raw));
      } catch {
        await showToast({
          style: Toast.Style.Failure,
          title: "Couldn't read Bookmark Hub data",
          message: "Open Bookmark Hub at least once, then try again.",
        });
      } finally {
        setIsLoading(false);
      }
    })();
  }, []);

  const categoryNameById = useMemo(() => {
    const map = new Map<string, string>();
    store?.categories.forEach((category) =>
      map.set(category.id, category.name),
    );
    return map;
  }, [store]);

  const [categoryFilter, setCategoryFilter] = useState(ALL);

  const bookmarks = useMemo(() => {
    const sorted = [...(store?.bookmarks ?? [])].sort(
      (a, b) => b.updatedAt - a.updatedAt,
    );
    if (categoryFilter === ALL) return sorted;
    if (categoryFilter === UNCATEGORIZED)
      return sorted.filter((b) => b.categoryIds.length === 0);
    return sorted.filter((b) => b.categoryIds.includes(categoryFilter));
  }, [store, categoryFilter]);

  const categoryCounts = useMemo(() => {
    const counts = new Map<string, number>();
    store?.bookmarks.forEach((b) =>
      b.categoryIds.forEach((id) => counts.set(id, (counts.get(id) ?? 0) + 1)),
    );
    return counts;
  }, [store]);

  const sortedCategories = useMemo(
    () =>
      [...(store?.categories ?? [])].sort((a, b) =>
        a.name.localeCompare(b.name),
      ),
    [store],
  );

  return (
    <List
      isLoading={isLoading}
      searchBarPlaceholder="Search bookmarks or type a category name…"
      searchBarAccessory={
        <List.Dropdown
          tooltip="Category"
          value={categoryFilter}
          onChange={setCategoryFilter}
        >
          <List.Dropdown.Item title="All Categories" value={ALL} />
          <List.Dropdown.Item title="Uncategorized" value={UNCATEGORIZED} />
          <List.Dropdown.Section title="Categories">
            {sortedCategories.map((category) => (
              <List.Dropdown.Item
                key={category.id}
                title={`${category.name} (${categoryCounts.get(category.id) ?? 0})`}
                value={category.id}
              />
            ))}
          </List.Dropdown.Section>
        </List.Dropdown>
      }
    >
      {bookmarks.map((bookmark) => {
        const categoryNames = bookmark.categoryIds
          .map((id) => categoryNameById.get(id))
          .filter((name): name is string => Boolean(name));
        return (
          <List.Item
            key={bookmark.id}
            icon={Icon.Bookmark}
            title={bookmark.title || bookmark.url}
            subtitle={bookmark.url}
            accessories={categoryNames.map((name) => ({ tag: name }))}
            keywords={[
              bookmark.url,
              ...categoryNames,
              ...categoryNames.flatMap((n) => n.split(/[\s~]+/)),
            ].filter(Boolean)}
            actions={
              <ActionPanel>
                <Action.OpenInBrowser url={bookmark.url} />
                <Action.CopyToClipboard
                  title="Copy URL"
                  content={bookmark.url}
                />
              </ActionPanel>
            }
          />
        );
      })}
      {!isLoading && bookmarks.length === 0 && (
        <List.EmptyView
          title="No bookmarks yet"
          description="Add one from Bookmark Hub or the Add Bookmark script command."
        />
      )}
    </List>
  );
}
