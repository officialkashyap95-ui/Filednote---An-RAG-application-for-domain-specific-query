
import { useEffect, useRef, useState } from "react";
import {
  BookOpen,
  ChevronDown,
  CircleHelp,
  CircleUserRound,
  ChevronRight,
  Gift,
  LogOut,
  SlidersHorizontal,
  Sparkles,
  FileText,
  GraduationCap,
  Leaf,
  Plus,
  Search,
  Scale,
  Settings2,
  Stethoscope,
  X,
  MoreHorizontal,
  Trash2,
} from "lucide-react";

import type { AuthUser, NotebookDomain } from "../lib/api";
import type { DialogKind } from "../features/workspace/WorkspaceDialogs";

type NotebookListItem = {
  _id: string;
  title: string;
  domain: NotebookDomain;
};

type Props = {
  activeDomain: NotebookDomain;
  activeNotebookId: string;
  notebooks: NotebookListItem[];
  onDomainChange: (domain: NotebookDomain) => void;
  onNotebookChange: (notebookId: string) => void;
  onDeleteNotebook: (notebookId: string) => Promise<void>;
  open: boolean;
  onClose: () => void;
  user: AuthUser;
  onLogout: () => void | Promise<void>;
  signingOut: boolean;
  onOpenDialog: (kind: DialogKind) => void;
  onNotice: (message: string) => void;
};

const domains: {
  id: NotebookDomain;
  name: string;
  icon: typeof GraduationCap;
}[] = [
  { id: "education", name: "Education", icon: GraduationCap },
  { id: "legal", name: "Legal", icon: Scale },
  { id: "agriculture", name: "Agriculture", icon: Leaf },
  { id: "medical", name: "Medical", icon: Stethoscope },
  { id: "universal", name: "Universal", icon: Sparkles },
];

function getInitials(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

export function AppSidebar({
  activeDomain,
  activeNotebookId,
  notebooks,
  onDomainChange,
  onNotebookChange,
  onDeleteNotebook,
  open,
  onClose,
  user,
  onLogout,
  signingOut,
  onOpenDialog,
  onNotice,
}: Props) {
  const [workspaceMenuOpen, setWorkspaceMenuOpen] = useState(false);
  const [domainsOpen, setDomainsOpen] = useState(true);
  const [notebookToDelete, setNotebookToDelete] =
    useState<NotebookListItem | null>(null);
  const [deletingNotebookId, setDeletingNotebookId] = useState<string | null>(
    null
  );
  const [deleteError, setDeleteError] = useState("");

  const workspaceMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handlePointerDown(event: PointerEvent) {
      if (
        workspaceMenuRef.current &&
        !workspaceMenuRef.current.contains(event.target as Node)
      ) {
        setWorkspaceMenuOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setWorkspaceMenuOpen(false);

        if (!deletingNotebookId) {
          setNotebookToDelete(null);
          setDeleteError("");
        }
      }
    }

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [deletingNotebookId]);

  function choose(kind: DialogKind) {
    setWorkspaceMenuOpen(false);
    onOpenDialog(kind);
  }

  async function handleLogoutClick() {
    if (signingOut) return;

    setWorkspaceMenuOpen(false);
    await onLogout();
  }

  function handleCreateNotebook() {
    onOpenDialog("createNotebook");
  }

  function openDeleteConfirmation(notebook: NotebookListItem) {
    setDeleteError("");
    setNotebookToDelete(notebook);
  }

  async function confirmNotebookDeletion() {
    if (!notebookToDelete || deletingNotebookId) return;

    const notebookId = notebookToDelete._id;

    try {
      setDeletingNotebookId(notebookId);
      setDeleteError("");

      await onDeleteNotebook(notebookId);

      setNotebookToDelete(null);
    } catch (error) {
      setDeleteError(
        error instanceof Error
          ? error.message
          : "Unable to delete this notebook. Please try again."
      );
    } finally {
      setDeletingNotebookId(null);
    }
  }

  return (
    <>
      <aside className={`app-sidebar ${open ? "app-sidebar--open" : ""}`}>
        <div className="sidebar-brand">
          <div className="brand-mark">
            <BookOpen size={18} />
          </div>

          <span>fieldnotes</span>

          <button
            className="icon-button mobile-close"
            type="button"
            onClick={onClose}
            aria-label="Close navigation"
          >
            <X size={18} />
          </button>
        </div>

        <div className="sidebar-scroll">
          <button
            className="new-notebook-button"
            type="button"
            onClick={handleCreateNotebook}
          >
            <Plus size={16} />
            <span>New notebook</span>
          </button>

          <nav className="sidebar-nav" aria-label="Main navigation">
            <button
              className="nav-item"
              type="button"
              onClick={() => onOpenDialog("search")}
            >
              <Search size={17} />
              <span>Search</span>
              <kbd>⌘ K</kbd>
            </button>

            <button
              className="nav-item"
              type="button"
              onClick={() => onOpenDialog("notebooks")}
            >
              <FileText size={17} />
              <span>All notebooks</span>
            </button>
          </nav>

          <section className="sidebar-section">
            <div className="section-label">
              <span>Domains</span>

              <button
                type="button"
                aria-label={domainsOpen ? "Collapse domains" : "Expand domains"}
                aria-expanded={domainsOpen}
                onClick={() => setDomainsOpen((current) => !current)}
              >
                <ChevronDown
                  size={14}
                  className={domainsOpen ? "" : "chevron-collapsed"}
                />
              </button>
            </div>

            {domainsOpen &&
              domains.map(({ id, name, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  className={`domain-item ${
                    activeDomain === id ? "is-active" : ""
                  }`}
                  onClick={() => onDomainChange(id)}
                  title={name}
                >
                  <Icon size={17} />
                  <span>{name}</span>
                </button>
              ))}
          </section>

          <section className="sidebar-section notebooks-section">
            <div className="section-label">
              <span>Recent notebooks</span>

              <button
                type="button"
                aria-label="Create notebook"
                onClick={handleCreateNotebook}
              >
                <Plus size={14} />
              </button>
            </div>

            {notebooks.length > 0 ? (
              notebooks.map((notebook, index) => (
                <div className="notebook-row" key={notebook._id}>
                  <button
                    type="button"
                    className={`notebook-item ${
                      activeNotebookId === notebook._id ? "is-active" : ""
                    }`}
                    onClick={() => onNotebookChange(notebook._id)}
                    title={notebook.title}
                  >
                    <span
                      className={`notebook-dot ${
                        index % 3 === 0
                          ? "dot-blue"
                          : index % 3 === 1
                            ? "dot-amber"
                            : "dot-rose"
                      }`}
                    />

                    <span className="notebook-item-title">
                      {notebook.title}
                    </span>
                  </button>

                  <button
                    type="button"
                    className="notebook-delete-trigger"
                    aria-label={`Delete ${notebook.title}`}
                    title="Delete notebook"
                    onClick={() => openDeleteConfirmation(notebook)}
                    disabled={deletingNotebookId === notebook._id}
                  >
                    <MoreHorizontal size={17} />
                  </button>
                </div>
              ))
            ) : (
              <p className="sidebar-empty-state">No notebooks yet</p>
            )}
          </section>
        </div>

        <div className="sidebar-bottom">
          <div className="workspace-menu-container" ref={workspaceMenuRef}>
            {workspaceMenuOpen && (
              <div
                className="workspace-menu-popup"
                role="dialog"
                aria-label="Account menu"
              >
                <button
                  className="account-menu-identity"
                  type="button"
                  onClick={() => choose("profile")}
                >
                  <span className="account-menu-avatar">
                    {getInitials(user.name)}
                  </span>

                  <span className="account-menu-identity-copy">
                    <strong>{user.name}</strong>
                    <small>{user.email}</small>
                  </span>

                  <ChevronRight size={18} />
                </button>

                <div className="account-menu-divider" />

                <button
                  className="workspace-menu-item"
                  type="button"
                  onClick={() => {
                    setWorkspaceMenuOpen(false);
                    onNotice("Plans aren't available yet.");
                  }}
                >
                  <Sparkles size={19} />
                  <span>Explore plans</span>
                </button>

                <button
                  className="workspace-menu-item"
                  type="button"
                  onClick={() => choose("settings")}
                >
                  <SlidersHorizontal size={19} />
                  <span>Personalization</span>
                </button>

                <button
                  className="workspace-menu-item"
                  type="button"
                  onClick={() => choose("profile")}
                >
                  <CircleUserRound size={19} />
                  <span>Profile</span>
                </button>

                <button
                  className="workspace-menu-item"
                  type="button"
                  onClick={() => choose("settings")}
                >
                  <Settings2 size={19} />
                  <span>Settings</span>
                </button>

                <div className="account-menu-divider" />

                <button
                  className="workspace-menu-item"
                  type="button"
                  onClick={() => choose("help")}
                >
                  <CircleHelp size={19} />
                  <span>Help</span>
                  <ChevronRight
                    className="account-menu-trailing"
                    size={17}
                  />
                </button>

                <button
                  className="workspace-menu-item"
                  type="button"
                  onClick={handleLogoutClick}
                  disabled={signingOut}
                >
                  <LogOut size={19} />
                  <span>
                    {signingOut ? "Logging out..." : "Log out"}
                  </span>
                </button>

                <button
                  className="account-menu-offer"
                  type="button"
                  onClick={() => choose("help")}
                >
                  <Gift size={18} />
                  <span>Explore Fieldnotes features</span>
                </button>
              </div>
            )}

            <button
              type="button"
              className={`user-profile ${
                workspaceMenuOpen ? "user-profile--open" : ""
              }`}
              aria-expanded={workspaceMenuOpen}
              aria-haspopup="dialog"
              onClick={() =>
                setWorkspaceMenuOpen((current) => !current)
              }
            >
              <span className="user-avatar">{getInitials(user.name)}</span>

              <span className="user-profile-info">
                <strong>{user.name}</strong>
                <small>Personal account</small>
              </span>

              <ChevronDown
                size={18}
                className={`workspace-chevron ${
                  workspaceMenuOpen ? "workspace-chevron--open" : ""
                }`}
              />
            </button>
          </div>
        </div>
      </aside>

      {notebookToDelete && (
        <div
          className="notebook-delete-backdrop"
          onMouseDown={(event) => {
            if (
              event.target === event.currentTarget &&
              !deletingNotebookId
            ) {
              setNotebookToDelete(null);
              setDeleteError("");
            }
          }}
        >
          <div
            className="notebook-delete-dialog"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="delete-notebook-title"
            aria-describedby="delete-notebook-description"
          >
            <div className="notebook-delete-icon">
              <Trash2 size={21} />
            </div>

            <h2 id="delete-notebook-title">Delete notebook?</h2>

            <p id="delete-notebook-description">
              Are you sure you want to delete{" "}
              <strong>"{notebookToDelete.title}"</strong>?
              <br />
              This will permanently delete the notebook, all its uploaded
              sources, and its conversations. This action cannot be undone.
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
                  setNotebookToDelete(null);
                  setDeleteError("");
                }}
                disabled={!!deletingNotebookId}
              >
                Cancel
              </button>

              <button
                type="button"
                className="notebook-delete-confirm"
                onClick={confirmNotebookDeletion}
                disabled={!!deletingNotebookId}
              >
                {deletingNotebookId ? "Deleting..." : "Delete notebook"}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
