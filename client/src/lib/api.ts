
const API_BASE = (
  import.meta.env.VITE_API_BASE_URL || "http://localhost:4000"
).replace(/\/+$/, "");

type ApiOptions = {
  method?: "GET" | "POST" | "DELETE";
  body?: unknown;
};

type ApiErrorResponse = {
  error?: string;
  message?: string;
  requiresEmailVerification?: boolean;
  requiresLoginVerification?: boolean;
  email?: string;
};

export class ApiError extends Error {
  readonly status: number;
  readonly requiresEmailVerification: boolean;
  readonly requiresLoginVerification: boolean;
  readonly email?: string;

  constructor(
    message: string,
    status: number,
    requiresEmailVerification = false,
    email?: string,
    requiresLoginVerification = false,
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.requiresEmailVerification = requiresEmailVerification;
    this.email = email;
    this.requiresLoginVerification = requiresLoginVerification;
  }
}

export async function api<T>(
  path: string,
  options: ApiOptions = {},
): Promise<T> {
  const hasBody = options.body !== undefined;

  const response = await fetch(`${API_BASE}${path}`, {
    method: options.method ?? "GET",
    credentials: "include",
    headers: hasBody
      ? { "Content-Type": "application/json" }
      : undefined,
    body: hasBody ? JSON.stringify(options.body) : undefined,
  });

  if (response.status === 204) {
    return undefined as T;
  }

  const data = (await response.json().catch(() => ({}))) as ApiErrorResponse;

  if (!response.ok) {
    throw new ApiError(
      data.error || data.message || "Something went wrong. Please try again.",
      response.status,
      data.requiresEmailVerification === true,
      data.email,
      data.requiresLoginVerification === true,
    );
  }

  return data as T;
}

export type AuthUser = {
  id: string;
  name: string;
  email: string;
};
export type NotebookDomain =
  | "education"
  | "legal"
  | "medical"
  | "agriculture"
  | "universal";

export type CreatedNotebook = {
  _id: string;
  title: string;
  description: string;
  domain: NotebookDomain;
};

export async function createNotebook(data: {
  title: string;
  description: string;
  domain: NotebookDomain;
}): Promise<{
  message: string;
  notebook: CreatedNotebook;
}> {
  return api("/api/notebooks", {
    method: "POST",
    body: data,
  });
}

export async function uploadFile<T>(
  path: string,
  file: File,
): Promise<T> {
  const formData = new FormData();
  formData.append("file", file);

  const response = await fetch(`${API_BASE}${path}`, {
    method: "POST",
    credentials: "include",
    body: formData,
  });

  if (response.status === 204) {
    return undefined as T;
  }

  const data = (await response.json().catch(() => ({}))) as ApiErrorResponse;

  if (!response.ok) {
    throw new ApiError(
      data.error || data.message || "File upload failed. Please try again.",
      response.status,
      data.requiresEmailVerification === true,
      data.email,
      data.requiresLoginVerification === true,
    );
  }

  return data as T;
}


export type Conversation = {
  _id: string;
  userId: string;
  notebookId: string;
  title: string;
  createdAt: string;
  updatedAt: string;
};

export type Citation = {
  citationId: string;
  sourceId: string;
  chunkId: string;
  filename: string;
  pageStart: number | null;
  pageEnd: number | null;
  quote: string | null;
};

export type ChatMessage = {
  _id: string;
  conversationId: string;
  role: "user" | "assistant";
  content: string;
  status: "pending" | "completed" | "failed";
  citations?: Citation[];
  model?: string | null;
  createdAt: string;
  updatedAt: string;
};

export async function createConversation(
  notebookId: string,
): Promise<{ conversation: Conversation }> {
  return api(`/api/notebooks/${notebookId}/conversations`, {
    method: "POST",
  });
}

export async function getConversations(
  notebookId: string,
): Promise<{ conversations: Conversation[]; count: number }> {
  return api(`/api/notebooks/${notebookId}/conversations`);
}

export async function getConversationMessages(
  conversationId: string,
): Promise<{ messages: ChatMessage[]; count: number }> {
  return api(`/api/conversations/${conversationId}/messages`);
}

export async function sendConversationMessage(
  conversationId: string,
  question: string,
  sourceIds?: string[],
): Promise<{
  userMessage: ChatMessage;
  assistantMessage: ChatMessage;
}> {
  return api(`/api/conversations/${conversationId}/messages`, {
    method: "POST",
    body: { question, sourceIds },
  });
}

export async function deleteConversation(
  conversationId: string,
): Promise<{ message: string }> {
  return api(`/api/conversations/${conversationId}`, {
    method: "DELETE",
  });
}
