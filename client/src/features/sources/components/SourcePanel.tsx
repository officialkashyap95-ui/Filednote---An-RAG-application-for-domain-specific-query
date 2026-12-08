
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
  const [sourceToDelete, setSourceToDelete] =
    useState<SourceDocument | null>(null);

  const [deletingSourceId, setDeletingSourceId] =
    useState<string | null>(null);

  const [deleteError, setDeleteError] = useState("");

  function openDeleteConfirmation(source: SourceDocument) {
    setDeleteError("");
    setSourceToDelete(source);
  }

  async function confirmSourceDeletion() {
    if (!sourceToDelete || deletingSourceId) return;

    const sourceId = sourceToDelete.id;

    try {
      setDeletingSourceId(sourceId);
      setDeleteError("");

      await api<{ message: string }>(
        `/api/sources/${encodeURIComponent(sourceId)}`,
        {
          method: "DELETE",
        },
      );

      onRemove(sourceId);
      setSourceToDelete(null);
    } catch (error) {
      setDeleteError(
        error instanceof Error
          ? error.message
          : "Unable to delete this source. Please try again.",
      );
    } finally {
      setDeletingSourceId(null);
    }
  }

  return (
    <>
      <div className={`source-list ${sources.length === 0 ? "source-list--empty" : ""}`}>
        {sources.length > 0 ? (
          sources.map((source) => {
            const isActive = source.id === activeSourceId;
            const isDeleting = deletingSourceId === source.id;

            return (
              <div
                key={source.id}
                className={`source-item ${isActive ? "is-active" : ""}`}
              >
                <button
                  type="button"
                  className="source-select"
                  onClick={() => onSelect(source.id)}
                  disabled={deletingSourceId !== null}
                  aria-current={isActive ? "true" : undefined}
                >
                  <span className={`file-icon file-icon--${source.color}`}>
                    {source.type}
                  </span>

                  <span className="source-item-text">
                    <strong title={source.name}>{source.name}</strong>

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
                  onClick={() => openDeleteConfirmation(source)}
                >
                  <Trash2 size={15} />
                </button>
              </div>
            );
          })
        ) : (
          <div className="sources-empty">
            <FileType size={20} />
            <strong>No matching sources</strong>
            <span>Try another search term.</span>
          </div>
        )}
      </div>

      {sourceToDelete && (
        <div
          className="notebook-delete-backdrop"
          onMouseDown={(event) => {
            if (
              event.target === event.currentTarget &&
              !deletingSourceId
            ) {
              setSourceToDelete(null);
              setDeleteError("");
            }
          }}
        >
          <div
            className="notebook-delete-dialog"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="delete-source-title"
            aria-describedby="delete-source-description"
          >
            <div className="notebook-delete-icon">
              <Trash2 size={21} />
            </div>

            <h2 id="delete-source-title">Delete source?</h2>

            <p id="delete-source-description">
              Are you sure you want to delete{" "}
              <strong>"{sourceToDelete.name}"</strong>?
              <br />
              This will permanently remove the original file, its processed
              chunks, and its search data. This action cannot be undone.
            </p>

            {deleteError && (
              <p className="notebook-delete-error" role="alert">
                {deleteError}
              </p>
            )}

            <div className="notebook-delete-actions">
              <button
                type="button"
                className="notebook-delete-cancel"
                onClick={() => {
                  setSourceToDelete(null);
                  setDeleteError("");
                }}
                disabled={!!deletingSourceId}
              >
                Cancel
              </button>

              <button
                type="button"
                className="notebook-delete-confirm"
                onClick={confirmSourceDeletion}
                disabled={!!deletingSourceId}
              >
                {deletingSourceId ? "Deleting..." : "Delete source"}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
