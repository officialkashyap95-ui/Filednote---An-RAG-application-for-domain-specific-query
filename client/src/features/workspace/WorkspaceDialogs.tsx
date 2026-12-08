
import { useEffect, useRef, useState, type ReactNode } from "react";
import { FileText, Search, X } from "lucide-react";
import type { AuthUser, NotebookDomain } from "../../lib/api";
import type { SourceDocument } from "../../types";

export type DialogKind =
  | "search"
  | "notebooks"
  | "settings"
  | "profile"
  | "help"
  | "paste"
  | "createNotebook";

export type AnswerSettings = {
  showCitations: boolean;
  enterToSend: boolean;
};

function Modal({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }

    document.addEventListener("keydown", onKey);

    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="modal" role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          <h2>{title}</h2>

          <button
            type="button"
            className="icon-button"
            aria-label="Close"
            onClick={onClose}
          >
            <X size={18} />
          </button>
        </div>

        {children}
      </div>
    </div>
  );
}

type NotebookListItem = {
  _id: string;
  title: string;
  domain: NotebookDomain;
};

type SearchProps = {
  mode: "search" | "notebooks";
  notebooks: NotebookListItem[];
  sources: SourceDocument[];
  activeNotebookId: string;
  onOpenNotebook: (notebookId: string) => void;
  onOpenSource: (id: string) => void;
  onClose: () => void;
};

export function SearchDialog({
  mode,
  notebooks,
  sources,
  activeNotebookId,
  onOpenNotebook,
  onOpenSource,
  onClose,
}: SearchProps) {
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const q = query.trim().toLowerCase();

  const matchedNotebooks = notebooks.filter((notebook) =>
    notebook.title.toLowerCase().includes(q),
  );

  const matchedSources =
    mode === "search"
      ? sources.filter((source) =>
          source.name.toLowerCase().includes(q),
        )
      : [];

  const empty =
    matchedNotebooks.length === 0 && matchedSources.length === 0;

  function openFirst() {
    if (matchedNotebooks[0]) {
      onOpenNotebook(matchedNotebooks[0]._id);
    } else if (matchedSources[0]) {
      onOpenSource(matchedSources[0].id);
    }
  }

  return (
    <Modal
      title={mode === "search" ? "Search" : "All notebooks"}
      onClose={onClose}
    >
      <label className="modal-search">
        <Search size={16} />

        <input
          ref={inputRef}
          value={query}
          placeholder={
            mode === "search"
              ? "Search notebooks and sources"
              : "Find a notebook"
          }
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") openFirst();
          }}
        />
      </label>

      <div className="modal-results">
        {matchedNotebooks.length > 0 && (
          <>
            {mode === "search" && (
              <p className="modal-group">Notebooks</p>
            )}

            {matchedNotebooks.map((notebook) => (
              <button
                key={notebook._id}
                type="button"
                className={`modal-result ${
                  notebook._id === activeNotebookId ? "is-active" : ""
                }`}
                onClick={() => onOpenNotebook(notebook._id)}
              >
                <FileText size={16} />
                <span>{notebook.title}</span>
                <small>{notebook.domain}</small>
              </button>
            ))}
          </>
        )}

        {matchedSources.length > 0 && (
          <>
            <p className="modal-group">Sources</p>

            {matchedSources.map((source) => (
              <button
                key={source.id}
                type="button"
                className="modal-result"
                onClick={() => onOpenSource(source.id)}
              >
                <FileText size={16} />
                <span>{source.name}</span>
              </button>
            ))}
          </>
        )}

        {empty && (
          <p className="modal-empty">
            Nothing matches “{query}”.
          </p>
        )}
      </div>
    </Modal>
  );
}

export function SettingsDialog({
  settings,
  onChange,
  onClose,
}: {
  settings: AnswerSettings;
  onChange: (next: AnswerSettings) => void;
  onClose: () => void;
}) {
  return (
    <Modal title="Answer settings" onClose={onClose}>
      <label className="setting-row">
        <span>
          <strong>Show source references</strong>
          <small>Display the citation chips under each answer.</small>
        </span>

        <input
          type="checkbox"
          role="switch"
          checked={settings.showCitations}
          onChange={(event) =>
            onChange({
              ...settings,
              showCitations: event.target.checked,
            })
          }
        />
      </label>

      <label className="setting-row">
        <span>
          <strong>Press Enter to send</strong>
          <small>
            When off, Enter adds a new line and you send with the button.
          </small>
        </span>

        <input
          type="checkbox"
          role="switch"
          checked={settings.enterToSend}
          onChange={(event) =>
            onChange({
              ...settings,
              enterToSend: event.target.checked,
            })
          }
        />
      </label>
    </Modal>
  );
}

export function ProfileDialog({
  user,
  onClose,
}: {
  user: AuthUser;
  onClose: () => void;
}) {
  return (
    <Modal title="Profile" onClose={onClose}>
      <dl className="profile-list">
        <div>
          <dt>Name</dt>
          <dd>{user.name}</dd>
        </div>

        <div>
          <dt>Email</dt>
          <dd>{user.email}</dd>
        </div>

        <div>
          <dt>Account</dt>
          <dd>Personal</dd>
        </div>
      </dl>
    </Modal>
  );
}

export function HelpDialog({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="Help" onClose={onClose}>
      <p className="modal-text">
        Add documents to a notebook, ask questions about them, and open the
        source reference under an answer to see where it came from.
      </p>

      <dl className="shortcut-list">
        <div>
          <dt>Search notebooks and sources</dt>
          <dd>
            <kbd>⌘ K</kbd> or <kbd>Ctrl K</kbd>
          </dd>
        </div>

        <div>
          <dt>Send a message</dt>
          <dd>
            <kbd>Enter</kbd>
          </dd>
        </div>

        <div>
          <dt>New line in a message</dt>
          <dd>
            <kbd>Shift Enter</kbd>
          </dd>
        </div>

        <div>
          <dt>Close a dialog or menu</dt>
          <dd>
            <kbd>Esc</kbd>
          </dd>
        </div>
      </dl>
    </Modal>
  );
}

export function PasteDialog({
  onAdd,
  onClose,
}: {
  onAdd: (title: string, text: string) => void;
  onClose: () => void;
}) {
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");

  return (
    <Modal title="Paste text" onClose={onClose}>
      <div className="modal-form">
        <label>
          Title
          <input
            value={title}
            placeholder="Untitled note"
            maxLength={80}
            onChange={(event) => setTitle(event.target.value)}
          />
        </label>

        <label>
          Text
          <textarea
            value={text}
            rows={8}
            placeholder="Paste your notes or an excerpt here"
            onChange={(event) => setText(event.target.value)}
          />
        </label>

        <div className="modal-actions">
          <button
            type="button"
            className="modal-secondary"
            onClick={onClose}
          >
            Cancel
          </button>

          <button
            type="button"
            className="modal-primary"
            disabled={!text.trim()}
            onClick={() =>
              onAdd(title.trim() || "Untitled note", text.trim())
            }
          >
            Add source
          </button>
        </div>
      </div>
    </Modal>
  );
}

export function CreateNotebookDialog({
  defaultDomain,
  onCreate,
  onClose,
}: {
  defaultDomain: NotebookDomain;
  onCreate: (data: {
    title: string;
    description: string;
    domain: NotebookDomain;
  }) => Promise<void>;
  onClose: () => void;
}) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [domain, setDomain] = useState<NotebookDomain>(defaultDomain);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function handleCreate() {
    if (!title.trim()) {
      setError("Please enter a notebook name.");
      return;
    }

    try {
      setLoading(true);
      setError("");

      await onCreate({
        title: title.trim(),
        description: description.trim(),
        domain,
      });
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to create notebook. Please try again.",
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <Modal title="Create notebook" onClose={onClose}>
      <div className="modal-form">
        <label>
          Notebook name
          <input
            value={title}
            maxLength={120}
            placeholder="e.g. Computer Networks"
            onChange={(event) => setTitle(event.target.value)}
          />
        </label>

        <label>
          Description (optional)
          <textarea
            value={description}
            maxLength={500}
            rows={3}
            placeholder="What will this notebook contain?"
            onChange={(event) => setDescription(event.target.value)}
          />
        </label>

        <label>
          Domain
          <select
            value={domain}
            onChange={(event) =>
              setDomain(event.target.value as NotebookDomain)
            }
          >
            <option value="education">Education</option>
            <option value="legal">Legal</option>
            <option value="medical">Medical</option>
            <option value="agriculture">Agriculture</option>
            <option value="universal">Universal</option>
          </select>
        </label>

        {error && <p className="modal-error">{error}</p>}

        <div className="modal-actions">
          <button
            type="button"
            className="modal-secondary"
            onClick={onClose}
            disabled={loading}
          >
            Cancel
          </button>

          <button
            type="button"
            className="modal-primary"
            disabled={!title.trim() || loading}
            onClick={handleCreate}
          >
            {loading ? "Creating..." : "Create notebook"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
