import mongoose from 'mongoose';
import { env } from './env.js';

export const connectDb = async (dbName: string = env.MONGODB_DB_NAME) => {
  mongoose.set('strictQuery', true);
  await mongoose.connect(env.MONGODB_URI, { dbName, serverSelectionTimeoutMS: 15000 });
  // Build unique indexes before serving traffic – they enforce business rules
  await Promise.all(Object.values(mongoose.models).map((m) => m.syncIndexes()));
  return mongoose.connection;
};

export const disconnectDb = () => mongoose.disconnect();
