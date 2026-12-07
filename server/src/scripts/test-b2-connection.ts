
import dotenv from "dotenv";
import path from "node:path";
import { randomUUID } from "node:crypto";

async function testBackblazeFileLifecycle() {
  // Load backend environment variables before importing storage services.
  dotenv.config({
    path: path.resolve(process.cwd(), ".env.local"),
  });

  const {
    createUploadUrl,
    createDownloadUrl,
    getStoredObjectMetadata,
    deleteStoredObject,
  } = await import("../services/storage/object-storage.service.js");

  const { b2Client } = await import(
    "../integrations/storage/b2.client.js"
  );

  const storageKey = `users/test/${randomUUID()}.txt`;
  const originalContent =
    "Fieldnotes Backblaze B2 storage lifecycle test.";

  let uploadSucceeded = false;

  try {
    console.log("\nStarting Backblaze B2 file lifecycle test...\n");

    // 1. Generate a temporary upload URL.
    const uploadUrl = await createUploadUrl({
      storageKey,
      contentType: "text/plain",
    });

    console.log("1. Presigned upload URL generated.");

    // 2. Upload the test file.
    const uploadResponse = await fetch(uploadUrl, {
      method: "PUT",
      headers: {
        "Content-Type": "text/plain",
      },
      body: originalContent,
    });

    if (!uploadResponse.ok) {
      throw new Error(
        `Upload failed: ${uploadResponse.status} ${uploadResponse.statusText}`
      );
    }

    uploadSucceeded = true;
    console.log("2. Test file uploaded successfully.");

    // 3. Verify the uploaded object's metadata.
    const metadata = await getStoredObjectMetadata(storageKey);

    if (metadata.contentLength !== Buffer.byteLength(originalContent)) {
      throw new Error("Uploaded file size does not match.");
    }

    console.log("3. Stored object metadata verified.");
    console.log("   File size:", metadata.contentLength, "bytes");
    console.log("   Content type:", metadata.contentType);

    // 4. Generate a temporary download URL.
    const downloadUrl = await createDownloadUrl({
      storageKey,
    });

    console.log("4. Presigned download URL generated.");

    // 5. Download and verify the file content.
    const downloadResponse = await fetch(downloadUrl);

    if (!downloadResponse.ok) {
      throw new Error(
        `Download failed: ${downloadResponse.status} ${downloadResponse.statusText}`
      );
    }

    const downloadedContent = await downloadResponse.text();

    if (downloadedContent !== originalContent) {
      throw new Error("Downloaded content does not match the original.");
    }

    console.log("5. Downloaded content verified successfully.");

    // 6. Delete the temporary test object.
    await deleteStoredObject(storageKey);
    uploadSucceeded = false;

    console.log("6. Temporary test object deleted successfully.");

    console.log("\nBackblaze B2 file lifecycle test PASSED!");
  } catch (error) {
    const err = error as Error & { name?: string };

    console.error("\nBackblaze B2 file lifecycle test FAILED.");
    console.error("Error type:", err.name ?? "Unknown");
    console.error("Error message:", err.message);

    process.exitCode = 1;
  } finally {
    // Clean up the temporary object if a later test step failed.
    if (uploadSucceeded) {
      try {
        await deleteStoredObject(storageKey);
        console.log("Temporary test object cleaned up.");
      } catch (cleanupError) {
        const err = cleanupError as Error;
        console.error("WARNING: Could not delete the test object.");
        console.error("Cleanup error:", err.message);
        process.exitCode = 1;
      }
    }

    b2Client.destroy();
  }
}

testBackblazeFileLifecycle();
