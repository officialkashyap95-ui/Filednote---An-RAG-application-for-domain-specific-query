
import { useState } from "react";
import { FileType, Trash2 } from "lucide-react";
import type { SourceDocument } from "../../../types";
import { api } from "../../../lib/api";

type Props = {
  sources: SourceDocument[];
  activeSourceId: string;
  onSelect: (id: string) => void;
  onRemove: (id: string) => void;
};

export function SourcePanel({
  sources,
  activeSourceId,
  onSelect,
  onRemove,
}: Props) {
  const [deletingSourceId, setDeletingSourceId] =
    useState<string | null>(null);

  async function handleRemove(source: SourceDocument) {
    if (deletingSourceId) return;

    const confirmed = window.confirm(
      `Permanently delete "${source.name}"?\n\nThis will remove the original file, its processed chunks, and its search data. This action cannot be undone.`,
    );

    if (!confirmed) return;

    setDeletingSourceId(source.id);

    try {
      await api<{ message: string }>(
        `/api/sources/${encodeURIComponent(source.id)}`,
        {
          method: "DELETE",
        },
      );

      // Update the visible list only after backend confirmation.
      onRemove(source.id);
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Unable to delete this source. Please try again.";

      window.alert(message);
    } finally {
      setDeletingSourceId(null);
    }
  }

  if (sources.length === 0) {
    return (
      <div className="source-list source-list--empty">
        <div className="sources-empty">
          <FileType size={20} />
          <strong>No matching sources</strong>
          <span>Try another search term.</span>
        </div>
      </div>
    );
  }

  return (
    <div className="source-list">
      {sources.map((source) => {
        const isDeleting = deletingSourceId === source.id;

        return (
          <div
            key={source.id}
            className={`source-item ${
              source.id === activeSourceId ? "is-active" : ""
            }`}
          >
            <button
              type="button"
              className="source-select"
              onClick={() => onSelect(source.id)}
            >
              <span className={`file-icon file-icon--${source.color}`}>
                {source.type}
              </span>

              <span className="source-item-text">
                <strong>{source.name}</strong>
                <span>
                  {source.type}
                  {source.pages ? ` · ${source.pages} pages` : ""}
                </span>
              </span>
            </button>

            <button
              type="button"
              className="source-remove"
              aria-label={`Delete ${source.name}`}
              title={isDeleting ? "Deleting source…" : "Delete source"}
              disabled={deletingSourceId !== null}
              onClick={() => void handleRemove(source)}
            >
              <Trash2 size={15} />
            </button>
          </div>
        );
      })}
    </div>
  );
}
