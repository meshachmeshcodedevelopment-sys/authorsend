// AuthorSend — leaderboard ranked by emails sent
import { getStore } from '@netlify/blobs';
import { handleLeaderboard } from '../lib/core.mjs';

export default async (req) => handleLeaderboard(req, getStore({ name: 'authorsend', consistency: 'strong' }));

export const config = { path: '/api/leaderboard' };
