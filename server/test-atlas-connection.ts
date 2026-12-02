
import dotenv from "dotenv";
import mongoose from "mongoose";

dotenv.config({ path: ".env.atlas" });

async function checkAtlasDatabase() {
  const mongoUrl = process.env.MONGODB_URI;

  if (!mongoUrl) {
    throw new Error("MONGODB_URI is missing from .env.atlas");
  }

  try {
    await mongoose.connect(mongoUrl, {
      serverSelectionTimeoutMS: 10000,
    });

    console.log("Connected to Atlas!");
    console.log("Database:", mongoose.connection.name);

    const db = mongoose.connection.db;

    if (!db) {
      throw new Error("Database connection is unavailable.");
    }

    const collections = await db.listCollections().toArray();

    if (collections.length === 0) {
      console.log("Atlas database is empty.");
      return;
    }

    console.log("\nExisting collections:");

    for (const collection of collections) {
      const count = await db
        .collection(collection.name)
        .countDocuments();

      console.log(`${collection.name}: ${count}`);
    }
  } finally {
    await mongoose.disconnect();
  }
}

checkAtlasDatabase().catch((error) => {
  console.error("Atlas check failed:", error.message);
  process.exitCode = 1;
});
