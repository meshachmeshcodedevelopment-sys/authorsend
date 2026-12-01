// AuthorSend — check author websites for a public email (200 sites/day for users, no limit for the admin)
import { getStore } from '@netlify/blobs';
import { handleCrawl } from '../lib/core.mjs';

export default async (req) => handleCrawl(req, getStore({ name: 'authorsend', consistency: 'strong' }));

export const config = { path: '/api/crawl' };
