import app from './app.js';
import { connectDB } from './config/db.js';
import { EVENT_CONSTANTS, getEnv } from './config/env.js';

const env = getEnv();

async function startServer() {
  if (env.mongodbUri) {
    try {
      await connectDB();
      console.log('[DB] Connected to MongoDB Atlas successfully.');
    } catch (err) {
      console.warn('[DB] Initial MongoDB connection warning:', err.message);
      console.warn('[DB] API will retry connecting on incoming requests.');
    }
  } else {
    console.warn('[DB] MONGODB_URI is not set. Configure .env to enable database persistence.');
  }

  app.listen(env.port, () => {
    console.log(`\n⚡ ${EVENT_CONSTANTS.EVENT_NAME} API running at http://localhost:${env.port}`);
    console.log(`   Health Check: http://localhost:${env.port}/api/health`);
    console.log(`   Organizer Notification Email: ${env.organizerNotificationEmail}\n`);
  });
}

startServer();
