// AuthorSend — load / save a user's lists, progress and settings (cross-device sync)
import { getStore } from '@netlify/blobs';
import { handleData } from '../lib/core.mjs';

export default async (req) => handleData(req, getStore({ name: 'authorsend', consistency: 'strong' }));

export const config = { path: '/api/data' };
