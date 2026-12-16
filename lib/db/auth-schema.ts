import { pgSchema, text, uuid } from 'drizzle-orm/pg-core';

// Server-only views outside the schemas introspected by db:pull. Account status
// is filtered by the active view and never exposed to the application.
const appPrivate = pgSchema('app_private');
export const user_emails = appPrivate.view('user_emails', {
  id: uuid().notNull(),
  email: text(),
}).existing();

export const active_user_emails = appPrivate.view('active_user_emails', {
  id: uuid().notNull(),
  email: text(),
}).existing();
