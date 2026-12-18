/*
 * Workspaces isolate data between admins (e.g. the real "main" workspace and
 * a "test" workspace with sample data). The current workspace travels with
 * the request in AsyncLocalStorage; the `workspaceScoped` plugin adds it to
 * every query and new document of a scoped model.
 *
 * Fail-closed: a scoped query that runs with no workspace in context throws
 * instead of silently reading every workspace.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import type { Schema } from 'mongoose';

export const DEFAULT_WORKSPACE = 'main';

interface Ctx {
  workspace: string | null;
  unscoped?: boolean;
}
const als = new AsyncLocalStorage<Ctx>();

/**
 * Mongoose queries are lazy: they run when awaited. Starting thenables inside
 * the context means `runInWorkspace(ws, () => Model.find())` is scoped too.
 */
const startInside = <T>(fn: () => T): T => {
  const r = fn() as unknown;
  return (r && typeof (r as PromiseLike<unknown>).then === 'function' ? Promise.resolve(r) : r) as T;
};

export const runInWorkspace = <T>(workspace: string, fn: () => T): T => als.run({ workspace }, () => startInside(fn));

/** For the few cross-workspace lookups (public QR verification by random token). */
export const runUnscoped = <T>(fn: () => T): T => als.run({ workspace: null, unscoped: true }, () => startInside(fn));

/** Current workspace, or null inside runUnscoped. Throws when there is no context. */
export const currentWorkspace = (): string | null => {
  const ctx = als.getStore();
  if (ctx?.unscoped) return null;
  if (!ctx?.workspace) throw new Error('No workspace in context: refusing an unscoped database operation');
  return ctx.workspace;
};

export const requireWorkspace = (): string => {
  const ws = currentWorkspace();
  if (!ws) throw new Error('This operation needs a workspace');
  return ws;
};

const QUERY_OPS = [
  'find',
  'findOne',
  'findOneAndUpdate',
  'findOneAndDelete',
  'findOneAndReplace',
  'countDocuments',
  'distinct',
  'updateOne',
  'updateMany',
  'replaceOne',
  'deleteOne',
  'deleteMany',
] as const;

export const workspaceScoped = (schema: Schema) => {
  schema.add({ workspace: { type: String, required: true, index: true } });

  for (const op of QUERY_OPS) {
    schema.pre(op, function () {
      const ws = currentWorkspace();
      if (ws) this.where({ workspace: ws });
    });
  }

  schema.pre('aggregate', function () {
    const ws = currentWorkspace();
    if (ws) this.pipeline().unshift({ $match: { workspace: ws } });
  });

  schema.pre('validate', function () {
    if (!this.isNew) return;
    const ws = currentWorkspace();
    if (ws) this.set('workspace', ws);
    else if (!this.get('workspace')) throw new Error('New document needs a workspace');
  });

  schema.pre('insertMany', function (next: (err?: Error) => void, docs: Record<string, unknown>[]) {
    try {
      const ws = requireWorkspace();
      for (const d of docs) d.workspace = ws;
      next();
    } catch (err) {
      next(err as Error);
    }
  });
};
