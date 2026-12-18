import mongoose, { type ClientSession } from 'mongoose';

/** Run work in a MongoDB transaction (Atlas replica sets support this). */
export const withTransaction = async <T>(work: (session: ClientSession) => Promise<T>): Promise<T> => {
  const session = await mongoose.startSession();
  try {
    let result!: T;
    await session.withTransaction(async () => {
      result = await work(session);
    });
    return result;
  } finally {
    await session.endSession();
  }
};
