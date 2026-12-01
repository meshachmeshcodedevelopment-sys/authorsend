// AuthorSend — sign up / log in
import { getStore } from '@netlify/blobs';
import { handleAuth } from '../lib/core.mjs';

export default async (req) => handleAuth(req, getStore({ name: 'authorsend', consistency: 'strong' }));

export const config = { path: '/api/auth' };
