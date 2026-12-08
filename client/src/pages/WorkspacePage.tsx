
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
  Plus,
} from "lucide-react";
import "./WorkspacePage.css";

import { AppSidebar } from "../layouts/AppSidebar";
import { NotebookHeader } from "../features/notebooks/components/NotebookHeader";
import { ChatMessageList } from "../features/chat/components/ChatMessageList";
import { ChatComposer } from "../features/chat/components/ChatComposer";
import { SourcePanel } from "../features/sources/components/SourcePanel";
import { AddSourceMenu } from "../features/sources/components/AddSourceMenu";

import {
  CreateNotebookDialog,
  HelpDialog,
  PasteDialog,
  ProfileDialog,
  SearchDialog,
  SettingsDialog,
  type AnswerSettings,
  type DialogKind,
} from "../features/workspace/WorkspaceDialogs";

import {
  api,
  uploadFile,
  createNotebook,
  createConversation,
  getConversations,
  getConversationMessages,
  sendConversationMessage,
  deleteConversation,
  type AuthUser,
  type Conversation as ApiConversation,
  type ChatMessage as ApiChatMessage,
  type NotebookDomain,
} from "../lib/api";

import type {
  ChatMessage,
  Citation,
  SourceDocument,
} from "../types";

type WorkspacePageProps = {
  user: AuthUser;
  onLogout: () => void | Promise<void>;
  signingOut: boolean;
};

type NotebookRecord = {
  _id: string;
  title: string;
  domain: NotebookDomain;
};

function formatDomainName(domain: NotebookDomain) {
  return domain.charAt(0).toUpperCase() + domain.slice(1);
}

function getDomainDescription(domain: NotebookDomain) {
  switch (domain) {
    case "education":
      return "learning";
    case "legal":
      return "legal research";
    case "agriculture":
      return "agricultural research";
    case "medical":
      return "medical knowledge";
    default:
      return "ideas and research";
  }
}

type BackendSource = {
  id: string;
  notebookId: string;
  originalFilename: string;
  mimeType: string;
  fileSize: number;
  checksumSha256: string;
  processingStatus: string;
  extractionStatus: string;
  pageCount: number | null;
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

// Convert API messages into the format used by ChatMessageList.
function mapApiMessage(message: ApiChatMessage): ChatMessage {
  return {
    id: message._id,
    role: message.role,
    content: message.content,
    time: new Date(message.createdAt).toLocaleTimeString([], {
      hour: "numeric",
      minute: "2-digit",
    }),
    citations: message.citations?.map((citation) => {
      const pageLabel =
        typeof citation.pageStart === "number"
          ? typeof citation.pageEnd === "number" &&
            citation.pageEnd !== citation.pageStart
            ? `pp. ${citation.pageStart}–${citation.pageEnd}`
            : `p. ${citation.pageStart}`
          : "";

      return {
        id: citation.citationId,
        label: `${citation.filename || "Source"}${
          pageLabel ? ` · ${pageLabel}` : ""
        }`,
        sourceId: citation.sourceId,
        quote: citation.quote ?? "",
      };
    }),
  };
}

export default function WorkspacePage({
  user,
  onLogout,
  signingOut,
}: WorkspacePageProps) {
  const [activeDomain, setActiveDomain] =
    useState<NotebookDomain>("education");

  // All notebooks belonging to the authenticated user.
  const [notebooks, setNotebooks] = useState<NotebookRecord[]>([]);
  const [activeNotebookId, setActiveNotebookId] = useState("");
  const [activeNotebook, setActiveNotebook] = useState("");

  // Only show notebooks from the currently selected domain.
  const domainNotebooks = useMemo(
    () =>
      notebooks.filter(
        (notebook) => notebook.domain === activeDomain,
      ),
    [notebooks, activeDomain],
  );

  // Sources fetched from the backend.
  const [sources, setSources] = useState<SourceDocument[]>([]);
  const [sourcesReloadKey, setSourcesReloadKey] = useState(0);

  // Conversation state.
  const [activeConversationId, setActiveConversationId] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isLoadingConversation, setIsLoadingConversation] =
    useState(false);
  const [isSending, setIsSending] = useState(false);

  const [draft, setDraft] = useState("");

  const [selectedCitation, setSelectedCitation] =
    useState<Citation | null>(null);

  const [sourcePanelOpen, setSourcePanelOpen] = useState(
    () => !window.matchMedia("(max-width: 850px)").matches,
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

  // Load the authenticated user's notebooks.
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

        // Start in Education. Do not automatically open a notebook
        // belonging to another domain.
        const firstEducationNotebook = response.notebooks.find(
          (notebook) => notebook.domain === "education",
        );

        if (firstEducationNotebook) {
          setActiveNotebook(firstEducationNotebook.title);
          setActiveNotebookId(firstEducationNotebook._id);
        } else {
          setActiveNotebook("");
          setActiveNotebookId("");
          setActiveConversationId("");
          setMessages([]);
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

  // Load the latest saved conversation whenever the notebook changes.
  useEffect(() => {
    let cancelled = false;

    async function loadNotebookConversation() {
      setMessages([]);
      setActiveConversationId("");

      if (!activeNotebookId) {
        setIsLoadingConversation(false);
        return;
      }

      setIsLoadingConversation(true);

      try {
        const response = await getConversations(activeNotebookId);

        if (cancelled) return;

        const sortedConversations = [...response.conversations].sort(
          (a: ApiConversation, b: ApiConversation) =>
            new Date(b.updatedAt).getTime() -
            new Date(a.updatedAt).getTime(),
        );

        const latestConversation = sortedConversations[0];

        if (!latestConversation) {
          setActiveConversationId("");
          setMessages([]);
          return;
        }

        setActiveConversationId(latestConversation._id);

        const messageResponse = await getConversationMessages(
          latestConversation._id,
        );

        if (cancelled) return;

        setMessages(messageResponse.messages.map(mapApiMessage));
      } catch (error) {
        if (cancelled) return;

        console.error("Failed to load conversation:", error);
        showToast("Couldn't load conversation history.");
      } finally {
        if (!cancelled) {
          setIsLoadingConversation(false);
        }
      }
    }

    void loadNotebookConversation();

    return () => {
      cancelled = true;
    };
  }, [activeNotebookId]);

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

  // Send a real question to the backend RAG pipeline.
  async function sendMessage() {
    const text = draft.trim();

    if (!text || isSending) return;

    if (!activeNotebookId) {
      showToast("Select a notebook before asking a question.");
      return;
    }

    if (isLoadingConversation) {
      showToast("Your conversation is still loading.");
      return;
    }

    const notebookId = activeNotebookId;
    const optimisticId = crypto.randomUUID();

    const optimisticMessage: ChatMessage = {
      id: optimisticId,
      role: "user",
      content: text,
      time: new Date().toLocaleTimeString([], {
        hour: "numeric",
        minute: "2-digit",
      }),
    };

    let conversationId = activeConversationId;

    setDraft("");
    setIsSending(true);
    setMessages((current) => [...current, optimisticMessage]);

    try {
      if (!conversationId) {
        const response = await createConversation(notebookId);

        conversationId = response.conversation._id;
        setActiveConversationId(conversationId);
      }

      const response = await sendConversationMessage(
        conversationId,
        text,
      );

      if (activeNotebookId !== notebookId) return;

      setMessages((current) => [
        ...current.filter((message) => message.id !== optimisticId),
        mapApiMessage(response.userMessage),
        mapApiMessage(response.assistantMessage),
      ]);
    } catch (error) {
      if (activeNotebookId !== notebookId) return;

      console.error("Failed to send message:", error);

      if (conversationId) {
        try {
          const response = await getConversationMessages(conversationId);

          if (activeNotebookId === notebookId) {
            setMessages(response.messages.map(mapApiMessage));
          }
        } catch (reloadError) {
          console.error(
            "Failed to reload messages after send error:",
            reloadError,
          );

          setMessages((current) =>
            current.filter((message) => message.id !== optimisticId),
          );
        }
      } else {
        setMessages((current) =>
          current.filter((message) => message.id !== optimisticId),
        );
      }

      setDraft(text);

      showToast(
        error instanceof Error
          ? error.message
          : "Couldn't send your message. Please try again.",
      );
    } finally {
      if (activeNotebookId === notebookId) {
        setIsSending(false);
      }
    }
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

  // Open notebooks by ID so identical titles in different domains never clash.
  function openNotebook(notebookId: string) {
    const notebook = notebooks.find(
      (item) => item._id === notebookId,
    );

    if (!notebook) {
      showToast("This notebook could not be found.");
      return;
    }

    setActiveNotebook(notebook.title);
    setActiveNotebookId(notebook._id);
    setActiveDomain(notebook.domain);

    setActiveConversationId("");
    setMessages([]);
    setSources([]);
    setActiveSourceId("");
    setSelectedCitation(null);
    setDraft("");
    setSourceSearch("");

    setDialog(null);
    setMobileNavOpen(false);
  }

  // Switch domains and open a notebook from the selected domain.
  function handleDomainChange(domain: NotebookDomain) {
    if (domain === activeDomain && activeNotebookId) return;

    setActiveDomain(domain);

    const firstNotebook = notebooks.find(
      (notebook) => notebook.domain === domain,
    );

    if (firstNotebook) {
      openNotebook(firstNotebook._id);
      return;
    }

    // This domain has no notebooks. Clear the previous notebook's data
    // from the visible workspace.
    setActiveNotebook("");
    setActiveNotebookId("");
    setActiveConversationId("");
    setMessages([]);
    setSources([]);
    setActiveSourceId("");
    setSelectedCitation(null);
    setDraft("");
    setSourceSearch("");
    setDialog(null);
    setMobileNavOpen(false);
  }

  // Create a notebook through the backend API.
  async function handleCreateNotebook(data: {
    title: string;
    description: string;
    domain: NotebookDomain;
  }) {
    const response = await createNotebook(data);
    const notebook = response.notebook;

    // Add the new notebook to the sidebar.
    setNotebooks((current) => [
      notebook,
      ...current.filter((item) => item._id !== notebook._id),
    ]);

    // Automatically open the newly created notebook.
    setActiveNotebook(notebook.title);
    setActiveNotebookId(notebook._id);
    setActiveDomain(notebook.domain);

    // Reset the previous notebook's workspace state.
    setActiveConversationId("");
    setMessages([]);
    setSources([]);
    setActiveSourceId("");
    setSelectedCitation(null);
    setDraft("");
    setSourceSearch("");

    setDialog(null);
    setMobileNavOpen(false);

    showToast("Notebook created successfully.");
  }

  // Delete a notebook and its associated data through the backend.
  async function handleDeleteNotebook(notebookId: string) {
    // Call the backend DELETE endpoint.
    await api(
      `/api/notebooks/${encodeURIComponent(notebookId)}`,
      {
        method: "DELETE",
      },
    );

    // Remove the deleted notebook from frontend state.
    setNotebooks((current) =>
      current.filter((notebook) => notebook._id !== notebookId),
    );

    // If another notebook was deleted, leave the active workspace alone.
    if (activeNotebookId !== notebookId) {
      showToast("Notebook deleted successfully.");
      return;
    }

    // Find another notebook in the current domain.
    const nextNotebook = notebooks.find(
      (notebook) =>
        notebook._id !== notebookId &&
        notebook.domain === activeDomain,
    );

    if (nextNotebook) {
      // Open the next available notebook.
      openNotebook(nextNotebook._id);
    } else {
      // No notebooks remain in this domain.
      setActiveNotebook("");
      setActiveNotebookId("");
      setActiveConversationId("");
      setMessages([]);
      setSources([]);
      setActiveSourceId("");
      setSelectedCitation(null);
      setDraft("");
      setSourceSearch("");
    }

    showToast("Notebook deleted successfully.");
  }

  function openSource(id: string) {
    setActiveSourceId(id);
    setSelectedCitation(null);
    setSourcePanelOpen(true);
    setDialog(null);
  }

  function removeSource(id: string) {
    const remaining = sources.filter(
      (source) => source.id !== id,
    );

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
      const who =
        message.role === "assistant" ? "Fieldnotes" : "You";

      const body = [
        message.content,
        ...(message.bullets ?? []).map(
          (item, index) =>
            `${index + 1}. ${item.title}: ${item.detail}`,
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
    link.download = `${activeNotebook
      .toLowerCase()
      .replace(/\s+/g, "-")}.txt`;

    link.click();
    URL.revokeObjectURL(url);

    showToast("Conversation exported.");
  }

  // Delete the saved conversation from MongoDB.
  async function clearConversation() {
    if (
      !window.confirm(
        "Clear this conversation? This can't be undone.",
      )
    ) {
      return;
    }

    if (!activeConversationId) {
      setMessages([]);
      showToast("Conversation cleared.");
      return;
    }

    try {
      await deleteConversation(activeConversationId);

      setMessages([]);
      setActiveConversationId("");

      showToast("Conversation cleared.");
    } catch (error) {
      console.error("Failed to clear conversation:", error);

      showToast(
        error instanceof Error
          ? error.message
          : "Couldn't clear this conversation.",
      );
    }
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
        activeNotebookId={activeNotebookId}
        notebooks={domainNotebooks}
        onDomainChange={handleDomainChange}
        onNotebookChange={openNotebook}
        onDeleteNotebook={handleDeleteNotebook}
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
          title={
            activeNotebook ||
            `${formatDomainName(activeDomain)} notebooks`
          }
          domain={activeDomain}
          sourceCount={sources.length}
          onToggleSources={() =>
            setSourcePanelOpen((open) => !open)
          }
          sourcePanelOpen={sourcePanelOpen}
          notebooks={domainNotebooks}
          activeNotebookId={activeNotebookId}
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
            <div
              className={`conversation-scroll ${
                !activeNotebookId
                  ? "conversation-scroll--empty"
                  : ""
              }`}
            >
              {activeNotebookId ? (
                <div className="conversation-intro">
                  <div>
                    <h1>Let’s work through your sources.</h1>
                    <p className="intro-copy">
                      Explore your materials in one place.
                    </p>
                  </div>
                </div>
              ) : (
                <section className="domain-empty-state">
                  <div className="domain-empty-icon">
                    <BookOpen size={27} strokeWidth={1.6} />
                  </div>

                  <span className="domain-empty-eyebrow">
                    {formatDomainName(activeDomain).toUpperCase()} WORKSPACE
                  </span>

                  <h1>
                    A space for your {getDomainDescription(activeDomain)}.
                  </h1>

                  <p>
                    Bring your documents, references, and ideas together.
                    Create a notebook to start building your knowledge space.
                  </p>

                  <button
                    type="button"
                    className="domain-empty-button"
                    onClick={() => setDialog("createNotebook")}
                  >
                    <Plus size={17} strokeWidth={2} />
                    <span>
                      Create {formatDomainName(activeDomain).toLowerCase()} notebook
                    </span>
                  </button>

                  <div className="domain-empty-note">
                    <Check size={13} />
                    <span>
                      Private notebooks, organized separately by domain
                    </span>
                  </div>
                </section>
              )}

              {isLoadingConversation && activeNotebookId && (
                <p className="intro-copy">
                  Loading your conversation...
                </p>
              )}

              {activeNotebookId && (
                <ChatMessageList
                  messages={messages}
                  onCitationClick={selectCitation}
                  showCitations={settings.showCitations}
                  onFollowUp={setDraft}
                />
              )}

              {isSending && activeNotebookId && (
                <p className="intro-copy">
                  Fieldnotes is searching your sources and preparing an answer...
                </p>
              )}

              {activeNotebookId && (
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
              )}
            </div>

            {activeNotebookId && (
              <>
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
                  AI-generated answers are based on your notebook sources.
                  Check the citations when reviewing important information.
                </p>
              </>
            )}
          </section>

          {sourcePanelOpen && activeNotebookId && (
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

      {sourcePanelOpen && activeNotebookId && (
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
          notebooks={notebooks}
          activeNotebookId={activeNotebookId}
          sources={sources}
          onOpenNotebook={openNotebook}
          onOpenSource={openSource}
          onClose={() => setDialog(null)}
        />
      ) : null}

      {dialog === "createNotebook" && (
        <CreateNotebookDialog
          defaultDomain={activeDomain}
          onCreate={handleCreateNotebook}
          onClose={() => setDialog(null)}
        />
      )}

      {dialog === "settings" && (
        <SettingsDialog
          settings={settings}
          onChange={setSettings}
          onClose={() => setDialog(null)}
        />
      )}

      {dialog === "profile" && (
        <ProfileDialog
          user={user}
          onClose={() => setDialog(null)}
        />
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
