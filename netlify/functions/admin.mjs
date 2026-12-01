// AuthorSend — admin panel: approve sign-ups, manage users (admin only)
import { getStore } from '@netlify/blobs';
import { handleAdmin } from '../lib/core.mjs';

export default async (req) => handleAdmin(req, getStore({ name: 'authorsend', consistency: 'strong' }));

export const config = { path: '/api/admin' };
