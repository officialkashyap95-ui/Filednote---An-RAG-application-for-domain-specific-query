
import { useEffect, useMemo, useRef, useState } from "react";
import {
  BookOpen,
  Check,
  FileSearch,
  FileText,
  GraduationCap,
  Menu,
  PanelRightClose,
  Search,
  Settings2,
  X,
  ArrowUpRight,
  GripVertical,
} from "lucide-react";
import "./WorkspacePage.css";
import { AppSidebar } from "../layouts/AppSidebar";
import { NotebookHeader } from "../features/notebooks/components/NotebookHeader";
import { ChatMessageList } from "../features/chat/components/ChatMessageList";
import { ChatComposer } from "../features/chat/components/ChatComposer";
import { SourcePanel } from "../features/sources/components/SourcePanel";
import {
  HelpDialog,
  PasteDialog,
  ProfileDialog,
  SearchDialog,
  SettingsDialog,
  type AnswerSettings,
  type DialogKind,
} from "../features/workspace/WorkspaceDialogs";
import { AddSourceMenu } from "../features/sources/components/AddSourceMenu";
import { api, uploadFile, type AuthUser } from "../lib/api";
import type { ChatMessage, Citation, SourceDocument } from "../types";

type WorkspacePageProps = {
  user: AuthUser;
  onLogout: () => void | Promise<void>;
  signingOut: boolean;
};

type NotebookRecord = {
  _id: string;
  title: string;
  domain: string;
};

type BackendSource = {
  id: string;
  notebookId: string;
  originalFilename: string;
  mimeType: string;
  fileSize: number;
  checksumSha256: string;
  processingStatus: string;
  extractionStatus: string;
  createdAt: string;
};

type NotebookSourcesResponse = {
  sources: BackendSource[];
  count: number;
};

type UploadSourceResponse = {
  message: string;
  source: BackendSource;
  ingestionJob: {
    id: string;
    status: string;
    progress: number;
  };
};

type ResizeTarget = "sidebar" | "sources";

type DragState = {
  target: ResizeTarget;
  startX: number;
  startWidth: number;
};

// Convert backend source records into the format used by SourcePanel.
function mapBackendSources(
  backendSources: BackendSource[],
): SourceDocument[] {
  const colors: SourceDocument["color"][] = [
    "blue",
    "amber",
    "rose",
  ];

  return backendSources.map((source, index) => {
    const extension = source.originalFilename
      .split(".")
      .pop()
      ?.toLowerCase();

    const type: SourceDocument["type"] =
      extension === "pdf"
        ? "PDF"
        : extension === "docx"
          ? "DOCX"
          : "TXT";

    const createdDate = new Date(source.createdAt);
    const today = new Date();
    const yesterday = new Date();

    yesterday.setDate(today.getDate() - 1);

    let added = `Added ${createdDate.toLocaleDateString()}`;

    if (createdDate.toDateString() === today.toDateString()) {
      added = "Added today";
    } else if (
      createdDate.toDateString() === yesterday.toDateString()
    ) {
      added = "Added yesterday";
    }

    return {
      id: source.id,
      name: source.originalFilename,
      type,
      pages: 0,
      added,
      color: colors[index % colors.length],
      excerpt:
        source.processingStatus === "uploaded"
          ? "Uploaded successfully. Document processing is pending."
          : `Processing status: ${source.processingStatus}`,
    };
  });
}

const initialMessages: ChatMessage[] = [
  {
    id: "m1",
    role: "assistant",
    content:
      "Hi! I’m ready to help you study these materials. Ask a question, compare concepts, or request concise revision notes. I’ll show the source references available in this demo workspace.",
    time: "2:41 PM",
  },
  {
    id: "m2",
    role: "user",
    content:
      "What are the key components of a data communication system?",
    time: "2:42 PM",
  },
  {
    id: "m3",
    role: "assistant",
    content: "A data communication system has **five key components**:",
    bullets: [
      {
        title: "Sender",
        detail: "The device that creates and sends the data.",
      },
      {
        title: "Receiver",
        detail: "The device that receives the data.",
      },
      {
        title: "Message",
        detail:
          "The information being communicated, such as text, audio, or video.",
      },
      {
        title: "Transmission medium",
        detail:
          "The path through which data travels, such as a cable or wireless signal.",
      },
      {
        title: "Protocol",
        detail: "The rules that govern how devices exchange data.",
      },
    ],
    ending:
      "These components work together to transfer information from one device to another.",
    citations: [
      {
        id: "c1",
        label: "Source 1 · page 3",
        sourceId: "s1",
        quote:
          "Data communication is the exchange of data between two devices through some form of transmission medium.",
      },
      {
        id: "c2",
        label: "Source 2 · page 2",
        sourceId: "s2",
        quote:
          "A protocol defines the rules that both the sender and receiver must follow to communicate.",
      },
    ],
    time: "2:42 PM",
  },
];

export default function WorkspacePage({
  user,
  onLogout,
  signingOut,
}: WorkspacePageProps) {
  const [activeDomain, setActiveDomain] = useState("Education");

  // Real notebooks fetched from the backend.
  const [notebooks, setNotebooks] = useState<NotebookRecord[]>([]);
  const [activeNotebookId, setActiveNotebookId] = useState("");
  const [activeNotebook, setActiveNotebook] = useState("");

  // Sources now come from the backend instead of hardcoded sample files.
  const [sources, setSources] = useState<SourceDocument[]>([]);
  const [sourcesReloadKey, setSourcesReloadKey] = useState(0);

  const [messages, setMessages] = useState(initialMessages);
  const [draft, setDraft] = useState("");

  const [selectedCitation, setSelectedCitation] =
    useState<Citation | null>(null);

  const [sourcePanelOpen, setSourcePanelOpen] = useState(
    () => !window.matchMedia("(max-width: 850px)").matches
  );

  useEffect(() => {
    const mediaQuery = window.matchMedia("(max-width: 850px)");

    const handleScreenChange = (event: MediaQueryListEvent) => {
      setSourcePanelOpen(!event.matches);
    };

    mediaQuery.addEventListener("change", handleScreenChange);

    return () => {
      mediaQuery.removeEventListener("change", handleScreenChange);
    };
  }, []);

  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [sourceSearch, setSourceSearch] = useState("");
  const [activeSourceId, setActiveSourceId] = useState("");
  const [toast, setToast] = useState("");
  const [dialog, setDialog] = useState<DialogKind | null>(null);

  const [settings, setSettings] = useState<AnswerSettings>({
    showCitations: true,
    enterToSend: true,
  });

  const [sidebarWidth, setSidebarWidth] = useState(248);
  const [sourcePanelWidth, setSourcePanelWidth] = useState(305);
  const [isResizing, setIsResizing] = useState(false);

  const dragRef = useRef<DragState | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );

  const activeSource = sources.find(
    (source) => source.id === activeSourceId,
  );

  const filteredSources = useMemo(
    () =>
      sources.filter((source) =>
        source.name.toLowerCase().includes(sourceSearch.toLowerCase()),
      ),
    [sources, sourceSearch],
  );

  function showToast(message: string) {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }

    setToast(message);

    toastTimerRef.current = setTimeout(() => {
      setToast("");
      toastTimerRef.current = null;
    }, 2800);
  }

  // Load the authenticated user's real notebooks.
  useEffect(() => {
    let cancelled = false;

    async function loadNotebooks() {
      try {
        const response = await api<{
          notebooks: NotebookRecord[];
          count: number;
        }>("/api/notebooks");

        if (cancelled) return;

        setNotebooks(response.notebooks);

        if (response.notebooks.length > 0) {
          const firstNotebook = response.notebooks[0];

          setActiveNotebook(firstNotebook.title);
          setActiveNotebookId(firstNotebook._id);

          setActiveDomain(
            firstNotebook.domain.charAt(0).toUpperCase() +
              firstNotebook.domain.slice(1),
          );
        } else {
          setActiveNotebook("");
          setActiveNotebookId("");
          setSources([]);
          setActiveSourceId("");
        }
      } catch (error) {
        if (cancelled) return;

        console.error("Failed to load notebooks:", error);
        showToast("Couldn't load your notebooks. Please refresh.");
      }
    }

    void loadNotebooks();

    return () => {
      cancelled = true;
    };
  }, []);

  // Load saved sources whenever the active notebook changes.
  useEffect(() => {
    let cancelled = false;

    async function loadNotebookSources() {
      if (!activeNotebookId) {
        setSources([]);
        setActiveSourceId("");
        setSelectedCitation(null);
        return;
      }

      // Clear the previous notebook's sources while loading.
      setSources([]);
      setActiveSourceId("");
      setSelectedCitation(null);

      try {
        const response = await api<NotebookSourcesResponse>(
          `/api/notebooks/${activeNotebookId}/sources`,
        );

        if (cancelled) return;

        const loadedSources = mapBackendSources(response.sources);

        setSources(loadedSources);

        setActiveSourceId((currentId) => {
          const currentStillExists = loadedSources.some(
            (source) => source.id === currentId,
          );

          return currentStillExists
            ? currentId
            : loadedSources[0]?.id ?? "";
        });
      } catch (error) {
        if (cancelled) return;

        console.error("Failed to load notebook sources:", error);
        showToast("Couldn't load sources. Please try again.");
      }
    }

    void loadNotebookSources();

    return () => {
      cancelled = true;
    };
  }, [activeNotebookId, sourcesReloadKey]);

  useEffect(() => {
    function handlePointerMove(event: PointerEvent) {
      const drag = dragRef.current;
      if (!drag) return;

      if (drag.target === "sidebar") {
        const nextWidth = Math.min(
          360,
          Math.max(
            200,
            drag.startWidth + event.clientX - drag.startX,
          ),
        );

        setSidebarWidth(nextWidth);
      }

      if (drag.target === "sources") {
        const nextWidth = Math.min(
          480,
          Math.max(
            240,
            drag.startWidth - (event.clientX - drag.startX),
          ),
        );

        setSourcePanelWidth(nextWidth);
      }
    }

    function handlePointerUp() {
      dragRef.current = null;
      setIsResizing(false);
    }

    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp);
    window.addEventListener("pointercancel", handlePointerUp);

    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
      window.removeEventListener("pointercancel", handlePointerUp);
    };
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  // Prevent background scrolling while the mobile Sources drawer is open.
  useEffect(() => {
    const isMobile = window.matchMedia("(max-width: 850px)").matches;

    if (!isMobile || !sourcePanelOpen) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [sourcePanelOpen]);

  // Cmd/Ctrl + K opens search.
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (
        (event.metaKey || event.ctrlKey) &&
        event.key.toLowerCase() === "k"
      ) {
        event.preventDefault();
        setDialog("search");
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  function startResize(
    event: React.PointerEvent<HTMLButtonElement>,
    target: ResizeTarget,
  ) {
    if (event.button !== 0) return;

    if (window.matchMedia("(max-width: 850px)").matches) return;

    event.preventDefault();

    dragRef.current = {
      target,
      startX: event.clientX,
      startWidth:
        target === "sidebar" ? sidebarWidth : sourcePanelWidth,
    };

    setIsResizing(true);
  }

  function sendMessage() {
    const text = draft.trim();
    if (!text) return;

    const time = new Date().toLocaleTimeString([], {
      hour: "numeric",
      minute: "2-digit",
    });

    const userMessage: ChatMessage = {
      id: crypto.randomUUID(),
      role: "user",
      content: text,
      time,
    };

    const demoReply: ChatMessage = {
      id: crypto.randomUUID(),
      role: "assistant",
      content:
        "This is a demo response. The interface is working, but the document retrieval and AI pipeline have not been connected yet. In a later stage, answers will be generated from retrieved document passages.",
      time,
    };

    setMessages((current) => [
      ...current,
      userMessage,
      demoReply,
    ]);

    setDraft("");
  }

  function addDemoSource() {
    const newSource: SourceDocument = {
      id: crypto.randomUUID(),
      name: "Sample source — upload integration pending.pdf",
      type: "PDF",
      pages: 0,
      added: "Just now",
      color: "blue",
      excerpt:
        "This is a placeholder source. Actual file uploading and document processing have not been implemented yet.",
    };

    setSources((current) => [...current, newSource]);
    setActiveSourceId(newSource.id);
    setSelectedCitation(null);

    showToast("Demo source added. File upload is not connected yet.");
  }

  function revealSources(added: SourceDocument[]) {
    if (added.length === 0) return;

    setSources((current) => [...current, ...added]);
    setActiveSourceId(added[added.length - 1].id);
    setSelectedCitation(null);
    setSourcePanelOpen(true);
  }

  // Upload actual files to the authenticated backend.
  async function addFiles(files: File[]) {
    if (!activeNotebookId) {
      showToast("Select a notebook before adding sources.");
      return;
    }

    const notebookId = activeNotebookId;

    let uploadedCount = 0;
    let failed = 0;
    let skipped = 0;
    let firstError = "";

    const supportedFiles = files.filter((file) => {
      const extension = file.name.split(".").pop()?.toLowerCase();
      const supported = ["pdf", "docx", "txt"].includes(extension ?? "");

      if (!supported) skipped += 1;
      return supported;
    });

    if (supportedFiles.length === 0) {
      showToast("Only PDF, DOCX and TXT files can be added.");
      return;
    }

    for (const file of supportedFiles) {
      try {
        const response = await uploadFile<UploadSourceResponse>(
          `/api/notebooks/${notebookId}/sources`,
          file,
        );

        uploadedCount += 1;

        console.log("Source uploaded:", response.source.id);
      } catch (error) {
        failed += 1;

        if (!firstError && error instanceof Error) {
          firstError = error.message;
        }

        console.error(`Failed to upload ${file.name}:`, error);
      }
    }

    // Reload actual source records from the backend after uploading.
    if (uploadedCount > 0) {
      if (activeNotebookId === notebookId) {
        setSourcesReloadKey((current) => current + 1);
        setSourcePanelOpen(true);
      }
    }

    if (failed > 0) {
      showToast(
        `${uploadedCount} uploaded, ${failed} failed.` +
          (firstError ? ` ${firstError}` : ""),
      );
      return;
    }

    showToast(
      `${uploadedCount} ${
        uploadedCount === 1 ? "source" : "sources"
      } uploaded successfully.` +
        (skipped ? ` ${skipped} unsupported files skipped.` : "") +
        " Processing is queued.",
    );
  }

  function addPastedText(title: string, text: string) {
    revealSources([
      {
        id: crypto.randomUUID(),
        name: `${title}.txt`,
        type: "TXT",
        pages: 0,
        added: "Just now",
        color: "amber",
        excerpt: text.slice(0, 280),
      },
    ]);

    setDialog(null);
    showToast("Text added as a source.");
  }

  function selectCitation(citation: Citation) {
    setSelectedCitation(citation);
    setActiveSourceId(citation.sourceId);
    setSourcePanelOpen(true);
  }

  // Switch using the real notebook record, not just its display name.
  function openNotebook(name: string) {
    const notebook = notebooks.find((item) => item.title === name);

    if (!notebook) {
      showToast("This notebook could not be found.");
      return;
    }

    setActiveNotebook(notebook.title);
    setActiveNotebookId(notebook._id);

    setActiveDomain(
      notebook.domain.charAt(0).toUpperCase() +
        notebook.domain.slice(1),
    );

    setDialog(null);
    setMobileNavOpen(false);
  }

  function openSource(id: string) {
    setActiveSourceId(id);
    setSelectedCitation(null);
    setSourcePanelOpen(true);
    setDialog(null);
  }

  function removeSource(id: string) {
    const remaining = sources.filter((source) => source.id !== id);

    setSources(remaining);

    if (activeSourceId === id) {
      setActiveSourceId(remaining[0]?.id ?? "");
    }

    if (selectedCitation?.sourceId === id) {
      setSelectedCitation(null);
    }

    showToast("Source removed from this notebook.");
  }

  async function shareNotebook() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      showToast("Link copied to clipboard.");
    } catch {
      showToast("Couldn't copy the link. Copy it from the address bar.");
    }
  }

  function exportConversation() {
    const lines = messages.map((message) => {
      const who = message.role === "assistant" ? "Fieldnotes" : "You";

      const body = [
        message.content,
        ...(message.bullets ?? []).map(
          (item, index) => `${index + 1}. ${item.title}: ${item.detail}`,
        ),
        message.ending ?? "",
      ]
        .filter(Boolean)
        .join("\n")
        .replace(/\*\*/g, "");

      return `${who} (${message.time})\n${body}`;
    });

    const blob = new Blob(
      [`${activeNotebook}\n\n${lines.join("\n\n")}\n`],
      {
        type: "text/plain",
      },
    );

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;
    link.download = `${activeNotebook.toLowerCase().replace(/\s+/g, "-")}.txt`;
    link.click();

    URL.revokeObjectURL(url);

    showToast("Conversation exported.");
  }

  function clearConversation() {
    if (!window.confirm("Clear this conversation? This can't be undone.")) {
      return;
    }

    setMessages([]);
    showToast("Conversation cleared.");
  }

  function closeSourcesPanel() {
    setSourcePanelOpen(false);
  }

  return (
    <div
      className={`app-shell ${isResizing ? "is-resizing" : ""}`}
      style={
        {
          "--sidebar-width": `${sidebarWidth}px`,
        } as React.CSSProperties
      }
    >
      <AppSidebar
        activeDomain={activeDomain}
        activeNotebook={activeNotebook}
        notebooks={notebooks.map((notebook) => notebook.title)}
        onDomainChange={setActiveDomain}
        onNotebookChange={openNotebook}
        open={mobileNavOpen}
        onClose={() => setMobileNavOpen(false)}
        user={user}
        onLogout={onLogout}
        signingOut={signingOut}
        onOpenDialog={setDialog}
        onNotice={showToast}
      />

      <button
        type="button"
        className="resize-divider sidebar-resize-divider"
        aria-label="Resize sidebar"
        title="Drag to resize sidebar"
        onPointerDown={(event) => startResize(event, "sidebar")}
      >
        <GripVertical size={14} />
      </button>

      {mobileNavOpen && (
        <button
          type="button"
          className="mobile-scrim"
          aria-label="Close navigation"
          onClick={() => setMobileNavOpen(false)}
        />
      )}

      <main className="main-area">
        <header className="mobile-topbar">
          <button
            type="button"
            className="icon-button"
            aria-label="Open navigation"
            onClick={() => setMobileNavOpen(true)}
          >
            <Menu size={19} />
          </button>

          <span className="mobile-brand">
            <BookOpen size={17} />
            fieldnotes
          </span>

          <button
            type="button"
            className="icon-button"
            aria-label="Settings"
            onClick={() => setDialog("settings")}
          >
            <Settings2 size={18} />
          </button>
        </header>

        <NotebookHeader
          title={activeNotebook}
          domain={activeDomain}
          sourceCount={sources.length}
          onToggleSources={() =>
            setSourcePanelOpen((open) => !open)
          }
          sourcePanelOpen={sourcePanelOpen}
          notebooks={notebooks.map((notebook) => notebook.title)}
          onSelectNotebook={openNotebook}
          onShare={() => void shareNotebook()}
          onExport={exportConversation}
          onClear={clearConversation}
        />

        <div
          className={`workspace ${
            sourcePanelOpen ? "" : "workspace--wide"
          }`}
          style={
            {
              "--source-panel-width": `${sourcePanelWidth}px`,
            } as React.CSSProperties
          }
        >
          <section className="conversation-column">
            <div className="conversation-scroll">
              <div className="conversation-intro">
                <div>
                  <h1>Let’s work through your sources.</h1>
                  <p className="intro-copy">
                    Explore your study materials in one place.
                    Source references in this preview use sample data.
                  </p>
                </div>
              </div>

              <ChatMessageList
                messages={messages}
                onCitationClick={selectCitation}
                showCitations={settings.showCitations}
                onFollowUp={setDraft}
              />

              <div className="suggestion-row">
                <button
                  type="button"
                  onClick={() =>
                    setDraft(
                      "Summarise the key concepts in these sources.",
                    )
                  }
                >
                  <FileText size={15} />
                  Summarise sources
                </button>

                <button
                  type="button"
                  onClick={() =>
                    setDraft(
                      "Create exam revision notes from these documents.",
                    )
                  }
                >
                  <GraduationCap size={15} />
                  Make revision notes
                </button>

                <button
                  type="button"
                  onClick={() =>
                    setDraft(
                      "Compare the main concepts across these sources.",
                    )
                  }
                >
                  <Search size={15} />
                  Compare concepts
                </button>
              </div>
            </div>

            <ChatComposer
              value={draft}
              onChange={setDraft}
              onSend={sendMessage}
              onUploadFiles={(files) => void addFiles(files)}
              onPasteText={() => setDialog("paste")}
              onAddSample={addDemoSource}
              onOpenSettings={() => setDialog("settings")}
              enterToSend={settings.enterToSend}
            />

            <p className="disclaimer">
              Demo workspace · AI answers and document retrieval are not connected.
            </p>
          </section>

          {sourcePanelOpen && (
            <>
              <button
                type="button"
                className="resize-divider sources-resize-divider"
                aria-label="Resize sources panel"
                title="Drag to resize sources panel"
                onPointerDown={(event) =>
                  startResize(event, "sources")
                }
              >
                <GripVertical size={14} />
              </button>

              <aside className="right-panel right-panel--mobile-open">
                <div className="panel-heading">
                  <div>
                    <h2>Sources</h2>
                    <span>
                      {sources.length} documents in this notebook
                    </span>
                  </div>

                  <button
                    type="button"
                    className="icon-button subtle"
                    aria-label="Close sources panel"
                    onClick={closeSourcesPanel}
                  >
                    <PanelRightClose size={17} />
                  </button>
                </div>

                <label className="source-search">
                  <Search size={15} />

                  <input
                    value={sourceSearch}
                    onChange={(event) =>
                      setSourceSearch(event.target.value)
                    }
                    placeholder="Find a source"
                    aria-label="Find a source"
                  />
                </label>

                <AddSourceMenu
                  variant="wide"
                  onUploadFiles={(files) => void addFiles(files)}
                  onPasteText={() => setDialog("paste")}
                  onAddSample={addDemoSource}
                />

                <SourcePanel
                  sources={filteredSources}
                  activeSourceId={activeSourceId}
                  onSelect={(id) => {
                    setActiveSourceId(id);
                    setSelectedCitation(null);
                  }}
                  onRemove={removeSource}
                />

                <div className="source-detail">
                  <div className="detail-heading">
                    <FileSearch size={16} />
                    <span>Source preview</span>
                  </div>

                  {activeSource ? (
                    <>
                      <p className="preview-file">
                        {activeSource.name}
                      </p>

                      <p className="preview-page">
                        {activeSource.pages
                          ? `${activeSource.pages} pages · Sample text`
                          : "Document processing not connected"}
                      </p>

                      <blockquote>
                        {selectedCitation?.sourceId === activeSource.id
                          ? selectedCitation.quote
                          : activeSource.excerpt}
                      </blockquote>

                      <button
                        type="button"
                        className="text-link"
                        onClick={() =>
                          showToast(
                            "Full document preview will be added later.",
                          )
                        }
                      >
                        Open source <ArrowUpRight size={14} />
                      </button>
                    </>
                  ) : (
                    <p className="empty-preview">
                      Select a source to preview it.
                    </p>
                  )}
                </div>
              </aside>
            </>
          )}
        </div>
      </main>

      {sourcePanelOpen && (
        <button
          type="button"
          className="mobile-sources-scrim"
          aria-label="Close sources panel"
          onClick={closeSourcesPanel}
        />
      )}

      {dialog === "search" || dialog === "notebooks" ? (
        <SearchDialog
          mode={dialog}
          notebooks={notebooks.map((notebook) => notebook.title)}
          sources={sources}
          activeNotebook={activeNotebook}
          onOpenNotebook={openNotebook}
          onOpenSource={openSource}
          onClose={() => setDialog(null)}
        />
      ) : null}

      {dialog === "settings" && (
        <SettingsDialog
          settings={settings}
          onChange={setSettings}
          onClose={() => setDialog(null)}
        />
      )}

      {dialog === "profile" && (
        <ProfileDialog user={user} onClose={() => setDialog(null)} />
      )}

      {dialog === "paste" && (
        <PasteDialog
          onAdd={addPastedText}
          onClose={() => setDialog(null)}
        />
      )}

      {dialog === "help" && (
        <HelpDialog onClose={() => setDialog(null)} />
      )}

      {toast && (
        <div className="toast" role="status">
          <Check size={16} />
          {toast}

          <button
            type="button"
            aria-label="Dismiss notification"
            onClick={() => setToast("")}
          >
            <X size={14} />
          </button>
        </div>
      )}
    </div>
  );
}
