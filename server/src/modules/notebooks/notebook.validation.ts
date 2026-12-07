
import { NOTEBOOK_DOMAINS } from "./notebook.model.js";

export type CreateNotebookInput = {
  title: string;
  description: string;
  domain: (typeof NOTEBOOK_DOMAINS)[number];
};

export type UpdateNotebookInput = Partial<CreateNotebookInput>;

type ValidationResult<T> =
  | { success: true; data: T }
  | { success: false; error: string };

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function validateCreateNotebook(
  body: unknown,
): ValidationResult<CreateNotebookInput> {
  if (!isObject(body)) {
    return { success: false, error: "Invalid request body." };
  }

  const { title, description, domain } = body;

  if (typeof title !== "string" || !title.trim()) {
    return { success: false, error: "Notebook title is required." };
  }

  if (title.trim().length > 120) {
    return {
      success: false,
      error: "Notebook title cannot exceed 120 characters.",
    };
  }

  if (description !== undefined && typeof description !== "string") {
    return {
      success: false,
      error: "Description must be a string.",
    };
  }

  if (
    typeof description === "string" &&
    description.trim().length > 500
  ) {
    return {
      success: false,
      error: "Description cannot exceed 500 characters.",
    };
  }

  const selectedDomain = domain ?? "education";

  if (
    typeof selectedDomain !== "string" ||
    !NOTEBOOK_DOMAINS.includes(
      selectedDomain as (typeof NOTEBOOK_DOMAINS)[number],
    )
  ) {
    return { success: false, error: "Invalid notebook domain." };
  }

  return {
    success: true,
    data: {
      title: title.trim(),
      description:
        typeof description === "string" ? description.trim() : "",
      domain: selectedDomain as CreateNotebookInput["domain"],
    },
  };
}

export function validateUpdateNotebook(
  body: unknown,
): ValidationResult<UpdateNotebookInput> {
  if (!isObject(body)) {
    return { success: false, error: "Invalid request body." };
  }

  const allowedFields = ["title", "description", "domain"];
  const providedFields = Object.keys(body);

  if (
    providedFields.length === 0 ||
    providedFields.some((field) => !allowedFields.includes(field))
  ) {
    return {
      success: false,
      error: "Provide at least one valid field: title, description or domain.",
    };
  }

  const update: UpdateNotebookInput = {};

  if ("title" in body) {
    if (typeof body.title !== "string" || !body.title.trim()) {
      return { success: false, error: "Notebook title cannot be empty." };
    }

    if (body.title.trim().length > 120) {
      return {
        success: false,
        error: "Notebook title cannot exceed 120 characters.",
      };
    }

    update.title = body.title.trim();
  }

  if ("description" in body) {
    if (typeof body.description !== "string") {
      return {
        success: false,
        error: "Description must be a string.",
      };
    }

    if (body.description.trim().length > 500) {
      return {
        success: false,
        error: "Description cannot exceed 500 characters.",
      };
    }

    update.description = body.description.trim();
  }

  if ("domain" in body) {
    if (
      typeof body.domain !== "string" ||
      !NOTEBOOK_DOMAINS.includes(
        body.domain as (typeof NOTEBOOK_DOMAINS)[number],
      )
    ) {
      return { success: false, error: "Invalid notebook domain." };
    }

    update.domain = body.domain as CreateNotebookInput["domain"];
  }

  return { success: true, data: update };
}

export function isValidNotebookId(id: string): boolean {
  return /^[a-fA-F0-9]{24}$/.test(id);
}
