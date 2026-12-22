import mongoose from 'mongoose';
import { getEnv } from './env.js';

// Global connection cache for serverless environments (Vercel Fluid Compute / Lambda reuse)
const globalCache = globalThis.__micstormMongoCache || {
  conn: null,
  promise: null,
};
globalThis.__micstormMongoCache = globalCache;

export async function connectDB() {
  if (globalCache.conn && mongoose.connection.readyState === 1) {
    return globalCache.conn;
  }

  const { mongodbUri } = getEnv();
  if (!mongodbUri) {
    const err = new Error('Database connection string (MONGODB_URI) is not configured.');
    err.statusCode = 503;
    err.code = 'DB_NOT_CONFIGURED';
    throw err;
  }

  if (!globalCache.promise) {
    mongoose.set('strictQuery', true);
    globalCache.promise = mongoose
      .connect(mongodbUri, {
        bufferCommands: false,
        maxPoolSize: 10,
        serverSelectionTimeoutMS: 8000,
        socketTimeoutMS: 20000,
      })
      .then((m) => m)
      .catch((error) => {
        globalCache.promise = null;
        throw error;
      });
  }

  globalCache.conn = await globalCache.promise;
  return globalCache.conn;
}

export function getDbStatus() {
  const states = {
    0: 'disconnected',
    1: 'connected',
    2: 'connecting',
    3: 'disconnecting',
  };
  return states[mongoose.connection.readyState] || 'unknown';
}
